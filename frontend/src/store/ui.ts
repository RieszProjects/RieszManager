/** UI state: routing, panels, dialogs and toasts. */
import { create } from "zustand";
import { useNotes } from "@/features/notes/store";
import { takeOverlayEntry } from "@/lib/backStack";
import { storage } from "@/lib/storage";

export type Route =
  | { view: "home" }
  | { view: "project"; projectId: string }
  | { view: "session"; sessionId: string };

export function parseRoute(pathname: string): Route {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "s" && parts[1]) return { view: "session", sessionId: parts[1] };
  if (parts[0] === "p" && parts[1]) return { view: "project", projectId: decodeURIComponent(parts[1]) };
  return { view: "home" };
}

export function routePath(route: Route): string {
  if (route.view === "session") return `/s/${route.sessionId}`;
  if (route.view === "project") return `/p/${encodeURIComponent(route.projectId)}`;
  return "/";
}

/** The session whose notes are shown on screen (a subagent opened over a page belongs to its parent session). */
export function notesSessionId(state: { route: Route; subagent: SubagentTarget | null }): string | null {
  return state.subagent?.sessionId ?? (state.route.view === "session" ? state.route.sessionId : null);
}

export interface Toast {
  id: number;
  message: string;
  severity: "info" | "success" | "error" | "warning";
}

/** Images shown in the full-screen viewer: all images of one message, starting at `index`. */
export interface ImageGallery {
  urls: string[];
  index: number;
}

export interface FileTarget {
  project: string;
  path: string;
}

export interface SubagentTarget {
  sessionId: string;
  /** The Agent tool call that started the subagent. */
  toolUseId: string | null;
  /** The subagent itself, when known (opened from a session list). */
  agentId?: string;
  title: string;
  cwd: string | null;
  projectId: string | null;
}

interface UiStore {
  route: Route;
  /** Project shown in the right panel (follows the current session/project). */
  contextProject: string | null;
  leftOpen: boolean;
  /** Right panel shown as an overlay (phones and medium widths); wide screens always dock it. */
  rightOverlay: boolean;
  desktopLeftCollapsed: boolean;
  rightTab: "sessions" | "files";
  sidebarTab: "recent" | "projects";
  file: FileTarget | null;
  /** The subagent whose conversation is open (see SubagentViewer). */
  subagent: SubagentTarget | null;
  /** Sessions whose subagents are shown (true) or hidden (false) in the session lists; unset: shown while one runs or just finished. */
  subagentsOpen: Record<string, boolean | undefined>;
  /** Sessions whose "completed N" older subagents fold is expanded. */
  subagentsOlderOpen: Record<string, boolean | undefined>;
  /** Session whose scheduled wake-ups are being managed (see ScheduleDialog). */
  scheduleSession: string | null;
  gallery: ImageGallery | null;
  settingsOpen: boolean;
  browserOpen: boolean;
  newSessionOpen: boolean;
  newProjectOpen: boolean;
  renameTarget: { sessionId: string; title: string } | null;
  /** Show archived sessions and projects in lists (per device). */
  showArchived: boolean;
  /** Fold completed turns' execution details into collapsible rows (per device, off by default). */
  foldTurns: boolean;
  /** Larger hit targets, floating top-right composer actions, and compact edge doll (per device, off by default). */
  seniorMode: boolean;
  toasts: Toast[];

  navigate: (route: Route, replace?: boolean) => void;
  syncFromLocation: (event?: { state?: unknown }) => void;
  setContextProject: (id: string | null) => void;
  setLeftOpen: (open: boolean) => void;
  setRightOverlay: (open: boolean) => void;
  toggleDesktopLeft: () => void;
  setRightTab: (tab: UiStore["rightTab"]) => void;
  setSidebarTab: (tab: UiStore["sidebarTab"]) => void;
  openFile: (target: FileTarget | null) => void;
  openSubagent: (target: SubagentTarget | null) => void;
  /** `undefined` goes back to showing them only while there is activity. */
  setSubagentsOpen: (sessionId: string, open: boolean | undefined) => void;
  setSubagentsOlderOpen: (sessionId: string, open: boolean | undefined) => void;
  setScheduleSession: (sessionId: string | null) => void;
  openGallery: (gallery: ImageGallery | null) => void;
  setSettingsOpen: (open: boolean) => void;
  setBrowserOpen: (open: boolean) => void;
  setNewSessionOpen: (open: boolean) => void;
  setNewProjectOpen: (open: boolean) => void;
  setRenameTarget: (target: UiStore["renameTarget"]) => void;
  setShowArchived: (show: boolean) => void;
  setFoldTurns: (fold: boolean) => void;
  setSeniorMode: (on: boolean) => void;
  toast: (message: string, severity?: Toast["severity"]) => void;
  dismissToast: (id: number) => void;
}

let toastId = 0;

/** Run `action` immediately when no note draft is dirty, or after the user confirms discarding drafts. */
function guardNoteDrafts(action: () => void): void {
  const notes = useNotes.getState();
  if (notes.dirtyForms.size === 0) action();
  else notes.requestExit(action);
}

type UiSet = (partial: Partial<UiStore>) => void;

// Each history entry we push carries its position in the current stack (0, 1, 2, ... from the
// entry that was current when the app loaded). Adjacent entries in the browser's stack always
// differ by 1 in POS_KEY (pushState truncates forward entries and appends at currentIndex + 1,
// replaceState changes neither), so targetPos - prevPos is the exact history.go() delta back
// to an entry we started from. That lets a guarded Back/Forward step back via history.go()
// instead of overwriting entries or pushing new ones.
const POS_KEY = "rzPos";
let currentPos = 0;
let ignorePops = 0;
let pendingRestore: { originalPath: string; nextRoute: Route; userDelta: number } | null = null;

function readHistoryPos(state: unknown): number | null {
  if (!state || typeof state !== "object") return null;
  const value = (state as Record<string, unknown>)[POS_KEY];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function initHistoryPos(): void {
  if (typeof window === "undefined" || !window.history) return;
  const existing = readHistoryPos(window.history.state);
  if (existing !== null) currentPos = existing;
  else window.history.replaceState({ ...(window.history.state ?? {}), [POS_KEY]: currentPos }, "");
}

/** Allocate a fresh stack-adjacent position for a new pushState entry (also used by backStack overlays). */
export function pushHistoryPosState(extra: Record<string, unknown> = {}): Record<string, unknown> {
  currentPos += 1;
  return { ...(window.history.state ?? {}), ...extra, [POS_KEY]: currentPos };
}

/** Navigate to an already-visited history entry reached by browser Back/Forward (never pushState). */
function commitHistoryRoute(set: UiSet, route: Route, delta: number): void {
  // Suspend overlay-entry cleanup so backStack does not issue a competing history.go() as the dialog closes.
  takeOverlayEntry();
  if (delta !== 0) {
    ignorePops += 1;
    window.history.go(delta);
  }
  set({ route, subagent: null, leftOpen: false, rightOverlay: false });
}

/** Perform a route change without re-checking the draft guard (used once the user has confirmed). */
function commitRoute(set: UiSet, route: Route, replace: boolean): void {
  const path = routePath(route);
  if (path !== window.location.pathname) {
    if (replace || takeOverlayEntry()) {
      window.history.replaceState({ ...(window.history.state ?? {}), [POS_KEY]: currentPos }, "", path);
    } else {
      window.history.pushState(pushHistoryPosState(), "", path);
    }
  }
  set({ route, subagent: null, leftOpen: false, rightOverlay: false });
}

function applySeniorBodyClass(on: boolean): void {
  if (typeof document !== "undefined") {
    document.body?.classList.toggle("rz-senior", on);
  }
}

const initialSeniorMode = storage.get("seniorMode", false);
applySeniorBodyClass(initialSeniorMode);

export const useUi = create<UiStore>((set, get) => ({
  route: parseRoute(window.location.pathname),
  contextProject: null,
  leftOpen: false,
  rightOverlay: false,
  desktopLeftCollapsed: storage.get("leftCollapsed", false),
  rightTab: "files",
  sidebarTab: storage.get("sidebarTab.v2", "projects"),
  file: null,
  subagent: null,
  subagentsOpen: {},
  subagentsOlderOpen: {},
  scheduleSession: null,
  gallery: null,
  settingsOpen: false,
  browserOpen: false,
  newSessionOpen: false,
  newProjectOpen: false,
  renameTarget: null,
  showArchived: storage.get("showArchived", false),
  foldTurns: storage.get("foldTurns", false),
  seniorMode: initialSeniorMode,
  toasts: [],

  navigate: (route, replace = false) => {
    const commit = () => commitRoute(set, route, replace);
    if (notesSessionId(get()) !== notesSessionId({ route, subagent: null })) guardNoteDrafts(commit);
    else commit();
  },
  // Back that only closed an overlay leaves the URL unchanged: keep the same route object.
  syncFromLocation: (event) => {
    const prevPos = currentPos;
    const landedPos = readHistoryPos(window.history.state);
    const ignored = ignorePops > 0;
    if (ignored) ignorePops--;
    if (landedPos !== null) currentPos = landedPos;
    else window.history.replaceState({ ...(window.history.state ?? {}), [POS_KEY]: currentPos }, "");

    // A guarded traversal is returning to the entry we started on. Wait until its URL is live
    // before opening the confirm dialog, so the dialog and location always agree.
    if (pendingRestore) {
      if (window.location.pathname === pendingRestore.originalPath) {
        const pending = pendingRestore;
        pendingRestore = null;
        useNotes.getState().requestExit(() => commitHistoryRoute(set, pending.nextRoute, pending.userDelta));
        return;
      }
      pendingRestore = null;
      if (ignored) return;
    }
    if (ignored || routePath(get().route) === window.location.pathname) return;

    const s = get();
    const nextRoute = parseRoute(window.location.pathname);
    if (notesSessionId(s) !== notesSessionId({ route: nextRoute, subagent: null }) && useNotes.getState().dirtyForms.size > 0) {
      // Back/Forward already moved to the target entry. Step back to the entry we started on via
      // history.go (which leaves every history entry intact) and only open the dialog once back;
      // on confirm, complete the original traversal to that existing entry instead of pushing.
      const targetPos = readHistoryPos(event?.state) ?? landedPos;
      const delta = targetPos !== null ? targetPos - prevPos : 0;
      const userDelta = delta !== 0 ? delta : -1;
      pendingRestore = { originalPath: routePath(s.route), nextRoute, userDelta };
      ignorePops += 1;
      window.history.go(-userDelta);
      return;
    }
    set({ route: nextRoute, subagent: null });
  },
  setContextProject: (contextProject) => set({ contextProject }),
  setLeftOpen: (leftOpen) => set({ leftOpen }),
  setRightOverlay: (rightOverlay) => set({ rightOverlay }),
  toggleDesktopLeft: () =>
    set((s) => {
      storage.set("leftCollapsed", !s.desktopLeftCollapsed);
      return { desktopLeftCollapsed: !s.desktopLeftCollapsed };
    }),
  setRightTab: (rightTab) => set({ rightTab }),
  setSidebarTab: (sidebarTab) => {
    storage.set("sidebarTab.v2", sidebarTab);
    set({ sidebarTab });
  },
  openFile: (file) => set({ file }),
  openSubagent: (subagent) => {
    const commit = () =>
      set((s) => ({
        subagent,
        ...(subagent ? { leftOpen: false, rightOverlay: false, contextProject: subagent.projectId ?? s.contextProject } : {}),
      }));
    // Closing a subagent also switches the visible notes back to the parent session.
    if (notesSessionId(get()) !== notesSessionId({ route: get().route, subagent })) guardNoteDrafts(commit);
    else commit();
  },
  setSubagentsOpen: (sessionId, open) => set((s) => ({ subagentsOpen: { ...s.subagentsOpen, [sessionId]: open } })),
  setSubagentsOlderOpen: (sessionId, open) => set((s) => ({ subagentsOlderOpen: { ...s.subagentsOlderOpen, [sessionId]: open } })),
  setScheduleSession: (scheduleSession) => set({ scheduleSession }),
  openGallery: (gallery) => set({ gallery }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setBrowserOpen: (browserOpen) => set({ browserOpen }),
  setNewSessionOpen: (newSessionOpen) => set({ newSessionOpen }),
  setNewProjectOpen: (newProjectOpen) => set({ newProjectOpen }),
  setRenameTarget: (renameTarget) => set({ renameTarget }),
  setShowArchived: (showArchived) => {
    storage.set("showArchived", showArchived);
    set({ showArchived });
  },
  setFoldTurns: (foldTurns) => {
    storage.set("foldTurns", foldTurns);
    set({ foldTurns });
  },
  setSeniorMode: (seniorMode) => {
    storage.set("seniorMode", seniorMode);
    applySeniorBodyClass(seniorMode);
    set({ seniorMode });
  },
  toast: (message, severity = "info") =>
    set((s) => ({ toasts: [...s.toasts, { id: ++toastId, message, severity }] })),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

initHistoryPos();

export const toast = (message: string, severity: Toast["severity"] = "info") => useUi.getState().toast(message, severity);
