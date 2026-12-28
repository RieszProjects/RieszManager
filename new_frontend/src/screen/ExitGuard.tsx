import { useEffect, useState } from "react";
import { useNotes } from "@/features/notes/store";
import { ConfirmDialog } from "@/features/settings/ConfirmDialog";

declare global {
  interface Window {
    requestCampusExit?: (close: () => void) => void;
  }
}

// Removing an iframe does not fire beforeunload. Note drafts have a native
// guard. Other forms keep their state locally, so track edits per mounted field.
export function ExitGuard() {
  const [pending, setPending] = useState<(() => void) | null>(null);
  useEffect(() => {
    const edited = new WeakSet<Element>();
    const mark = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) edited.add(event.target);
    };
    document.addEventListener("input", mark, true);
    window.requestCampusExit = (close) => {
      if (document.querySelector(".rz-recovery-grid")) return;
      const inputs = document.querySelectorAll('[role="dialog"] :is(input,textarea,[contenteditable])');
      if (document.querySelector(".rz-sched-form") || Array.from(inputs).some((el) => edited.has(el))) {
        setPending(() => close);
      } else {
        useNotes.getState().requestExit(close);
      }
    };
    return () => {
      document.removeEventListener("input", mark, true);
      delete window.requestCampusExit;
    };
  }, []);
  return (
    <ConfirmDialog
      open={Boolean(pending)}
      title="返回事务所？"
      confirmLabel="返回"
      cancelLabel="继续编辑"
      destructive
      onCancel={() => setPending(null)}
      onConfirm={() => {
        setPending(null);
        if (pending) useNotes.getState().requestExit(pending);
      }}
    >
      未保存的表单内容将丢失。
    </ConfirmDialog>
  );
}
