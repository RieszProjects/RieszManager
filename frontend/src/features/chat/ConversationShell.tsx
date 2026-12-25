/**
 * Shared full-height conversation frame: ChatView, the read-only SubagentViewer, and the new-session page of a
 * project (which has no session yet, so no context).
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "@/store/ui";
import { droppedFiles, isFileDrag } from "../composer/fileDrop";
import { AttachmentDropContext } from "../composer/useAttachments";
import { useIsMobile } from "@/lib/useIsMobile";
import { MobileHeaderButtons } from "../layout/MobileHeaderButtons";
import { RightDock, RightPanelButton } from "../layout/RightDock";
import { SessionContext, type SessionContextValue } from "./SessionContext";

interface Props {
  context?: SessionContextValue;
  headStart?: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  headActions?: ReactNode;
  body: ReactNode;
  bottom: ReactNode;
}

export function ConversationShell({
  context,
  headStart,
  title,
  subtitle,
  headActions,
  body,
  bottom,
}: Props) {
  const isMobile = useIsMobile();
  const receiver = useRef<((files: File[]) => void) | null>(null);
  const [dragging, setDragging] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const endDrag = () => {
    window.clearTimeout(timer.current);
    setDragging(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = receiver.current ? "copy" : "none";
    if (!receiver.current) return;
    setDragging(true);
    // OS drags cancelled outside the window may never deliver a leave event.
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(endDrag, 700);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX <= r.left || e.clientX >= r.right || e.clientY <= r.top || e.clientY >= r.bottom) endDrag();
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    endDrag();
    if (!isFileDrag(e.dataTransfer)) return;
    e.preventDefault();
    if (!receiver.current) return;
    const files = droppedFiles(e.dataTransfer);
    if (files.length) receiver.current(files);
    else toast("无法读取拖入的文件", "warning");
  };

  const frame = (
    <AttachmentDropContext.Provider value={receiver}>
      <div className="rz-chat" onDragEnterCapture={onDragOver} onDragOverCapture={onDragOver}
           onDragLeave={onDragLeave} onDropCapture={onDrop}>
        <header className="rz-chat-head">
          {isMobile && <MobileHeaderButtons side="left" />}
          {headStart}
          <div className="rz-chat-title">
            <div className="clamp-1 rz-chat-title-text">{title}</div>
            <div className="rz-chat-sub">{subtitle}</div>
          </div>
          {headActions}
          {isMobile ? <MobileHeaderButtons side="right" /> : <RightPanelButton />}
        </header>
        <div className="rz-chat-row">
          <div className="rz-chat-col">
            <div className="rz-chat-body">{body}</div>
            <div className="rz-chat-bottom">{bottom}</div>
          </div>
          <RightDock />
        </div>
        {dragging && <div className="rz-dropzone">松开以添加附件</div>}
      </div>
    </AttachmentDropContext.Provider>
  );
  return context ? <SessionContext.Provider value={context}>{frame}</SessionContext.Provider> : frame;
}
