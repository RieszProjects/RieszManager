/** Settings → DSH-specific Providers: Riesz-managed native provider rows and write-only credentials. */
import { Button, Checkbox, FormControlLabel, IconButton, MenuItem, TextField } from "@mui/material";
import { ArrowLeft, CircleCheck, CircleDashed, LoaderCircle, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import type {
  DshProvider,
  DshProviderApi,
  DshProviderConfig,
  DshProviderConnection,
  DshProviderDiscoverResult,
  DshProviderHarness,
  DshProviderHarnessSupport,
  DshProviderListing,
  DshProviderModel,
  DshProviderSaveResult,
  DshProviderTestResult,
  DshReasoningEffort,
  DshVersionInfo,
} from "@/api/types";
import { invalidateAllCommands } from "@/features/composer/useCommands";
import { refreshHarnesses } from "@/lib/harnesses";
import { toast } from "@/store/ui";
import { ConfirmDialog } from "./ConfirmDialog";
import { DshModelsEditor, validateDshModels } from "./DshModelEditor";

const apiOptions: { value: DshProviderApi; label: string; hint: string }[] = [
  { value: "openai-completions", label: "OpenAI Chat Completions", hint: "兼容 Chat Completions 的 /chat/completions 接口" },
  { value: "openai-responses", label: "OpenAI Responses", hint: "OpenAI 的 /responses 接口" },
  { value: "anthropic-messages", label: "Anthropic Messages", hint: "Anthropic 的 /v1/messages 接口" },
  { value: "google-generative-ai", label: "Google Generative AI", hint: "Google Generative AI 接口" },
];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,49}$/;

type Busy =
  | { kind: "save" | "key" | "clear" }
  | { kind: "test" | "discover"; connectionKey: number }
  | null;

interface ConnectionDraft {
  key: number;
  id?: string;
  api?: DshProviderApi;
  baseURL: string;
  allowPrivateNetwork: boolean;
}

interface Draft {
  id: string;
  config: DshProviderConfig;
  displayName: string;
  defaultModel: string;
  models: DshProviderModel[];
  connections: ConnectionDraft[];
}

let nextConnectionKey = 1;

function emptyConnection(fields: Partial<Omit<ConnectionDraft, "key">> = {}): ConnectionDraft {
  return { key: nextConnectionKey++, baseURL: "", allowPrivateNetwork: false, ...fields };
}

function apiLabel(api: DshProviderApi | undefined): string {
  return apiOptions.find((option) => option.value === api)?.label ?? api ?? "未选择协议";
}

function harnessesFor(connection: DshProviderConnection | undefined, api: DshProviderApi | undefined,
  support: DshProviderHarnessSupport[]): DshProviderHarness[] {
  if (connection && connection.api === api) return connection.harnesses;
  if (!api) return [];
  return support
    .filter((harness) => harness.apis.includes(api))
    .map(({ id, name }) => ({ id, name }));
}

interface EditorProps {
  provider: DshProvider | null;
  takenIds: string[];
  harnessSupport: DshProviderHarnessSupport[];
  onProviders: (providers: DshProvider[]) => void;
  onSaved: (provider: DshProvider) => void;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

/** The same normalization as the backend's provider ID, derived from a human-readable name when possible. */
function slugifyProviderId(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/g, "");
}

/** Names with no ASCII letters/digits still get a stable, visible default instead of a random backend ID. */
function generatedProviderId(value: string): string {
  const slug = slugifyProviderId(value);
  if (slug || !value.trim()) return slug;
  let hash = 2_166_136_261;
  for (const character of value.trim()) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return `provider-${(hash >>> 0).toString(36)}`;
}

function uniqueProviderId(base: string, used: Set<string>): string {
  if (!base) return "";
  let candidate = base.slice(0, 50).replace(/-+$/g, "");
  let suffix = 2;
  while (used.has(candidate)) {
    const tail = `-${suffix++}`;
    candidate = `${base.slice(0, 50 - tail.length).replace(/-+$/g, "")}${tail}`;
  }
  return candidate;
}

function baseURLIssue(value: string): string {
  if (!value) return "请填写 Base URL";
  if (/[?#]/.test(value)) return "Base URL 不能包含查询参数或片段";
  try {
    const url = new URL(value);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname || url.username || url.password) {
      return "请填写不带凭据的 HTTP(S) 地址";
    }
    if (url.port && (Number(url.port) < 1 || Number(url.port) > 65535)) return "端口必须在 1–65535 之间";
  } catch {
    return "Base URL 格式无效，例如 https://api.example.com/v1";
  }
  return "";
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeDraft(provider: DshProvider | null): Draft {
  if (!provider) {
    return { id: "", config: {}, displayName: "", defaultModel: "", models: [], connections: [emptyConnection()] };
  }
  const config = cloneJson(provider.config);
  return {
    id: provider.id, config, displayName: provider.displayName, defaultModel: provider.defaultModel ?? "",
    models: cloneJson(provider.models),
    connections: provider.connections.length
      ? provider.connections.map((connection) => emptyConnection({
        id: connection.id, api: connection.api, baseURL: connection.baseURL,
        allowPrivateNetwork: connection.allowPrivateNetwork,
      }))
      : [emptyConnection()],
  };
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().filter((key) => record[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sessionModelSignature(model: DshProviderModel): string {
  return stableJson({ ...model, id: model.id.trim(), name: undefined });
}

function draftSignature(draft: Draft): string {
  return stableJson({
    id: draft.id,
    config: draft.config,
    displayName: draft.displayName,
    defaultModel: draft.defaultModel,
    models: draft.models,
    connections: draft.connections.map(({ key: _key, ...connection }) => connection),
  });
}

/** Whether saving this draft could invalidate a session that uses the provider. */
function changesExistingSessions(provider: DshProvider, draft: Draft): boolean {
  if (stableJson(provider.config ?? {}) !== stableJson(draft.config ?? {})) return true;
  const draftModels = new Map(draft.models.map((model) => [model.id.trim(), model]));
  for (const model of provider.models) {
    const next = draftModels.get(model.id.trim());
    if (!next || sessionModelSignature(model) !== sessionModelSignature(next)) return true;
  }
  const remaining = new Map(provider.connections.map((connection) => [connection.id, connection]));
  for (const connection of draft.connections) {
    if (!connection.id) continue;
    const previous = remaining.get(connection.id);
    if (!previous) continue;
    if (previous.api !== connection.api
      || previous.baseURL !== connection.baseURL.trim().replace(/\/+$/, "")) return true;
    remaining.delete(connection.id);
  }
  return remaining.size > 0;
}

function refreshModelCaches(): void {
  refreshHarnesses();
  invalidateAllCommands();
}

type ConnectionErrors = { api?: string; baseURL?: string; duplicate?: string };

function ProviderEditor({ provider, takenIds, harnessSupport, onProviders, onSaved, onClose, onBusyChange, onDirtyChange }: EditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const baseline = useRef(draftSignature(makeDraft(provider)));
  const [draft, setDraft] = useState<Draft>(() => makeDraft(provider));
  const [autoId, setAutoId] = useState(() => !provider);
  const [autoName, setAutoName] = useState(() => !provider);
  const [keyValue, setKeyValue] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [discoverError, setDiscoverError] = useState<{ key: number; message: string } | null>(null);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [removeConfirm, setRemoveConfirm] = useState<number | null>(null);
  const [clearConfirm, setClearConfirm] = useState(false);

  useEffect(() => {
    editorRef.current?.focus({ preventScroll: true });
    editorRef.current?.scrollIntoView({ block: "start" });
  }, []);
  useEffect(() => {
    onBusyChange?.(busy !== null);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  const dirty = draftSignature(draft) !== baseline.current || keyValue !== "";
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const applyDraft = (next: Draft) => setDraft(next);
  const models = draft.models;
  const modelErrors = validateDshModels(models);
  const hasModelErrors = Object.keys(modelErrors).length > 0;
  const displayName = draft.displayName.trim();
  const nameError = !displayName ? "请填写显示名称" : displayName.length > 100 ? "显示名称不能超过 100 个字符" : "";
  const idError = !provider
    ? !draft.id ? "请填写服务商 ID"
      : !ID_PATTERN.test(draft.id) ? "小写字母或数字开头，只能包含小写字母、数字和连字符，最长 50 个字符"
        : takenIds.includes(draft.id) ? "这个 ID 已被使用" : ""
    : "";
  const modelIds = models.map((model) => model.id.trim()).filter(Boolean);
  const defaultModelError = draft.defaultModel && models.length > 0 && !modelIds.includes(draft.defaultModel) ? "默认模型必须属于可用模型" : "";

  const connectionErrors: Record<number, ConnectionErrors> = {};
  const seenEndpoints = new Map<string, number>();
  for (const connection of draft.connections) {
    const error: ConnectionErrors = {};
    if (!connection.api) error.api = "请选择协议";
    const url = connection.baseURL.trim().replace(/\/+$/, "");
    const issue = baseURLIssue(connection.baseURL.trim());
    if (issue) error.baseURL = issue;
    if (connection.api && !issue) {
      const pair = `${connection.api}\n${url}`;
      if (seenEndpoints.has(pair)) error.duplicate = "同一服务商中已有相同的协议和 Base URL";
      else seenEndpoints.set(pair, connection.key);
    }
    connectionErrors[connection.key] = error;
  }
  const hasConnectionErrors = Object.values(connectionErrors).some((error) => Object.keys(error).length > 0);
  const invalid = Boolean(nameError || idError || defaultModelError || hasModelErrors || hasConnectionErrors
    || draft.connections.length === 0);
  const locked = busy !== null;
  const canSave = !locked && !invalid;

  const savedConnectionFor = (connection: ConnectionDraft): DshProviderConnection | undefined =>
    provider?.connections.find((item) => item.id === connection.id);
  const savedEndpointFor = (connection: ConnectionDraft): DshProviderConnection | undefined => {
    const saved = savedConnectionFor(connection);
    if (!saved) return undefined;
    return saved.api === connection.api && saved.baseURL === connection.baseURL.trim().replace(/\/+$/, "") ? saved : undefined;
  };

  const updateName = (value: string) => {
    setAutoName(false);
    setDraft((current) => {
      if (provider || !autoId) return { ...current, displayName: value };
      return { ...current, displayName: value, id: uniqueProviderId(generatedProviderId(value), new Set(takenIds)) };
    });
  };

  const updateId = (value: string) => {
    setAutoId(!value);
    setDraft((current) => ({
      ...current,
      id: value,
      displayName: !provider && autoName && value ? value : current.displayName,
    }));
  };

  const updateModels = (next: DshProviderModel[]) => {
    setDraft((current) => {
      const previous = current.models;
      const nextIds = new Set(next.map((model) => model.id.trim()));
      let defaultModel = current.defaultModel;
      if (defaultModel && !nextIds.has(defaultModel) && previous.length === next.length) {
        const changed = previous.map((model, index) => model === next[index] ? -1 : index).filter((index) => index >= 0);
        if (changed.length === 1) {
          const index = changed[0];
          const oldId = previous[index].id.trim();
          const nextId = next[index].id.trim();
          const wasBlankDefault = oldId === "" && previous.filter((model) => !model.id.trim()).length === 1;
          if (nextId && (oldId === defaultModel || wasBlankDefault)) defaultModel = nextId;
        }
      }
      return { ...current, models: next, defaultModel };
    });
    setDiscoverError(null);
  };

  const addConnection = () => {
    setDraft((current) => ({ ...current, connections: [...current.connections, emptyConnection()] }));
    setDiscoverError(null);
  };

  const updateConnection = (key: number, patch: Partial<Omit<ConnectionDraft, "key">>) => {
    setDraft((current) => ({
      ...current,
      connections: current.connections.map((connection) => connection.key === key ? { ...connection, ...patch } : connection),
    }));
    if ("api" in patch || "baseURL" in patch) {
      setDiscoverError((current) => current?.key === key ? null : current);
    }
  };

  const removeConnection = (key: number) => {
    setDraft((current) => current.connections.length <= 1
      ? current
      : { ...current, connections: current.connections.filter((connection) => connection.key !== key) });
    setDiscoverError((current) => current?.key === key ? null : current);
  };

  const requestRemoveConnection = (connection: ConnectionDraft) => {
    if (!connection.id) {
      removeConnection(connection.key);
      return;
    }
    setRemoveConfirm(connection.key);
  };

  const save = async () => {
    if (!canSave) {
      toast("请先修正标红的字段，再保存配置", "error");
      return;
    }
    setBusy({ kind: "save" });
    try {
      const cleanModels: DshProviderModel[] = models.map((model) => {
        const next: DshProviderModel = { ...model, id: model.id.trim() };
        if (next.name !== undefined) {
          const name = next.name.trim();
          if (name) next.name = name;
          else delete next.name;
        }
        if (next.contextWindow === undefined) delete next.contextWindow;
        if (next.maxTokens === undefined) delete next.maxTokens;
        if (next.reasoningEfforts && typeof next.reasoningEfforts === "object") {
          const cleanedEfforts: Partial<Record<DshReasoningEffort, string | null>> = {};
          for (const [level, wire] of Object.entries(next.reasoningEfforts)) {
            if (wire === null) cleanedEfforts[level as DshReasoningEffort] = null;
            else if (typeof wire === "string") cleanedEfforts[level as DshReasoningEffort] = wire.trim();
          }
          next.reasoningEfforts = cleanedEfforts;
        }
        return next;
      });
      const connections = draft.connections.map((connection) => ({
        ...(connection.id ? { id: connection.id } : {}),
        api: connection.api as DshProviderApi,
        baseURL: connection.baseURL.trim().replace(/\/+$/, ""),
        allowPrivateNetwork: connection.allowPrivateNetwork,
      }));
      const result = await api<DshProviderSaveResult>("dsh/providers/save", {
        body: {
          provider: {
            ...(draft.id ? { id: draft.id } : {}),
            displayName,
            defaultModel: draft.defaultModel && modelIds.includes(draft.defaultModel) ? draft.defaultModel : null,
            models: cleanModels,
            config: draft.config,
            connections,
          },
        },
      });
      onProviders(result.providers);
      const savedDraft = makeDraft(result.provider);
      baseline.current = draftSignature(savedDraft);
      applyDraft(savedDraft);
      onSaved(result.provider);
      refreshModelCaches();
      const savedMessage = cleanModels.length
        ? `已保存 ${result.provider.displayName}`
        : `已保存 ${result.provider.displayName} 草稿；请发现模型并设置 API key`;
      const keyNeedsReconfirm = result.provider.key.configured
        && result.provider.connections.some((connection) => !connection.keyAuthorized);
      toast(keyNeedsReconfirm
        ? `${savedMessage}；有接入点需重新保存共享 API key 后才可用`
        : savedMessage, "success");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const requestSave = () => {
    if (!canSave) {
      toast("请先修正标红的字段，再保存配置", "error");
      return;
    }
    if (provider && changesExistingSessions(provider, draft)) {
      setSaveConfirm(true);
      return;
    }
    void save();
  };

  const saveKey = async (clear = false) => {
    if (!provider || (!clear && !keyValue.trim())) return;
    setBusy({ kind: clear ? "clear" : "key" });
    try {
      const result = await api<DshProviderListing>(`dsh/providers/${provider.id}/key`, {
        body: clear ? { clear: true } : { key: keyValue },
      });
      setKeyValue("");
      onProviders(result.providers);
      refreshModelCaches();
      toast(clear ? "已清除共享 API key" : "已保存共享 API key", "success");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const test = async (connection: ConnectionDraft) => {
    if (!provider || !savedEndpointFor(connection)) return;
    const saved = savedEndpointFor(connection);
    if (!saved) return;
    setBusy({ kind: "test", connectionKey: connection.key });
    try {
      const result = await api<DshProviderTestResult>(`dsh/providers/${provider.id}/test`, {
        body: { connectionId: saved.id },
      });
      onProviders(result.providers);
      toast(result.detail ?? (result.ok ? "连接成功" : "连接失败"), result.ok ? "success" : "error");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const discover = async (connection: ConnectionDraft) => {
    if (!provider) return;
    const saved = savedEndpointFor(connection);
    if (!saved || !saved.keyAuthorized) return;
    setBusy({ kind: "discover", connectionKey: connection.key });
    setDiscoverError(null);
    try {
      const result = await api<DshProviderDiscoverResult>(`dsh/providers/${provider.id}/discover`, {
        body: { connectionId: saved.id },
      });
      if (!result.models.length) {
        const message = "接口没有返回候选模型。请检查协议、Base URL、API key，或手动添加模型。";
        setDiscoverError({ key: connection.key, message });
        toast("没有发现候选模型", "error");
        return;
      }
      const seen = new Set(models.map((model) => model.id.trim()).filter(Boolean));
      const additions = result.models.filter((candidate) => {
        const id = candidate.id.trim();
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (additions.length) {
        setDraft((current) => {
          const currentIds = new Set(current.models.map((model) => model.id.trim()).filter(Boolean));
          const newModels = additions.filter((candidate) => {
            const id = candidate.id.trim();
            if (currentIds.has(id)) return false;
            currentIds.add(id);
            return true;
          });
          return newModels.length ? { ...current, models: [...current.models, ...newModels] } : current;
        });
      }
      onProviders(result.providers);
      toast(`新增 ${additions.length} 个模型，尚未保存`, "success");
    } catch (err) {
      const message = (err as Error).message;
      setDiscoverError({ key: connection.key, message });
      toast(message, "error");
    } finally {
      setBusy(null);
    }
  };

  const editorTitle = provider ? `编辑 ${provider.displayName}` : "添加 DSH 专属服务商";
  return (
    <div ref={editorRef} className="rz-dsh-editor" role="group" aria-label={editorTitle} aria-busy={locked} tabIndex={-1}>
      <div>
        <div className="rz-settings-title">{editorTitle}</div>
        {provider && <div className="dim mono">{provider.id} · {provider.connections.length} 个接入点</div>}
      </div>
      <div className="rz-dsh-fields">
        <TextField
          size="small"
          label="服务商 ID"
          value={draft.id}
          disabled={Boolean(provider) || locked}
          error={Boolean(idError)}
          helperText={idError || (provider ? "保存后不可修改" : autoId ? "由显示名称自动生成，可修改" : "小写字母、数字和连字符")}
          placeholder="例如 kimi-coding"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => updateId(event.target.value)}
          slotProps={{ htmlInput: { className: "mono", maxLength: 50 } }}
        />
        <TextField
          size="small"
          label="显示名称"
          value={draft.displayName}
          disabled={locked}
          required
          error={Boolean(nameError)}
          helperText={nameError || "显示在模型菜单的分组标题里"}
          onChange={(event) => updateName(event.target.value)}
        />
        <TextField
          select
          size="small"
          className="rz-dsh-field-wide"
          label="默认模型"
          value={draft.defaultModel}
          disabled={locked || models.length === 0}
          error={Boolean(defaultModelError)}
          helperText={defaultModelError || (models.length ? `共 ${models.length} 个模型，由所有接入点共享` : "添加模型后可选择")}
          onChange={(event) => setDraft({ ...draft, defaultModel: event.target.value })}
        >
          <MenuItem value="">自动（第一个模型）</MenuItem>
          {models.map((model, index) => {
            const id = model.id.trim();
            return <MenuItem key={`${id}-${index}`} value={id} disabled={!id}>{model.name ? `${model.name} (${id || "未填写 ID"})` : id || "未填写 ID"}</MenuItem>;
          })}
        </TextField>
      </div>

      <section className="rz-dsh-connections" aria-label="协议接入点">
        <div className="rz-dsh-section-head">
          <div>
            <div className="rz-settings-title">接入点</div>
            <p className="dim">模型与 API key 由整个服务商共享。</p>
          </div>
          <Button size="small" variant="outlined" startIcon={<Plus size={14} />} disabled={locked} onClick={addConnection}>添加接入点</Button>
        </div>
        <div className="rz-dsh-connection-list">
          {draft.connections.map((connection, index) => {
            const error = connectionErrors[connection.key] ?? {};
            const saved = savedConnectionFor(connection);
            const savedEndpoint = savedEndpointFor(connection);
            const selectedApi = apiOptions.find((option) => option.value === connection.api);
            const harnesses = harnessesFor(saved, connection.api, harnessSupport);
            const endpointChanged = Boolean(saved && !savedEndpoint);
            const discoverDisabled = locked || !provider || !savedEndpoint || !savedEndpoint.keyAuthorized;
            const testDisabled = discoverDisabled;
            let discoverNote: string;
            if (!provider) discoverNote = "保存并设置 API key 后可发现模型。";
            else if (!saved) discoverNote = "保存接入点后可发现模型。";
            else if (!savedEndpoint) discoverNote = "保存协议或 Base URL 后可发现模型。";
            else if (!savedEndpoint.keyAuthorized) {
              discoverNote = provider.key.configured
                ? "重新保存共享 API key 后可发现模型。"
                : "先保存共享 API key。";
            } else discoverNote = "结果只填入编辑器，不会自动保存。";
            const status = !saved ? "尚未保存" : endpointChanged ? "已修改，保存后需重新确认共享 API key" : saved.available ? "已保存，可用" : saved.reason ?? "不可用";
            const working = Boolean(error.api || error.baseURL || error.duplicate);
            return (
              <div key={connection.key} className={`rz-dsh-connection${working ? " invalid" : ""}`} role="group" aria-label={`接入点 ${index + 1}`}>
                <div className="rz-dsh-connection-head">
                  <span className="rz-dsh-connection-title">接入点 {index + 1}</span>
                  <div className="rz-dsh-harnesses" aria-label={`适用工具：${harnesses.map((harness) => harness.name).join("、") || "选择协议后显示"}`}>
                    <span className="rz-dsh-harness-caption">适用工具</span>
                    {harnesses.length > 0
                      ? harnesses.map((harness) => <span className="rz-dsh-harness" key={harness.id}>{harness.name}</span>)
                      : <span className="dim">选择协议后显示</span>}
                  </div>
                  <IconButton size="small" aria-label={`移除接入点 ${index + 1}`} disabled={locked || draft.connections.length === 1}
                    onClick={() => requestRemoveConnection(connection)}><Trash2 size={15} /></IconButton>
                </div>
                <div className="rz-dsh-connection-fields">
                  <TextField
                    select
                    size="small"
                    label="协议"
                    value={connection.api ?? ""}
                    disabled={locked}
                    required
                    error={Boolean(error.api)}
                    helperText={error.api || selectedApi?.hint}
                    onChange={(event) => updateConnection(connection.key, { api: event.target.value ? event.target.value as DshProviderApi : undefined })}
                  >
                    <MenuItem value="" disabled>请选择</MenuItem>
                    {apiOptions.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
                  </TextField>
                  <div className="rz-dsh-connection-url">
                    <div className="rz-dsh-url-row">
                      <TextField
                        className="rz-dsh-url-field"
                        size="small"
                        label="Base URL"
                        value={connection.baseURL}
                        disabled={locked}
                        required
                        error={Boolean(error.baseURL)}
                        helperText={error.baseURL || "API 根地址"}
                        placeholder="https://api.example.com/v1"
                        autoCapitalize="none"
                        spellCheck={false}
                        onChange={(event) => updateConnection(connection.key, { baseURL: event.target.value })}
                        slotProps={{ htmlInput: { className: "mono" } }}
                      />
                      <Button className="rz-dsh-discover" size="small" variant="outlined" startIcon={<Search size={14} />}
                        disabled={discoverDisabled} onClick={() => void discover(connection)}>
                        {busy?.kind === "discover" && busy.connectionKey === connection.key ? "发现中…" : "发现模型"}
                      </Button>
                    </div>
                    <p className="rz-dsh-url-note">{discoverNote}</p>
                    {discoverError?.key === connection.key && <p className="rz-dsh-inline-error" role="alert">{discoverError.message}</p>}
                  </div>
                  {error.duplicate && <p className="rz-dsh-inline-error rz-dsh-field-wide" role="alert">{error.duplicate}</p>}
                  <div className="rz-dsh-field-wide rz-dsh-private">
                    <FormControlLabel
                      control={<Checkbox size="small" checked={connection.allowPrivateNetwork} disabled={locked}
                        onChange={(event) => updateConnection(connection.key, { allowPrivateNetwork: event.target.checked })} />}
                      label="发现模型时允许连接本地或私网地址"
                    />
                    <p>只影响该接入点的测试与发现。</p>
                  </div>
                </div>
                <div className="rz-dsh-connection-foot">
                  <span className={saved?.available && !endpointChanged ? "rz-dsh-connection-ok" : "rz-dsh-connection-status"}>
                    {saved?.available && !endpointChanged
                      ? <CircleCheck size={14} className="ok" />
                      : <CircleDashed size={14} />}
                    {status}
                  </span>
                  <Button size="small" variant="outlined" disabled={testDisabled} onClick={() => void test(connection)}>
                    {busy?.kind === "test" && busy.connectionKey === connection.key ? "测试中…" : "测试连接"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <DshModelsEditor models={models} errors={modelErrors} locked={locked} onChange={updateModels} />

      <p className="dim">测试和发现使用已保存的配置，不会保存草稿。</p>
      <div className="rz-row-gap">
        <Button size="small" variant="contained" disabled={!canSave} onClick={requestSave}>
          {busy?.kind === "save" ? "保存中…" : models.length === 0 ? "保存草稿" : "保存配置"}
        </Button>
        <Button size="small" disabled={locked} onClick={onClose}>返回</Button>
      </div>
      {invalid && <p className="rz-dsh-inline-error" role="status">请先修正标红的字段；无效配置不会保存。</p>}
      <div className="rz-dsh-key">
        <div>
          <div className="rz-settings-title">API key（只写、共享）</div>
          <div className="dim">{provider?.key.configured
            ? "所有接入点共用这一把 key；保存它会确认当前所有接入点。"
            : "尚未设置 API key。"}</div>
        </div>
        <TextField
          fullWidth
          size="small"
          type="password"
          label={provider ? "设置或替换共享 API key" : "保存配置后设置共享 API key"}
          value={keyValue}
          disabled={!provider || locked}
          autoComplete="new-password"
          spellCheck={false}
          onChange={(event) => setKeyValue(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && keyValue.trim() && provider && !locked) void saveKey(); }}
          slotProps={{ htmlInput: { className: "mono" } }}
        />
        <div className="rz-row-gap">
          <Button size="small" variant="outlined" disabled={!provider || locked || !keyValue.trim()} onClick={() => void saveKey()}>{busy?.kind === "key" ? "保存中…" : "保存 key"}</Button>
          {provider?.key.configured && <Button size="small" variant="outlined" color="error" disabled={locked} onClick={() => setClearConfirm(true)}>{busy?.kind === "clear" ? "清除中…" : "清除 key"}</Button>}
        </div>
      </div>

      <ConfirmDialog
        open={saveConfirm}
        title="保存修改？"
        confirmLabel="保存修改"
        onCancel={() => setSaveConfirm(false)}
        onConfirm={() => { setSaveConfirm(false); void save(); }}
      >
        <p className="dim" style={{ margin: 0 }}>
          相关旧会话会保留历史，但需要重新选择模型或线路才能继续发送。
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={removeConfirm !== null}
        title="移除接入点？"
        confirmLabel="移除"
        destructive
        onCancel={() => setRemoveConfirm(null)}
        onConfirm={() => {
          if (removeConfirm !== null) removeConnection(removeConfirm);
          setRemoveConfirm(null);
        }}
      >
        <p className="dim" style={{ margin: 0 }}>使用这个接入点的旧会话会保留历史，但不能再发送。</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={clearConfirm}
        title="清除共享 API key？"
        confirmLabel="确认清除"
        destructive
        onCancel={() => setClearConfirm(false)}
        onConfirm={() => { setClearConfirm(false); void saveKey(true); }}
      >
        <p className="dim" style={{ margin: 0 }}>所有接入点需重新保存共享 API key 后才能使用。</p>
      </ConfirmDialog>

    </div>
  );
}

type DshView =
  | { kind: "list" }
  | { kind: "create"; key: number }
  | { kind: "edit"; id: string };

function DshBackButton({ label, onClick, disabled = false }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <IconButton size="small" aria-label={label} onClick={onClick} disabled={disabled}><ArrowLeft size={18} /></IconButton>;
}

function DshVersionNotice({ version }: { version: DshVersionInfo | null }) {
  if (!version?.issue) return null;
  return (
    <div className="rz-dsh-version-issue" role="status">
      <div>{version.issue}</div>
      <div className="dim">
        在 runner 所在机器运行 <span className="mono">npm install -g @deepseek-ai/dsh@latest</span>；
        Docker 部署请重建 runner 镜像。升级后刷新本页。
      </div>
    </div>
  );
}

export function DshProvidersPage({ onBackBlockedChange, onDirtyChange }: {
  onBackBlockedChange?: (blocked: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
} = {}) {
  const [providers, setProviders] = useState<DshProvider[] | null>(null);
  const [harnessSupport, setHarnessSupport] = useState<DshProviderHarnessSupport[]>([]);
  const [dshVersion, setDshVersion] = useState<DshVersionInfo | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editorBusy, setEditorBusy] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [view, setView] = useState<DshView>({ kind: "list" });
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busyDelete, setBusyDelete] = useState<string | null>(null);
  const editorKey = useRef(0);

  const backBlocked = editorBusy || busyDelete !== null;
  useEffect(() => {
    onBackBlockedChange?.(backBlocked);
  }, [backBlocked, onBackBlockedChange]);
  useEffect(() => () => onBackBlockedChange?.(false), [onBackBlockedChange]);
  const pageDirty = editorDirty && (view.kind === "create" || view.kind === "edit");
  useEffect(() => {
    onDirtyChange?.(pageDirty);
  }, [pageDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const load = useCallback(() => {
    setLoadFailed(false);
    api<DshProviderListing>("dsh/providers").then((result) => {
      setProviders(result.providers);
      setHarnessSupport(Array.isArray(result.harnessSupport) ? result.harnessSupport : []);
      setDshVersion(result.dshVersion ?? null);
    }).catch((err) => {
      setLoadFailed(true);
      toast((err as Error).message, "error");
    });
  }, []);
  useEffect(load, [load]);
  const viewKey = view.kind === "edit" ? `edit:${view.id}` : view.kind === "create" ? `create:${view.key}` : view.kind;
  useEffect(() => {
    if (view.kind === "create" || view.kind === "edit") return;
    const content = document.querySelector<HTMLElement>(".MuiDialogContent-root");
    content?.scrollTo({ top: 0 });
    const target = document.querySelector<HTMLElement>(".rz-dsh-page-head button")
      ?? document.querySelector<HTMLElement>(".rz-settings-head-title button");
    target?.focus({ preventScroll: true });
  }, [view.kind, viewKey]);

  const openCreate = () => {
    editorKey.current += 1;
    setView({ kind: "create", key: editorKey.current });
  };

  const requestLeave = () => {
    if (editorBusy) return;
    if (editorDirty) setConfirmLeave(true);
    else setView({ kind: "list" });
  };

  const discardAndLeave = () => {
    if (editorBusy) return;
    setConfirmLeave(false);
    setEditorDirty(false);
    setView({ kind: "list" });
  };

  const remove = async (provider: DshProvider) => {
    setBusyDelete(provider.id);
    try {
      const result = await api<DshProviderListing>(`dsh/providers/${provider.id}/delete`, { body: {} });
      setProviders(result.providers);
      setDeleting(null);
      refreshModelCaches();
      toast("已删除 DSH 专属服务商及其 API key", "success");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusyDelete(null);
    }
  };

  if (view.kind === "create" || view.kind === "edit") {
    const editing = view.kind === "edit" ? providers?.find((provider) => provider.id === view.id) : undefined;
    if (view.kind === "edit" && providers && !editing) {
      return (
        <div className="rz-dsh-page">
          <div className="rz-dsh-page-head">
            <DshBackButton label="返回 DSH 专属服务商" onClick={() => setView({ kind: "list" })} />
            <div className="rz-settings-title">DSH 专属服务商</div>
          </div>
          <p className="dim">这个服务商已不存在。</p>
          <Button size="small" variant="outlined" onClick={() => setView({ kind: "list" })}>返回列表</Button>
        </div>
      );
    }
    return (
      <div className="rz-dsh-page">
        <div className="rz-dsh-page-head">
          <DshBackButton label="返回 DSH 专属服务商" onClick={requestLeave} disabled={editorBusy} />
          <div className="rz-settings-title">{view.kind === "edit" ? "编辑服务商" : "添加服务商"}</div>
        </div>
        <DshVersionNotice version={dshVersion} />
        <ProviderEditor
          key={view.kind === "edit" ? view.id : `new-${view.key}`}
          provider={editing ?? null}
          takenIds={(providers ?? []).filter((item) => item.id !== editing?.id).map((item) => item.id)}
          harnessSupport={harnessSupport}
          onProviders={setProviders}
          onSaved={(saved) => setView({ kind: "edit", id: saved.id })}
          onClose={requestLeave}
          onBusyChange={setEditorBusy}
          onDirtyChange={setEditorDirty}
        />
        <ConfirmDialog
          open={confirmLeave}
          title="放弃未保存的修改？"
          confirmLabel="放弃修改"
          cancelLabel="继续编辑"
          destructive
          confirmDisabled={editorBusy}
          onCancel={() => setConfirmLeave(false)}
          onConfirm={discardAndLeave}
        >
          <p className="dim" style={{ margin: 0 }}>关闭后，本次修改将丢失。</p>
          {editorBusy && <p className="dim" role="status" style={{ margin: "8px 0 0" }}>正在处理请求，请等待完成。</p>}
        </ConfirmDialog>
      </div>
    );
  }

  return (
    <div className="rz-dsh-page">
      <DshVersionNotice version={dshVersion} />
      <p className="dim">仅 DeepSeek Harness 使用。默认的 DeepSeek 官方线路使用「模型 API」中的共享 key，不在此处管理。</p>
      {providers === null && !loadFailed && <div className="rz-center"><LoaderCircle size={20} className="spin" /></div>}
      {loadFailed && (
        <div className="rz-settings-row">
          <span className="dim">DSH 专属服务商加载失败</span>
          <Button size="small" onClick={load}>重试</Button>
        </div>
      )}
      {providers && providers.length === 0 && <p className="dim">尚未添加 DSH 专属服务商。</p>}
      {providers && providers.length > 0 && (
        <div className="rz-dsh-manage-list">
          {providers.map((provider) => (
            <div className="rz-dsh-manage-row" key={provider.id}>
              <div className="rz-key-main">
                <div className="rz-settings-title">
                  {provider.available ? <CircleCheck size={16} className="ok" /> : <CircleDashed size={16} />}
                  {provider.displayName}
                </div>
                <div className="dim mono clamp-1">{provider.id} · {provider.connections.length} 个接入点 · {provider.models.length} 个模型</div>
                <div className="dim">{provider.available
                  ? `共享 API key ${provider.key.configured ? "已设置" : "未设置"}`
                  : provider.reason ?? "没有可用的接入点"}</div>
                <div className="rz-dsh-manage-connections">
                  {provider.connections.map((connection) => (
                    <div className="rz-dsh-manage-connection" key={connection.id}>
                      <span className="rz-dsh-manage-conn-protocol">{apiLabel(connection.api)}</span>
                      <span className="mono clamp-1">{connection.baseURL}</span>
                      <span className="rz-dsh-manage-conn-harness">适用工具：{connection.harnesses.map((harness) => harness.name).join("、") || "无"}</span>
                      {!connection.available && <span className="rz-dsh-manage-conn-reason">{connection.reason ?? "不可用"}</span>}
                    </div>
                  ))}
                </div>
              </div>
              <div className="rz-dsh-manage-actions">
                {deleting === provider.id ? (
                  <>
                    <span className="dim">确认删除？</span>
                    <Button size="small" color="error" variant="contained" aria-label={`确认删除 ${provider.displayName}`} disabled={busyDelete === provider.id} onClick={() => void remove(provider)}>
                      {busyDelete === provider.id ? "删除中…" : "确认删除"}
                    </Button>
                    <Button size="small" aria-label={`取消删除 ${provider.displayName}`} disabled={busyDelete === provider.id} onClick={() => setDeleting(null)}>取消</Button>
                  </>
                ) : (
                  <>
                    <Button size="small" variant="outlined" aria-label={`编辑 ${provider.displayName}`} onClick={() => { setDeleting(null); setView({ kind: "edit", id: provider.id }); }}>编辑</Button>
                    <Button size="small" color="error" aria-label={`删除 ${provider.displayName}`} onClick={() => setDeleting(provider.id)}>删除</Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {providers && (
        <button type="button" className="rz-dsh-add" onClick={() => { setDeleting(null); openCreate(); }}>
          <Plus size={16} /> 添加服务商
        </button>
      )}
    </div>
  );
}
