/** Session-scoped dialog for pairing, renaming, monitoring, and disconnecting local computer nodes. */
import {
  Button, Dialog, DialogContent, DialogTitle, IconButton, TextField, Tooltip,
} from "@mui/material";
import { Check, CircleCheck, CircleSlash, CircleX, Copy, Laptop, LoaderCircle, Pencil, Plus, Power, RefreshCw, Square, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { copyText } from "@/lib/clipboard";
import { sessionTitle as getSessionTitle, useApp } from "@/store/app";
import { toast } from "@/store/ui";
import { NodeApprovalCard, RISK_LABEL } from "./NodeApprovalBanner";
import { NODE_MODE_LABEL, accessibleNodeOwners, type LiveNodeInfo, type NodeCommand, useNodes } from "./store";

const CMD_ICON = { running: LoaderCircle, done: CircleCheck, killed: CircleSlash } as const;

function CmdItem({ cmd, onKill }: { cmd: NodeCommand; onKill: () => void }) {
  const [expanded, setExpanded] = useState(cmd.status === "running");
  return (
    <div className={`rz-node-cmd status-${cmd.status}`}>
      <div className="rz-node-cmd-head" onClick={() => setExpanded((e) => !e)}>
        {(() => {
          const Icon = CMD_ICON[cmd.status as keyof typeof CMD_ICON] ?? CircleX;
          return <Icon size={13} className={`rz-node-cmd-status${cmd.status === "running" ? " spin" : ""}`} />;
        })()}
        <span className="mono clamp-1 rz-node-cmd-text">{cmd.command}</span>
        {cmd.status === "running" && (
          <Tooltip title="终止该命令">
            <IconButton size="small" onClick={(e) => { e.stopPropagation(); onKill(); }} className="rz-danger">
              <Square size={12} />
            </IconButton>
          </Tooltip>
        )}
      </div>
      {expanded && (
        <div className="rz-node-cmd-body">
          {cmd.riskReason && <div className="dim">{RISK_LABEL[cmd.risk] ?? cmd.risk}：{cmd.riskReason}</div>}
          <pre className="mono rz-node-cmd-out">{cmd.output || "（暂无输出）"}</pre>
        </div>
      )}
    </div>
  );
}

function NodeCard({ n, inherited }: { n: LiveNodeInfo; inherited?: boolean }) {
  const kick = useNodes((s) => s.kick);
  const rename = useNodes((s) => s.rename);
  const killCommand = useNodes((s) => s.killCommand);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(n.name);

  const cmds = [...n.runningCommands, ...n.recentCommands.slice().reverse()].slice(0, 8);

  const saveRename = async () => {
    const trimmed = draftName.trim();
    setEditingName(false);
    if (!trimmed || trimmed === n.name) return;
    try {
      await rename(n.id, trimmed);
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  return (
    <div className="rz-node-card online">
      <div className="rz-node-card-head">
        <span className="rz-node-dot on" />
        <div className="rz-node-card-title">
          {editingName ? (
            <div className="rz-node-name-row">
              <TextField
                size="small"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") void saveRename();
                  if (e.key === "Escape") {
                    e.stopPropagation();     // ends the edit, not the dialog
                    setEditingName(false);
                  }
                }}
                autoFocus
                sx={{ "& input": { py: 0.4, fontSize: 13 } }}
              />
              <IconButton size="small" onClick={() => void saveRename()}><Check size={14} /></IconButton>
              <IconButton size="small" onClick={() => setEditingName(false)}><X size={14} /></IconButton>
            </div>
          ) : (
            <div className="rz-node-name-row">
              <strong>{n.name}</strong>
              <Tooltip title="改名">
                <IconButton size="small" onClick={() => { setDraftName(n.name); setEditingName(true); }}>
                  <Pencil size={12} />
                </IconButton>
              </Tooltip>
            </div>
          )}
          <span className="dim">{n.os || n.platform || "未知系统"}</span>
        </div>
        <div className="rz-node-card-actions">
          {inherited && (
            <Tooltip title={`继承自父会话「${n.sessionTitle}」`}>
              <span className="rz-tag">继承自父会话</span>
            </Tooltip>
          )}
          <Tooltip title="权限模式（在电脑端切换）">
            <span className="rz-tag">{NODE_MODE_LABEL[n.mode] ?? n.mode}</span>
          </Tooltip>
          <Tooltip title="断开">
            <IconButton size="small" className="rz-danger" onClick={() => void kick(n.id)}>
              <Power size={15} />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      <div className="rz-node-meta">
        {n.note && <div>备注：{n.note}</div>}
        {n.dirs.length
          ? <div className="mono dim">允许目录：{n.dirs.join("  |  ")}</div>
          : <div className="rz-node-warn">没有允许的目录（在电脑端添加）</div>}
      </div>

      {cmds.length > 0 && (
        <div className="rz-node-cmds">
          {cmds.map((c) => <CmdItem key={c.id} cmd={c} onKill={() => void killCommand(n.id, c.id)} />)}
        </div>
      )}
    </div>
  );
}

/** A command to copy and run on the computer; a spinner until the download token it needs has arrived. */
function CommandLine({ command, onCopy, children }: { command: string; onCopy: () => void; children?: ReactNode }) {
  return (
    <div className="rz-node-pair-cmd">
      {command ? <code className="mono">{command}</code> : <LoaderCircle size={14} className="spin dim" />}
      <span className="rz-spacer" />
      <Tooltip title="复制命令">
        <span>
          <IconButton size="small" disabled={!command} onClick={onCopy}>
            <Copy size={14} />
          </IconButton>
        </span>
      </Tooltip>
      {children}
    </div>
  );
}

export function NodesDialog() {
  const sessionId = useNodes((s) => s.dialogSessionId);
  const openForSession = useNodes((s) => s.openForSession);
  const nodes = useNodes((s) => s.nodes);
  const approvals = useNodes((s) => s.approvals);
  const pairings = useNodes((s) => s.pairings);
  const downloadToken = useNodes((s) => s.downloadToken);
  const downloadTokenPinned = useNodes((s) => s.downloadTokenPinned);
  const rotateDownloadToken = useNodes((s) => s.rotateDownloadToken);
  const createPairing = useNodes((s) => s.createPairing);
  const sessions = useApp((s) => s.sessions);
  const summary = sessionId ? sessions[sessionId] : undefined;

  const [busy, setBusy] = useState(false);

  if (!sessionId) return null;

  const owners = accessibleNodeOwners(sessionId, sessions);
  const myNodes = nodes.filter((n) => owners.has(n.sessionId));
  const myApprovals = approvals.filter((a) => owners.has(a.sessionId));
  const myPairings = pairings.filter((p) => p.sessionId === sessionId);
  const sessionTitle = summary ? getSessionTitle(summary) : sessionId.slice(0, 8);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-server";
  const bootstrapUrl = `${origin}/api/nodes/bootstrap.py?token=${encodeURIComponent(downloadToken)}`;
  // Without the download token the command would not work: nothing to show or copy until it has arrived.
  const oneLiner = downloadToken
    ? `python -c "import urllib.request as u; exec(u.urlopen(u.Request('${bootstrapUrl}', headers={'User-Agent': 'riesz-node/1'})).read())"`
    : "";

  const onCreatePair = async () => {
    setBusy(true);
    try {
      await createPairing(sessionId);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const copyCmd = async (cmd: string) => {
    if (await copyText(cmd)) toast("已复制", "success");
    else toast("复制失败", "error");
  };

  return (
    <Dialog open onClose={() => openForSession(null)} maxWidth="md" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, pr: 6 }}>
        <Laptop size={18} />
        <span className="clamp-1">本地电脑 · {sessionTitle}</span>
        <IconButton size="small" onClick={() => openForSession(null)} sx={{ position: "absolute", right: 12, top: 12 }}>
          <X size={18} />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers className="rz-nodes-dialog">
        {myApprovals.length > 0 && (
          <section className="rz-nodes-section">
            <h4>待审批（{myApprovals.length}）</h4>
            {myApprovals.map((ap) => <NodeApprovalCard key={ap.id} ap={ap} />)}
          </section>
        )}

        <section className="rz-nodes-section">
          <h4>已连接（{myNodes.length}）</h4>
          {myNodes.length === 0 ? (
            <div className="dim rz-nodes-empty">还没有连接的电脑</div>
          ) : (
            <div className="rz-nodes-list">
              {myNodes.map((n) => <NodeCard key={n.id} n={n} inherited={n.sessionId !== sessionId} />)}
            </div>
          )}
        </section>

        <section className="rz-nodes-section">
          <h4>连接本地电脑</h4>
          <div className="rz-nodes-pair-form">
            <Button variant="contained" size="small" startIcon={<Plus size={15} />} disabled={busy} onClick={onCreatePair}>
              生成配对码
            </Button>
          </div>

          {myPairings.map((p) => {
            const cmd = oneLiner && `${oneLiner} -- --code ${p.code}`;
            return (
              <div key={p.code} className="rz-node-pair-box">
                <div className="rz-node-pair-code">
                  <span className="mono">{p.code}</span>
                  <Tooltip title="复制配对码">
                    <IconButton size="small" onClick={() => void copyCmd(p.code)}><Copy size={13} /></IconButton>
                  </Tooltip>
                  <span className="rz-spacer" />
                  <span className="dim">5 分钟内有效</span>
                </div>
                <CommandLine command={cmd} onCopy={() => void copyCmd(cmd)} />
              </div>
            );
          })}

          <div className="rz-node-pair-box">
            <div className="rz-node-pair-code">
              <span className="rz-node-pair-label">通用启动命令</span>
              <span className="dim">需 Python 3.10+</span>
            </div>
            <CommandLine command={oneLiner} onCopy={() => void copyCmd(oneLiner)}>
              {!downloadTokenPinned && (
                <Tooltip title="重置下载口令（旧命令随即失效）">
                  <IconButton size="small" onClick={() => void rotateDownloadToken().catch((e) => toast((e as Error).message, "error"))}>
                    <RefreshCw size={14} />
                  </IconButton>
                </Tooltip>
              )}
            </CommandLine>
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
