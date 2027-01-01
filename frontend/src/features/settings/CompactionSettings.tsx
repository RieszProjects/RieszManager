import { Button, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, MenuItem, TextField } from "@mui/material";
import { Gauge } from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/api/client";
import { toast } from "@/store/ui";

const names: Record<string, string> = {
  claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", gemini: "Gemini CLI", dsh: "DSH",
};
type Values = Record<string, string>;
interface Reference { value: string; cap?: number; window?: number; estimate?: boolean }
interface Settings { values: Values; units: Record<string, string[]>; defaults?: Record<string, Reference> }

function format(value: string) {
  return value.endsWith("%") ? value : Number(value).toLocaleString("en-US") + " tokens";
}

function placeholder(ref: Reference | undefined, unit: string) {
  if (!ref) return "由模型决定";
  if (unit === "%" && ref.window) return "≈" + (Number(ref.value) * 100 / ref.window).toFixed(1);
  return (ref.estimate ? "≈" : "") + ref.value.replace(/%$/, "");
}

function loadError(err: unknown) {
  return err instanceof ApiError && err.status === 404 ? "请等待运行器更新" : (err as Error).message;
}

export function CompactionSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [probing, setProbing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    void api<Settings>("compaction", { signal }).then(async (result) => {
      if (signal.aborted) return;
      setSettings(result);
      if (!result.defaults || !result.units.claude || result.defaults.claude) return;
      setProbing(true);
      try {
        const probe = await api<Settings>("compaction", { query: { probe: "claude" }, signal });
        // A save may have finished during the probe. Only merge model information.
        if (!signal.aborted) setSettings((prev) => prev && { ...prev, defaults: probe.defaults });
      } catch {
        // The other thresholds and editing remain available without Claude.
      } finally {
        if (!signal.aborted) setProbing(false);
      }
    }).catch((err) => { if (!signal.aborted) setError(loadError(err)); });
    return () => controller.abort();
  }, [retry]);

  return (
    <section className="rz-compact-settings">
      <div className="rz-settings-row">
        <div className="rz-settings-title"><Gauge size={17} /> 自动压缩阈值</div>
        {error ? <Button size="small" onClick={() => setRetry(retry + 1)}>重试</Button>
          : <Button size="small" disabled={!settings} onClick={() => setEditing(true)}>设置阈值</Button>}
      </div>
      {error && <div className="dim" role="alert">{error}</div>}
      {settings && (
        <dl className="rz-compact-values">
          {Object.keys(settings.units).map((id) => {
            const saved = settings.values[id];
            const ref = settings.defaults?.[id];
            const capped = ref?.cap && Number(saved) > ref.cap;
            const current = saved && !capped ? format(saved)
              : ref ? (ref.estimate ? "≈" : "") + format(capped ? String(ref.cap) : ref.value)
              : id === "claude" && probing ? "读取中…" : "由模型决定";
            return (
              <div key={id}>
                <dt>{names[id] ?? id}</dt>
                <dd>
                  {capped ? <small>已设 {format(saved)}，上限</small> : !saved && ref && <small>默认</small>}
                  <span>{current}</span>
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {settings && editing && (
        <Editor settings={settings} probing={probing} close={() => setEditing(false)}
          saved={(result) => setSettings((prev) => ({ ...result, defaults: { ...prev?.defaults, ...result.defaults } }))} />
      )}
    </section>
  );
}

function Editor({ settings, probing, close, saved }: {
  settings: Settings; probing: boolean; close: () => void; saved: (result: Settings) => void;
}) {
  const [draft, setDraft] = useState<Values>(() => Object.fromEntries(Object.keys(settings.units)
    .map((id) => [id, settings.values[id]?.replace(/%$/, "") ?? ""])));
  const [units, setUnits] = useState<Values>(() => Object.fromEntries(Object.entries(settings.units)
    .map(([id, choices]) => {
      const raw = settings.values[id] ?? settings.defaults?.[id]?.value;
      return [id, raw ? (raw.endsWith("%") ? "%" : "tokens") : choices[0]];
    })));
  const [busy, setBusy] = useState(false);
  const changes: Values = {};
  const maximum = (id: string) => units[id] === "%" ? 100 : settings.defaults?.[id]?.cap ?? 2147483647;
  const invalid = (id: string) => !!draft[id] && (!/^[1-9]\d*$/.test(draft[id])
    || Number(draft[id]) > maximum(id));
  for (const id of Object.keys(draft)) {
    const value = draft[id] && units[id] === "%" ? draft[id] + "%" : draft[id];
    if (value !== (settings.values[id] ?? "")) changes[id] = value;
  }

  async function save() {
    setBusy(true);
    try {
      saved(await api<Settings>("compaction", { body: changes }));
      if ("claude" in changes) window.dispatchEvent(new Event("rz-compaction-change"));
      close();
      toast("已保存自动压缩阈值");
    } catch (err) {
      toast(loadError(err), "error");
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={() => !busy && close()} fullWidth maxWidth="xs">
      <DialogTitle>自动压缩阈值</DialogTitle>
      <DialogContent>
        <div className="rz-settings-block">
          <p className="dim">按默认模型显示。留空恢复默认，工具下次启动时生效。</p>
          {Object.entries(settings.units).map(([id, choices]) => {
            const ref = settings.defaults?.[id];
            const hint = draft[id] && ref ? (ref.estimate ? "默认约 " : "默认 ") + format(ref.value) : undefined;
            return (
              <div className="rz-compact-field" key={id}>
                <TextField fullWidth size="small" label={names[id] ?? id}
                  placeholder={id === "claude" && probing ? "读取中…" : placeholder(ref, units[id])}
                  value={draft[id]} disabled={busy} error={invalid(id)}
                  helperText={invalid(id) ? `请输入 1–${maximum(id).toLocaleString("en-US")} 的整数` : hint}
                  onChange={(e) => setDraft({ ...draft, [id]: e.target.value.trim() })}
                  slotProps={{ htmlInput: { inputMode: "numeric" }, inputLabel: { shrink: true },
                    input: { endAdornment: choices.length === 1 ? <InputAdornment position="end">{units[id]}</InputAdornment> : undefined } }} />
                {choices.length > 1 && (
                  <TextField select size="small" value={units[id]} disabled={busy} label="单位"
                    onChange={(e) => setUnits({ ...units, [id]: e.target.value })}>
                    {choices.map((unit) => <MenuItem key={unit} value={unit}>{unit}</MenuItem>)}
                  </TextField>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={close}>取消</Button>
        <Button disabled={busy || !Object.keys(changes).length || Object.keys(changes).some(invalid)} onClick={save}>保存</Button>
      </DialogActions>
    </Dialog>
  );
}
