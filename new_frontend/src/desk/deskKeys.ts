import { useNotes } from "@/features/notes/store";
import { CLOSE_TASK_PANEL } from "@/lib/backStack";
import { useUi } from "@/store/ui";

// Route a single keypress to the foremost surface, before the composer can interrupt a running job.
export function deskEscape(event: KeyboardEvent, exit: () => void) {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  if (event.isComposing || event.keyCode === 229 || event.repeat) {
    event.stopPropagation();
    return;
  }
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
  const ui = useUi.getState();
  const target = event.target instanceof Element ? event.target : null;
  const modal = document.querySelector("body > .MuiModal-root:not(.MuiModal-hidden)");
  // The phone file dialog remains mounted for its exit transition after ui.file is cleared.
  if ((modal && !modal.querySelector(".rz-fileviewer")) || document.fullscreenElement) return;
  if (target?.closest(".rz-title-input, .rz-note-form") ||
      (target?.matches(".rz-composer textarea") && document.querySelector(".rz-suggest"))) return;

  event.preventDefault();
  event.stopPropagation();
  const notes = useNotes.getState();
  // In split view the file dialog does not trap focus. The tree can still own the key.
  if (ui.file) ui.openFile(null);
  else if (ui.gallery) ui.openGallery(null);
  else if (ui.leftOpen) ui.setLeftOpen(false);
  else if (ui.rightOverlay) ui.setRightOverlay(false);
  else if (document.querySelector(".rz-task-popper")) window.dispatchEvent(new Event(CLOSE_TASK_PANEL));
  else if (notes.open && !notes.minimized) notes.setOpen(false);
  else if (ui.subagent) ui.openSubagent(null);
  else exit();
}
