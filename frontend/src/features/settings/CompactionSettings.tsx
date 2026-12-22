import { Button, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, MenuItem, TextField } from "@mui/material";
import { Gauge } from "lucide-react";
import { useState } from "react";
import { api, ApiError } from "@/api/client";
import { toast } from "@/store/ui";

const names: Record<string, string> = {
  claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", gemini: "Gemini CLI", dsh: "DSH",
};
type Values = Record<string, string>;
interface Settings { values: Values; units: Record<string, string[]> }

export function CompactionSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Values>({});
  const [units, setUnits] = useState<Values>({});
  const [busy, setBusy] = useState(false);

  async function edit() {
    setBusy(true);
    try {
      const s = await api<Settings>("compaction");
      const values: Values = {}, selected: Values = {};
      for (const [id, choices] of Object.entries(s.units)) {
        const raw = s.values[id];
        values[id] = raw?.replace(/%$/, "") ?? "";
        selected[id] = raw ? (raw.endsWith("%") ? "%" : "tokens") : choices[0];
      }
      setDraft(values);
      setUnits(selected);
      setSettings(s);
    } catch (err) {
      toast(err instanceof ApiError && err.status === 404 ? "请等待 Runner 更新后重试" : (err as Error).message, "error");
    } finally { setBusy(false); }
  }

  const changes: Values = {};
  const invalid = (id: string) => !!draft[id] && (!/^[1-9]\d*$/.test(draft[id])
    || Number(draft[id]) > (units[id] === "%" ? 100 : 2147483647));
  for (const id of Object.keys(draft)) {
    const value = draft[id] && units[id] === "%" ? draft[id] + "%" : draft[id];
    if (value !== (settings?.values[id] ?? "")) changes[id] = value;
  }

  async function save() {
    setBusy(true);
    try {
      await api("compaction", { body: changes });
      if ("claude" in changes) window.dispatchEvent(new Event("rz-compaction-change"));
      setSettings(null);
      toast("已保存自动压缩阈值");
    } catch (err) {
      toast(err instanceof ApiError && err.status === 404 ? "请等待 Runner 更新后重试" : (err as Error).message, "error");
    } finally { setBusy(false); }
  }

  return (
    <div className="rz-settings-row">
      <div className="rz-settings-title"><Gauge size={17} /> 自动压缩阈值</div>
      <Button size="small" disabled={busy} onClick={edit}>设置阈值</Button>
      <Dialog open={!!settings} onClose={() => !busy && setSettings(null)} fullWidth maxWidth="xs">
        <DialogTitle>自动压缩阈值</DialogTitle>
        <DialogContent>
          <div className="rz-settings-block">
            <p className="dim">全局设置，工具进程下次启动时生效。留空恢复默认。</p>
            {Object.entries(settings?.units ?? {}).map(([id, choices]) => (
              <div className="rz-compact-field" key={id}>
                <TextField fullWidth size="small" label={names[id] ?? id} placeholder="默认"
                  value={draft[id]} disabled={busy} error={invalid(id)}
                  helperText={invalid(id) ? (units[id] === "%" ? "请输入 1–100 的整数" : "请输入 1–2147483647 的整数") : undefined}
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
            ))}
          </div>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setSettings(null)}>取消</Button>
          <Button disabled={busy || !Object.keys(changes).length || Object.keys(draft).some(invalid)} onClick={save}>保存</Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
