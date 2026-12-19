/** Graphical editor for the DSH-native model metadata, without exposing raw JSON to the user. */
import { Button, Checkbox, FormControlLabel, IconButton, TextField } from "@mui/material";
import { Plus, Trash2 } from "lucide-react";
import type { DshProviderModel, DshReasoningEffort } from "@/api/types";

const EFFORTS: { value: DshReasoningEffort; label: string }[] = [
  { value: "off", label: "关闭" },
  { value: "minimal", label: "最低" },
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
  { value: "xhigh", label: "很高" },
  { value: "max", label: "最高" },
];
const EFFORT_VALUES = new Set<string>(EFFORTS.map((effort) => effort.value));
const MAX_INTEGER = 100_000_000;

export interface DshModelError {
  id?: string;
  name?: string;
  contextWindow?: string;
  maxTokens?: string;
  input?: string;
  reasoningEfforts?: string;
  effortValues?: Partial<Record<DshReasoningEffort, string>>;
}

export type DshModelErrors = Record<number, DshModelError>;

function positiveIntegerIssue(value: number | undefined, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value <= 0 || value > MAX_INTEGER) return `${label}必须是正整数`;
  return undefined;
}

/** Mirrors the runner's model validation so an invalid model never reaches save. */
export function validateDshModels(models: DshProviderModel[]): DshModelErrors {
  const errors: DshModelErrors = {};
  const ids = new Map<string, number[]>();
  models.forEach((model, index) => {
    const error: DshModelError = {};
    const id = typeof model.id === "string" ? model.id.trim() : "";
    if (!id) error.id = "请输入模型 ID";
    else if (id.length > 256 || /[\u0000-\u001f]/.test(id)) error.id = "模型 ID 格式无效";
    else ids.set(id, [...(ids.get(id) ?? []), index]);
    if (model.name !== undefined && (typeof model.name !== "string" || model.name.length > 256)) error.name = "显示名称过长";
    error.contextWindow = positiveIntegerIssue(model.contextWindow, "上下文窗口");
    error.maxTokens = positiveIntegerIssue(model.maxTokens, "最大输出");
    if (model.input !== undefined && (!Array.isArray(model.input) || !model.input.length
      || model.input.some((value) => value !== "text" && value !== "image"))) {
      error.input = "至少选择文本或图片";
    }
    const efforts: unknown = model.reasoningEfforts;
    if (efforts !== undefined && efforts !== null && efforts !== false) {
      if (!efforts || typeof efforts !== "object" || Array.isArray(efforts) || !Object.keys(efforts as object).length) {
        error.reasoningEfforts = "推理强度设置无效";
      } else if (Object.keys(efforts as object).some((level) => !EFFORT_VALUES.has(level))) {
        error.reasoningEfforts = "包含不支持的推理强度";
      } else {
        const valueErrors: Partial<Record<DshReasoningEffort, string>> = {};
        for (const [level, wire] of Object.entries(efforts as object)) {
          if (level === "off" && wire === null) continue;
          if (typeof wire !== "string" || !wire.trim()) {
            valueErrors[level as DshReasoningEffort] = "请填写发送值";
          }
        }
        if (Object.keys(valueErrors).length) error.effortValues = valueErrors;
      }
    }
    for (const key of Object.keys(error) as (keyof DshModelError)[]) {
      if (error[key] === undefined) delete error[key];
    }
    if (Object.keys(error).length) errors[index] = error;
  });
  for (const indexes of ids.values()) {
    if (indexes.length < 2) continue;
    for (const index of indexes) {
      errors[index] = { ...errors[index], id: "模型 ID 不能重复" };
    }
  }
  return errors;
}

function modelLabel(model: DshProviderModel, index: number): string {
  return model.name?.trim() || model.id.trim() || `新模型 ${index + 1}`;
}

function ModelEditor({ model, index, errors, locked, onChange, onRemove }: {
  model: DshProviderModel;
  index: number;
  errors: DshModelError | undefined;
  locked: boolean;
  onChange: (next: DshProviderModel) => void;
  onRemove: () => void;
}) {
  const label = modelLabel(model, index);
  const inputs: ("text" | "image")[] = Array.isArray(model.input) ? model.input : ["text"];
  const configuredEfforts = model.reasoningEfforts;
  const efforts = configuredEfforts === undefined || configuredEfforts === null || configuredEfforts === false ? {} : configuredEfforts;
  const enabledEfforts = EFFORTS.filter((effort) => Object.prototype.hasOwnProperty.call(efforts, effort.value));
  const numberField = (field: "contextWindow" | "maxTokens", text: string) => (
    <TextField
      size="small"
      type="number"
      label={text}
      value={model[field] ?? ""}
      disabled={locked}
      error={Boolean(errors?.[field])}
      helperText={errors?.[field] ?? "tokens，可留空"}
      onChange={(event) => {
        const value = event.target.value;
        onChange({ ...model, [field]: value === "" ? undefined : Number(value) });
      }}
      slotProps={{ htmlInput: { min: 1, step: 1, inputMode: "numeric" } }}
    />
  );
  const toggleInput = (kind: "text" | "image", checked: boolean) => {
    const next = checked ? [...new Set([...inputs, kind])] : inputs.filter((value) => value !== kind);
    if (!next.length) return;
    onChange({ ...model, input: next });
  };
  const toggleEffort = (level: DshReasoningEffort, checked: boolean) => {
    const next = { ...efforts };
    if (checked) next[level] = level === "off" ? null : level;
    else delete next[level];
    const updated = { ...model };
    if (Object.keys(next).length) updated.reasoningEfforts = next;
    else delete updated.reasoningEfforts;
    onChange(updated);
  };
  const setEffortWire = (level: DshReasoningEffort, raw: string) => {
    const next = { ...efforts };
    if (level === "off") next[level] = raw.trim() ? raw : null;
    else next[level] = raw;
    onChange({ ...model, reasoningEfforts: next });
  };
  const effortSummary = enabledEfforts.map((effort) => {
    const wire = efforts[effort.value];
    if (effort.value === "off") return wire ? `${effort.label} → ${wire}` : effort.label;
    return wire && wire !== effort.value ? `${effort.label} → ${wire}` : effort.label;
  }).join("、");
  return (
    <div className="rz-model-card" role="group" aria-label={`模型 ${label}`}>
      <div className="rz-model-card-head">
        <div className="rz-model-card-title">{label}</div>
        <IconButton size="small" aria-label={`删除模型 ${label}`} disabled={locked} onClick={onRemove}><Trash2 size={15} /></IconButton>
      </div>
      <div className="rz-dsh-fields">
        <TextField
          size="small"
          required
          label="模型 ID"
          placeholder="例如 k3.1-pro"
          value={model.id}
          disabled={locked}
          error={Boolean(errors?.id)}
          helperText={errors?.id ?? "请求时使用的 ID，必填"}
          spellCheck={false}
          onChange={(event) => onChange({ ...model, id: event.target.value })}
          slotProps={{ htmlInput: { className: "mono", maxLength: 256 } }}
        />
        <TextField
          size="small"
          label="显示名称"
          placeholder="留空时显示模型 ID"
          value={model.name ?? ""}
          disabled={locked}
          error={Boolean(errors?.name)}
          helperText={errors?.name ?? "只影响菜单里的显示"}
          onChange={(event) => onChange({ ...model, name: event.target.value })}
          slotProps={{ htmlInput: { maxLength: 256 } }}
        />
        {numberField("contextWindow", "上下文窗口（tokens）")}
        {numberField("maxTokens", "最大输出（tokens）")}
        <div className="rz-dsh-field-wide rz-model-checks" role="group" aria-label={`${label} 输入类型`}>
          <span className="dim">输入类型</span>
          <FormControlLabel control={<Checkbox size="small" checked={inputs.includes("text")} disabled={locked || (inputs.includes("text") && inputs.length === 1)} onChange={(event) => toggleInput("text", event.target.checked)} />} label="文本" />
          <FormControlLabel control={<Checkbox size="small" checked={inputs.includes("image")} disabled={locked || (inputs.includes("image") && inputs.length === 1)} onChange={(event) => toggleInput("image", event.target.checked)} />} label="图片" />
          {model.contextWindow === undefined && <span className="dim">留空的数值使用协议默认值。</span>}
        </div>
      </div>
      <details className="rz-model-advanced">
        <summary>推理强度映射（可选）{effortSummary ? `：${effortSummary}` : ""}</summary>
        <p className="dim">勾选支持的档位；默认发送同名参数，上游写法不同时改右侧发送值。</p>
        <div className="rz-model-efforts">
          {EFFORTS.map((effort) => (
            <FormControlLabel key={effort.value}
              control={<Checkbox size="small" checked={Object.prototype.hasOwnProperty.call(efforts, effort.value)} disabled={locked}
                onChange={(event) => toggleEffort(effort.value, event.target.checked)} />}
              label={effort.label} />
          ))}
        </div>
        {enabledEfforts.length > 0 && (
          <div className="rz-model-effort-map">
            {enabledEfforts.map((effort) => {
              const wire = efforts[effort.value];
              const fieldError = errors?.effortValues?.[effort.value];
              return (
                <div key={effort.value} className="rz-model-effort-row">
                  <span className="rz-model-effort-key">
                    <span>{effort.label}</span>
                    <span className="mono">{effort.value}</span>
                  </span>
                  <span className="rz-model-effort-arrow" aria-hidden="true">→</span>
                  <TextField
                    size="small"
                    placeholder={effort.value === "off" ? "按协议默认关闭" : effort.value}
                    value={wire ?? ""}
                    disabled={locked}
                    error={Boolean(fieldError)}
                    helperText={fieldError}
                    spellCheck={false}
                    onChange={(event) => setEffortWire(effort.value, event.target.value)}
                    slotProps={{ htmlInput: { className: "mono", "aria-label": `${effort.label} 发送值` } }}
                  />
                </div>
              );
            })}
          </div>
        )}
        {errors?.reasoningEfforts && <div className="rz-model-error">{errors.reasoningEfforts}</div>}
      </details>
    </div>
  );
}

export function DshModelsEditor({ models, errors, locked, onChange }: {
  models: DshProviderModel[];
  errors: DshModelErrors;
  locked: boolean;
  onChange: (models: DshProviderModel[]) => void;
}) {
  const update = (index: number, model: DshProviderModel) => {
    onChange(models.map((item, itemIndex) => itemIndex === index ? model : item));
  };
  return (
    <section className="rz-dsh-models" aria-label="可用模型">
      <div className="rz-dsh-section-head">
        <div>
          <div className="rz-settings-title">可用模型</div>
          <p className="dim">所有接入点共用这份列表。</p>
        </div>
        <Button size="small" variant="outlined" startIcon={<Plus size={14} />} disabled={locked}
          onClick={() => onChange([...models, { id: "" }])}>添加模型</Button>
      </div>
      {models.length === 0 && (
        <p className="rz-dsh-model-empty">还没有模型。</p>
      )}
      {models.length > 0 && (
        <div className="rz-model-list">
          {models.map((model, index) => (
            <ModelEditor key={index} model={model} index={index} errors={errors[index]} locked={locked}
              onChange={(next) => update(index, next)}
              onRemove={() => onChange(models.filter((_, itemIndex) => itemIndex !== index))} />
          ))}
        </div>
      )}
    </section>
  );
}
