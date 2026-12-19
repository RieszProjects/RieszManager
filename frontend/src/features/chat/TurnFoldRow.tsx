/** One collapsible execution-details row per contiguous run of turn details (see turnGroups.ts). */
import { ChevronRight, ListTree } from "lucide-react";
import { memo, useId } from "react";
import { ItemView } from "./MessageItems";
import type { TurnFoldRow } from "./turnGroups";

export function turnFoldSummary(row: Pick<TurnFoldRow, "toolCount" | "stepCount">): string {
  if (row.toolCount > 0 && row.stepCount > 0) return `${row.toolCount} 次工具调用 · ${row.stepCount} 个中间步骤`;
  if (row.toolCount > 0) return `${row.toolCount} 次工具调用`;
  return `${row.stepCount} 个中间步骤`;
}

interface Props {
  row: TurnFoldRow;
  /** Manual choice for this fold, or null to follow automatic state (open while active, folded once finished). */
  manualOpen: boolean | null;
  onToggle: (foldKey: string, open: boolean) => void;
}

export const TurnFoldRowView = memo(function TurnFoldRowView({ row, manualOpen, onToggle }: Props) {
  const open = manualOpen ?? row.active;
  const panelId = useId();
  return (
    <div className={`rz-turn-fold${open ? " open" : ""}`}>
      <button
        type="button"
        className="rz-turn-fold-head"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onToggle(row.turnKey, !open)}
      >
        <ChevronRight size={14} className="rz-chevron" />
        <ListTree size={13} className="rz-turn-fold-icon" />
        <span className="rz-turn-fold-summary">{turnFoldSummary(row)}</span>
        {row.hasError && <span className="rz-turn-fold-error">含失败</span>}
      </button>
      <div id={panelId} className="rz-turn-fold-body" hidden={!open}>
        {open && row.details.map((it) => <ItemView key={it.key} item={it} />)}
      </div>
    </div>
  );
});
