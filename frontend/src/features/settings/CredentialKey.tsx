/** One shared API-key credential row: paste a key or run a command that prints it. */
import { Button, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { CircleCheck, CircleDashed } from "lucide-react";
import { useState } from "react";
import { api } from "@/api/client";
import type { ProviderKey } from "@/api/types";
import { invalidateAllCommands } from "@/features/composer/useCommands";
import { refreshHarnesses } from "@/lib/harnesses";
import { toast } from "@/store/ui";

interface Result {
  ok: boolean;
  detail?: string;
  providers: ProviderKey[];
}

export function KeyRow({ p, onChanged }: {
  p: ProviderKey;
  onChanged: (list: ProviderKey[]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<"key" | "command">(p.source === "command" ? "command" : "key");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const run = async (action: "set" | "test" | "clear", body?: Record<string, string>) => {
    setBusy(true);
    try {
      const res = await api<Result>(`credentials/${p.id}/${action}`, { body: body ?? {} });
      onChanged(res.providers);
      if (action !== "clear") toast(res.ok ? `${p.name}：${res.detail ?? "可用"}` : `${p.name}：${res.detail ?? "不可用"}`, res.ok ? "success" : "error");
      if (action !== "test") {
        refreshHarnesses();
        invalidateAllCommands();
        setEditing(false);
        setValue("");
      }
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rz-key-row">
      <div className="rz-settings-row">
        <div className="rz-key-main">
          <div className="rz-settings-title">
            {p.configured ? <CircleCheck size={16} className="ok" /> : <CircleDashed size={16} />} {p.name}
          </div>
          <div className="dim mono clamp-1">
            {p.source === "command" ? `命令：${p.command}` : p.source === "key" ? "已保存 key" : "未设置"}
          </div>
        </div>
        <div className="rz-row-gap">
          {p.configured && !editing && <Button size="small" variant="outlined" disabled={busy} onClick={() => void run("test")}>测试</Button>}
          {!editing && (
            <Button size="small" variant="outlined" disabled={busy} onClick={() => { setConfirmClear(false); setKind(p.source === "command" ? "command" : "key"); setValue(p.source === "command" ? p.command ?? "" : ""); setEditing(true); }}>
              {p.configured ? "修改" : "设置"}
            </Button>
          )}
          {p.configured && !editing && (
            <Button size="small" variant="outlined" color="error" disabled={busy} onClick={() => setConfirmClear(true)}>清除</Button>
          )}
        </div>
      </div>
      {confirmClear && !editing && (
        <div className="rz-key-confirm" role="group" aria-label={`确认清除 ${p.name} API key`}>
          <div className="dim">将清除 {p.name} 的 API key。</div>
          <div className="rz-row-gap">
            <Button size="small" color="error" variant="contained" disabled={busy} onClick={() => { setConfirmClear(false); void run("clear"); }}>确认清除</Button>
            <Button size="small" disabled={busy} onClick={() => setConfirmClear(false)}>取消</Button>
          </div>
        </div>
      )}
      {editing && (
        <div className="rz-key-form">
          <ToggleButtonGroup size="small" exclusive value={kind} onChange={(_, v) => { if (v) { setKind(v); setValue(""); } }}>
            <ToggleButton value="key">粘贴 key</ToggleButton>
            <ToggleButton value="command">用命令获取</ToggleButton>
          </ToggleButtonGroup>
          <TextField
            autoFocus
            fullWidth
            size="small"
            type={kind === "key" ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            placeholder={kind === "key" ? `${p.name} API key` : "输出 key 的命令"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && value.trim()) void run("set", { [kind]: value }); }}
            slotProps={{ htmlInput: { className: "mono" } }}
          />
          <div className="rz-row-gap">
            <Button size="small" variant="contained" disabled={busy || !value.trim()} onClick={() => void run("set", { [kind]: value })}>保存</Button>
            <Button size="small" disabled={busy} onClick={() => { setEditing(false); setValue(""); }}>取消</Button>
          </div>
        </div>
      )}
    </div>
  );
}
