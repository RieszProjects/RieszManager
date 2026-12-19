/** Reader sticky notes persisted by the runner (runner/riesz_runner/notes.py). */
import { create } from "zustand";
import { api, ApiError } from "@/api/client";
import { socket } from "@/api/socket";
import type { SessionSummary } from "@/api/types";
import { useApp } from "@/store/app";
import { toast, useUi } from "@/store/ui";
import { noteResponseIsFresh } from "./noteVersion";

export type NoteColor = "amber" | "sage" | "slate" | "rose";

export interface Note {
  id: string;
  sessionId: string;
  title: string;
  content: string;
  color: NoteColor;
  createdAt: number;
  updatedAt: number;
}

export interface NoteInput {
  sessionId?: string;
  title?: string;
  content: string;
  color?: NoteColor;
  id?: string;
}

export interface NoteUpdateInput extends Partial<Pick<Note, "title" | "content" | "color">> {
  /** Snapshot `updatedAt` the edit started from; the runner answers 409 if it changed meanwhile. */
  baseUpdatedAt?: number;
  /** Explicit overwrite after the user chose to keep their draft over a newer version. */
  force?: boolean;
}

/** Session IDs connected to `sessionId` via handoffs, so notes stay with a continued session. */
export function sessionChain(sessions: Record<string, SessionSummary>, sessionId: string | null): Set<string> {
  const out = new Set<string>();
  if (!sessionId) return out;
  const queue = [sessionId];
  while (queue.length && out.size < 20) {
    const cur = queue.pop()!;
    if (out.has(cur)) continue;
    out.add(cur);
    const s = sessions[cur];
    if (s?.handedOffTo && !out.has(s.handedOffTo)) queue.push(s.handedOffTo);
    for (const other of Object.values(sessions)) {
      if (other.handedOffTo === cur && !out.has(other.sessionId)) queue.push(other.sessionId);
    }
  }
  return out;
}

export function notesForSession(items: Note[], sessions: Record<string, SessionSummary>, sessionId: string | null): Note[] {
  if (!sessionId) return [];
  const chain = sessionChain(sessions, sessionId);
  return items.filter((n) => chain.has(n.sessionId));
}

interface NotesStore {
  items: Note[];
  loaded: boolean;
  open: boolean;
  minimized: boolean;
  focusNoteId: string | null;
  pulse: number;
  /** Mounted note forms whose draft differs from the saved note. */
  dirtyForms: ReadonlySet<string>;
  /** Exit waiting for confirmation because at least one form is dirty. */
  pendingExit: (() => void) | null;

  load: () => Promise<void>;
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  openNote: (noteId?: string | null) => void;
  clearFocus: () => void;
  setMinimized: (minimized: boolean) => void;
  setFormDirty: (id: string, dirty: boolean) => void;
  requestExit: (action: () => void) => void;
  confirmExit: () => void;
  cancelExit: () => void;
  create: (input: NoteInput) => Promise<Note>;
  update: (id: string, input: NoteUpdateInput) => Promise<Note>;
  remove: (id: string) => Promise<void>;
  clear: (sessionId?: string) => Promise<void>;
}

let loadRequest = 0;
/** Bumped by every local item mutation so an older full-list response cannot undo it. */
let stateEpoch = 0;
/** The runner's `clear` event has no ids: invalidate every save already in flight at that point. */
let clearEpoch = 0;
const removedNoteIds = new Set<string>();

/** A save may only commit its response while this note and the clear generation are unchanged. */
export function noteStillPresent(noteId: string, clearAtStart: number): boolean {
  return clearAtStart === clearEpoch && !removedNoteIds.has(noteId) && useNotes.getState().items.some((n) => n.id === noteId);
}

export function notesClearEpoch(): number {
  return clearEpoch;
}

/** Apply a write response only when it is not older than the version already cached for that note. */
function applyNoteIfFresh(note: Note): boolean {
  const current = useNotes.getState().items.find((item) => item.id === note.id);
  if (!noteResponseIsFresh(current, note)) return false;
  stateEpoch++;
  useNotes.setState((s) => ({ items: [note, ...s.items.filter((item) => item.id !== note.id)] }));
  return true;
}

export const useNotes = create<NotesStore>((set, get) => ({
  items: [],
  loaded: false,
  open: false,
  minimized: false,
  focusNoteId: null,
  pulse: 0,
  dirtyForms: new Set<string>(),
  pendingExit: null,

  load: async () => {
    const request = ++loadRequest;
    const epoch = stateEpoch;
    const res = await api<{ notes: Note[] }>("notes");
    if (request !== loadRequest || epoch !== stateEpoch) return;
    const next = res.notes ?? [];
    const nextIds = new Set(next.map((n) => n.id));
    for (const note of get().items) {
      if (!nextIds.has(note.id)) removedNoteIds.add(note.id);
    }
    for (const id of nextIds) removedNoteIds.delete(id);
    set({ items: res.notes ?? [], loaded: true });
  },
  setOpen: (open) => {
    const apply = () => set((s) => ({ open, minimized: open ? false : s.minimized, pendingExit: null }));
    if (!open && get().open) get().requestExit(apply);
    else apply();
  },
  toggleOpen: () => {
    const s = get();
    if (s.open && !s.minimized) s.setOpen(false);
    else set({ open: true, minimized: false });
  },
  openNote: (noteId) =>
    set({
      open: true,
      minimized: false,
      focusNoteId: noteId ?? null,
      pendingExit: null,
    }),
  clearFocus: () => set({ focusNoteId: null }),
  setMinimized: (minimized) => {
    if (minimized) get().requestExit(() => set({ minimized: true, pendingExit: null }));
    else set({ minimized: false });
  },
  setFormDirty: (id, dirty) =>
    set((s) => {
      if (s.dirtyForms.has(id) === dirty) return s;
      const next = new Set(s.dirtyForms);
      if (dirty) next.add(id);
      else next.delete(id);
      return { dirtyForms: next };
    }),
  requestExit: (action) => {
    if (get().dirtyForms.size === 0) action();
    else set({ pendingExit: action });
  },
  confirmExit: () => {
    const action = get().pendingExit;
    set({ pendingExit: null });
    action?.();
  },
  cancelExit: () => set({ pendingExit: null }),
  create: async (input) => {
    const res = await api<{ note: Note }>("notes", { body: input });
    // The POST response is the success boundary. A failed follow-up refresh must not
    // make the UI keep an orphan draft and invite a duplicate create on retry.
    if (res.note) {
      removedNoteIds.delete(res.note.id);
      applyNoteIfFresh(res.note);
    }
    void get().load().catch(() => undefined);
    return res.note;
  },
  update: async (id, input) => {
    const clearAtStart = clearEpoch;
    try {
      const res = await api<{ note: Note }>(`notes/${encodeURIComponent(id)}/update`, { body: input });
      if (res.note) {
        // The runner sorts by updatedAt desc, so the just-saved note goes to the front.
        if (noteStillPresent(id, clearAtStart)) {
          // A WS refresh may already have cached a later update to this note while this HTTP
          // response was delayed. An older response must not replace it (or invalidate its load).
          if (applyNoteIfFresh(res.note)) void get().load().catch(() => undefined);
        } else {
          // A clear generation bumped while this write was in flight. A 200 means the server stored
          // it, but a clear may have deleted the note afterwards (or only cleared another session).
          // Re-read the server list without writing this response back, so callers checking presence
          // at the current clearEpoch distinguish a surviving save from a deleted note.
          await get().load().catch(() => undefined);
        }
      } else {
        await get().load();
      }
      return res.note;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Surface the latest version in the list; open edit forms keep their frozen baseline and draft.
        const latest = err.data.note as Note | undefined;
        if (latest && typeof latest.id === "string" && noteStillPresent(id, clearAtStart)) {
          // The 409 snapshot can itself arrive late; guard it exactly like a successful response.
          if (applyNoteIfFresh(latest)) void get().load().catch(() => undefined);
        } else if (!latest) {
          await get().load().catch(() => undefined);
        }
      }
      throw err;
    }
  },
  remove: async (id) => {
    removedNoteIds.add(id);
    stateEpoch++;
    set((s) => ({ items: s.items.filter((n) => n.id !== id) }));
    try {
      await api(`notes/${id}/delete`, { body: {} });
    } finally {
      // Also when it failed: the note comes back instead of staying hidden.
      await get().load().catch(() => undefined);
    }
  },
  clear: async (sessionId) => {
    await api("notes/clear", { body: sessionId ? { sessionId } : {} });
    clearEpoch++;
    stateEpoch++;
    await get().load();
  },
}));

let started = false;

/** Load sticky notes and keep them live over the global WebSocket. */
export function startNotes(): void {
  if (started) return;
  started = true;
  const load = () => void useNotes.getState().load().catch(() => undefined);
  load();
  socket.onEvent((raw) => {
    const event = raw as { ev?: string; action?: string; note?: Note; id?: string };
    if (event.ev !== "notes") return;
    if (event.action === "delete" && typeof event.id === "string") {
      removedNoteIds.add(event.id);
      stateEpoch++;
      useNotes.setState((s) => ({ items: s.items.filter((n) => n.id !== event.id) }));
    } else if (event.action === "clear") {
      clearEpoch++;
      stateEpoch++;
    }
    load();
    if (event.action === "create" && event.note) {
      const { route, subagent } = useUi.getState();
      const activeSid = subagent?.sessionId ?? (route.view === "session" ? route.sessionId : null);
      if (!activeSid) return;
      const chain = sessionChain(useApp.getState().sessions, activeSid);
      if (!chain.has(event.note.sessionId)) return;
      const store = useNotes.getState();
      useNotes.setState({ pulse: Date.now() });
      if (!store.open || store.minimized) {
        const label = event.note.title || event.note.content.split("\n")[0].slice(0, 28);
        toast(`新便签：${label}`, "info");
      }
    }
  });
}
