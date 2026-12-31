import { useCallback, useEffect, useRef, useState } from "react";
import { useNotes } from "@/features/notes/store";
import { takeOverlayEntry } from "@/lib/backStack";
import { ConfirmDialog } from "@/features/settings/ConfirmDialog";
import { useAuth } from "@/store/auth";
import { deskEscape } from "./deskKeys";
import { watchWorkbench } from "./workbenchReady";
import { toast } from "@/store/ui";

// Read before the embedded router replaces the URL. Older hosts cannot
// acknowledge the end of a closing animation.
const animatedExit = new URLSearchParams(location.search).get("fold") === "1";

function notify(
  type: "office:ready" | "office:auth" | "office:close" | "office:approved" | "office:error",
  message?: string,
) {
  if (parent !== window) parent.postMessage({ type, message }, location.origin);
}

function protectRecoveryCodes() {
  if (!document.querySelector(".rz-recovery-grid")) return false;
  toast("请先保存恢复码", "warning");
  return true;
}

// The browser counts routes in a child frame in its joint history. Retire
// the Manager's entries while the frame still exists, after exit approval.
function finish(unmount: () => void) {
  const depth = history.state?.rzPos;
  takeOverlayEntry();
  unmount();
  if (Number.isSafeInteger(depth) && depth > 0 && depth < history.length) {
    window.addEventListener("popstate", () => notify("office:close"), { once: true });
    history.go(-depth);
  } else notify("office:close");
}

export function OfficeBridge({
  setup,
  workbench,
  unmount,
}: {
  setup: boolean;
  workbench: boolean;
  unmount: () => void;
}) {
  const status = useAuth((s) => s.status);
  const required = useAuth((s) => s.totpSetupRequired);
  const wasRequired = useRef(false);
  const exiting = useRef(false);
  const [warning, setWarning] = useState("");

  useEffect(() => {
    if (status === "loading") return;
    // SettingsDialog refreshes auth only after the user acknowledges the recovery codes.
    if (status !== "authenticated" || (!required && (setup || wasRequired.current))) {
      notify("office:auth");
    } else {
      wasRequired.current = required;
      if (workbench && !required) {
        return watchWorkbench(
          () => notify("office:ready"),
          (message) => notify("office:error", message),
        );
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
    exiting.current = true;
    if (animatedExit) notify("office:approved");
    else {
      unmount();
      notify("office:close");
    }
  }, [unmount]);

  useEffect(() => {
    if (setup || required || parent === window) return;
    function requestExit() {
      if (warning || exiting.current) return;
      // The archive stays mounted for the next visit.
      if (!workbench) return notify("office:close");
      if (protectRecoveryCodes()) return;
      const notes = useNotes.getState();
      if (notes.pendingExit) return;
      const media = document.querySelector(".rz-composer .rz-attachment, .rz-composer.recording");
      const form = document.querySelector(
        'body > .MuiModal-root:not(.MuiModal-hidden) [role="dialog"] :is(input, textarea)',
      );
      if (media || form) {
        setWarning(
          [media && "未发送的附件或录音", form && "对话框中的修改", notes.dirtyForms.size && "未保存的便签"]
            .filter(Boolean)
            .join("、") + "将丢失。",
        );
      } else {
        notes.requestExit(close);
      }
    }
    function onMessage(event: MessageEvent) {
      if (event.source !== parent || event.origin !== location.origin) return;
      if (event.data?.type === "office:exit") requestExit();
      if (!workbench && event.data?.type === "office:back") {
        const dialogs = document.querySelectorAll("body > .MuiModal-root:not(.MuiModal-hidden)");
        const top = dialogs[dialogs.length - 1] ?? document.activeElement ?? document.body;
        top.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      }
      if (event.data?.type === "office:finish" && exiting.current) {
        // Flush composer drafts only after the last visible frame of the closing animation.
        finish(unmount);
      }
    }
    const onKey = (event: KeyboardEvent) => deskEscape(event, requestExit);
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [warning, close, setup, required, workbench, unmount]);

  return (
    <ConfirmDialog
      open={Boolean(warning)}
      title="关闭工作台？"
      confirmLabel="放弃并关闭"
      cancelLabel="继续编辑"
      destructive
      onCancel={() => setWarning("")}
      onConfirm={close}
    >
      {warning}
    </ConfirmDialog>
  );
}
