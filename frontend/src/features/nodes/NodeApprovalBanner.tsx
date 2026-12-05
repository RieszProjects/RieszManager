/** Approval prompts of local computers bound to a session: inline above the composer, and listed in NodesDialog. */
import { Button } from "@mui/material";
import { Check, Laptop, X } from "lucide-react";
import { useState } from "react";
import { useApp } from "@/store/app";
import { toast } from "@/store/ui";
import { accessibleNodeOwners, type NodeApproval, useNodes } from "./store";

export const RISK_LABEL: Record<string, string> = { low: "低风险", medium: "中风险", high: "高风险" };

const ACTION_LABEL: Record<string, string> = { push: "接收文件", pull: "取回文件" };

/** One command (or file transfer) a local computer waits to have approved. */
export function NodeApprovalCard({ ap }: { ap: NodeApproval }) {
  const resolveApproval = useNodes((s) => s.resolveApproval);
  const [busy, setBusy] = useState(false);

  const decide = async (allow: boolean) => {
    setBusy(true);
    try {
      await resolveApproval(ap.id, allow);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rz-prompt-card rz-node-prompt">
      <div className="rz-prompt-head">
        <Laptop size={16} />
        <span>「{ap.nodeName}」请求{ACTION_LABEL[ap.action] ?? "执行命令"}</span>
        <span className="rz-spacer" />
        <span className={`rz-tag risk-${ap.risk}`}>{RISK_LABEL[ap.risk] ?? ap.risk}</span>
      </div>
      <pre className="mono rz-node-approval-cmd">{ap.command}</pre>
      {ap.cwd && <div className="rz-prompt-target mono">目录：{ap.cwd}</div>}
      {ap.reason && <div className="rz-prompt-reason">{ap.reason}</div>}
      <div className="rz-prompt-actions">
        <Button variant="contained" size="small" startIcon={<Check size={14} />} disabled={busy} onClick={() => void decide(true)}>
          允许
        </Button>
        <Button variant="outlined" size="small" color="error" startIcon={<X size={14} />} disabled={busy} onClick={() => void decide(false)}>
          拒绝
        </Button>
      </div>
    </div>
  );
}

/** Above the composer: the session's oldest waiting approval. */
export function NodeApprovalBanner({ sessionId }: { sessionId: string }) {
  const approvals = useNodes((s) => s.approvals);
  const sessions = useApp((s) => s.sessions);
  const owners = accessibleNodeOwners(sessionId, sessions);
  const mine = approvals.filter((a) => owners.has(a.sessionId));
  if (!mine.length) return null;
  return <NodeApprovalCard key={mine[0].id} ap={mine[0]} />;
}
