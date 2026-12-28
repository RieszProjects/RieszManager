import { useEffect, useRef } from "react";
import { App } from "@/App";
import { listenForNotificationClicks } from "@/lib/push";
import { useSessions } from "@/store/sessions";
import { notesSessionId, useUi } from "@/store/ui";

// The shared worker handles notifications only. It has no fetch or cache handler.
if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/push-sw.js").catch(() => undefined);
  listenForNotificationClicks();
}

// TaskButton owns the popover and its live subscription. It mounts only once
// the session supplies a status or checklist, and has no external open state.
function OpenTasks({ sessionId }: { sessionId: string }) {
  const pending = useRef(true);
  const current = useUi(notesSessionId);
  const available = useSessions((s) => {
    const state = s.data[sessionId]?.state;
    return Boolean(state?.taskStatus || state?.taskChecklist?.length);
  });
  useEffect(() => {
    if (current !== sessionId) pending.current = false;
    if (!pending.current || !available) return;
    const button = document.querySelector<HTMLButtonElement>(
      '.rz-chat-head button[aria-label^="任务"][aria-expanded]',
    );
    if (!button) return;
    pending.current = false;
    if (button.getAttribute("aria-expanded") === "false") button.click();
  }, [current, available, sessionId]);
  return null;
}

export default function Manager({ tasks }: { tasks?: string }) {
  return (
    <>
      <App />
      {tasks && <OpenTasks sessionId={tasks} />}
    </>
  );
}
