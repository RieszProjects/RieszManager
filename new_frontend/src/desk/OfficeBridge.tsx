import { useCallback, useEffect, useRef, useState } from "react";
import { useNotes } from "@/features/notes/store";
import { ConfirmDialog } from "@/features/settings/ConfirmDialog";
import { useAuth } from "@/store/auth";
import { deskEscape } from "./deskKeys";
import { watchWorkbench } from "./workbenchReady";
import { toast } from "@/store/ui";

function notify(type: "office:ready" | "office:auth" | "office:close" | "office:error", message?: string) {
  if (parent !== window) parent.postMessage({ type, message }, location.origin);
}

function protectRecoveryCodes() {
  if (!document.querySelector(".rz-recovery-grid")) return false;
  toast("请先保存恢复码", "warning");
  return true;
}

export function OfficeBridge({ setup, workbench, unmount }: { setup: boolean; workbench: boolean; unmount: () => void }) {
  const status = useAuth((s) => s.status);
  const required = useAuth((s) => s.totpSetupRequired);
  const wasRequired = useRef(false);
  const [warning, setWarning] = useState("");

  useEffect(() => {
    if (status === "loading") return;
    // SettingsDialog refreshes auth only after the user acknowledges the recovery codes.
    if (status !== "authenticated" || (!required && (setup || wasRequired.current))) {
      notify("office:auth");
    } else {
      wasRequired.current = required;
      if (workbench && !required) {
        return watchWorkbench(() => notify("office:ready"), (message) => notify("office:error", message));
      }
      notify("office:ready");
    }
  }, [status, required, setup, workbench]);

  const close = useCallback(() => {
    // A verification request may have succeeded while the discard prompt was open.
    if (protectRecoveryCodes()) {
      setWarning("");
      return;
    }
    // Let React flush the native composer draft and disconnect before the host removes the frame.
    unmount();
    notify("office:close");
  }, [unmount]);

  useEffect(() => {
    if (setup || required || parent === window) return;
    function requestExit() {
      if (warning) return;
      // The archive stays mounted for the next visit.
      if (!workbench) return notify("office:close");
      if (protectRecoveryCodes()) return;
      const notes = useNotes.getState();
      if (notes.pendingExit) return;
      const media = document.querySelector(".rz-composer .rz-attachment, .rz-composer.recording");
      const form = document.querySelector('body > .MuiModal-root:not(.MuiModal-hidden) [role="dialog"] :is(input, textarea)');
      if (media || form) {
        setWarning([media && "未发送的附件或录音", form && "对话框中的修改", notes.dirtyForms.size && "未保存的便签"]
          .filter(Boolean).join("、") + "将丢失。");
      } else {
        notes.requestExit(close);
      }
    }
    function onMessage(event: MessageEvent) {
      if (event.source === parent && event.origin === location.origin && event.data?.type === "office:exit") requestExit();
    }
    const onKey = (event: KeyboardEvent) => deskEscape(event, requestExit);
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [warning, close, setup, required, workbench]);

  return (
    <ConfirmDialog open={Boolean(warning)} title="关闭工作台？" confirmLabel="放弃并关闭"
      cancelLabel="继续编辑" destructive onCancel={() => setWarning("")} onConfirm={close}>
      {warning}
    </ConfirmDialog>
  );
}
