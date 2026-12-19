/** Non-modal, draggable, resizable in-page floating window for reader sticky notes. */
import { IconButton, Tooltip } from "@mui/material";
import { Copy, GripHorizontal, Maximize2, Minus, Pencil, Plus, StickyNote, Trash2, TriangleAlert, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ApiError } from "@/api/client";
import { Markdown } from "@/components/Markdown";
import { ConfirmDialog } from "@/features/settings/ConfirmDialog";
import { copyText } from "@/lib/clipboard";
import { relativeTime } from "@/lib/format";
import { storage } from "@/lib/storage";
import { useIsMobile } from "@/lib/useIsMobile";
import { useApp } from "@/store/app";
import { toast, useUi } from "@/store/ui";
import { noteStillPresent, notesClearEpoch, notesForSession, sessionChain, useNotes, type Note, type NoteColor } from "./store";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_W = 290;
const MAX_W = 640;
const MIN_H = 220;
const DEFAULT_W = 368;
const DEFAULT_H = 440;
const COLORS: NoteColor[] = ["amber", "sage", "slate", "rose"];
const COLOR_NAMES: Record<NoteColor, string> = { amber: "琥珀", sage: "灰绿", slate: "蓝灰", rose: "玫红" };
const NEW_NOTE_FORM_ID = "new-note";

interface NoteDraft {
  title: string;
  content: string;
  color: NoteColor;
}

interface NoteFormInitial extends NoteDraft {
  updatedAt?: number;
}

interface EditDraft {
  /** Frozen original note. Kept even after the remote note disappears. */
  baseline: Note;
  /** Controlled draft text; never stored in the remote `items` list. */
  value: NoteDraft;
}

const EMPTY_DRAFT: NoteDraft = { title: "", content: "", color: "amber" };

function draftFromNote(note: Note): NoteDraft {
  return { title: note.title, content: note.content, color: note.color };
}

function clampBox(b: Box): Box {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.max(MIN_W, Math.min(MAX_W, Math.min(b.w, vw - 24)));
  const h = Math.max(MIN_H, Math.min(Math.round(vh * 0.82), b.h));
  const x = Math.max(8, Math.min(vw - w - 8, b.x));
  const y = Math.max(8, Math.min(vh - 56, b.y));
  return { x, y, w, h };
}

function initialBox(): Box {
  const fallback: Box = {
    x: Math.max(16, window.innerWidth - DEFAULT_W - 22),
    y: 62,
    w: DEFAULT_W,
    h: DEFAULT_H,
  };
  const saved = storage.get<Box | null>("notesWin.v1", null);
  return clampBox(saved ?? fallback);
}

/** Shared by the "new note" form and each card's inline edit form so validation and controls stay identical. */
function NoteForm({
  formId,
  initial,
  value,
  onChange,
  latestUpdatedAt,
  saving,
  autoFocus = false,
  inline = false,
  deleted = false,
  onSubmit,
  onReloadLatest,
  onCancel,
}: {
  formId?: string;
  initial: NoteFormInitial;
  value: NoteDraft;
  onChange: (value: NoteDraft) => void;
  /** Latest saved `updatedAt` from the store, compared against the frozen `initial` snapshot. */
  latestUpdatedAt?: number;
  saving: boolean;
  autoFocus?: boolean;
  inline?: boolean;
  /** The remote note is gone; keep the draft and only offer explicit copy/save-as-new/discard. */
  deleted?: boolean;
  onSubmit: (draft: NoteDraft) => Promise<void>;
  onReloadLatest?: () => void;
  onCancel: () => void;
}) {
  const autoId = useId();
  const id = formId ?? autoId;
  const setFormDirty = useNotes((s) => s.setFormDirty);
  const requestExit = useNotes((s) => s.requestExit);
  const busyRef = useRef(false);
  const title = value.title;
  const content = value.content;
  const color = value.color;
  const dirty = title !== initial.title || content !== initial.content || color !== initial.color;
  const remoteChanged = inline && initial.updatedAt !== undefined
    && latestUpdatedAt !== undefined && latestUpdatedAt !== initial.updatedAt;

  useEffect(() => {
    setFormDirty(id, dirty);
    return () => setFormDirty(id, false);
  }, [id, dirty, setFormDirty]);

  const cancel = () => {
    if (saving) return;
    if (dirty) requestExit(onCancel);
    else onCancel();
  };

  const submit = async () => {
    const text = content.trim();
    if (!text || saving || busyRef.current) return;
    busyRef.current = true;
    try {
      await onSubmit({ title: title.trim(), content: text, color });
    } catch {
      // onSubmit reports its own error toast and keeps this form open with the draft intact.
    } finally {
      busyRef.current = false;
    }
  };

  const copyDraft = async () => {
    const text = title.trim() ? `${title.trim()}\n\n${content}` : content;
    if (await copyText(text)) toast("已复制草稿", "success");
  };

  return (
    <form
      className={`rz-note-form${inline ? " inline" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        // Safari IMEs often report isComposing=false with keyCode 229 during composition.
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          void submit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        }
      }}
    >
      {deleted ? (
        <div className="rz-note-remote deleted" role="alert">
          <TriangleAlert size={14} />
          <span>原便签已被删除，这份草稿只保留在当前页面；可复制或另存为新便签。</span>
          <button type="button" className="rz-btn" disabled={saving} onClick={() => void copyDraft()}>复制草稿</button>
        </div>
      ) : remoteChanged && (
        <div className="rz-note-remote" role="status">
          <TriangleAlert size={14} />
          <span>此便签刚被更新（可能是 agent 写入）</span>
          {onReloadLatest && (
            <button type="button" className="rz-btn" disabled={saving} onClick={onReloadLatest}>重新加载</button>
          )}
        </div>
      )}
      <input
        className="rz-note-input"
        placeholder="标题（可选）"
        aria-label="便签标题"
        value={title}
        maxLength={80}
        disabled={saving}
        onChange={(e) => onChange({ ...value, title: e.target.value })}
      />
      <textarea
        className="rz-note-textarea"
        placeholder="记一点需要一直对照看的内容…"
        aria-label="便签内容"
        rows={3}
        value={content}
        maxLength={4000}
        disabled={saving}
        onChange={(e) => onChange({ ...value, content: e.target.value })}
        autoFocus={autoFocus}
      />
      <div className="rz-note-form-foot">
        <div className="rz-note-colors">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`rz-note-color color-${c}${color === c ? " on" : ""}`}
              onClick={() => onChange({ ...value, color: c })}
              disabled={saving}
              aria-label={COLOR_NAMES[c]}
              aria-pressed={color === c}
            />
          ))}
        </div>
        <div className="rz-spacer" />
        <button type="button" className="rz-btn" disabled={saving} onClick={cancel}>{deleted ? "放弃草稿" : "取消"}</button>
        <button type="submit" className="rz-btn primary" disabled={saving || !content.trim()}>
          {saving ? "保存中…" : deleted ? "另存为新便签" : "保存"}
        </button>
      </div>
    </form>
  );
}

function NoteCard({
  note,
  highlighted,
  draft,
  deleted = false,
  onBeginEdit,
  onDraftChange,
  onDropEdit,
  onReloadEdit,
}: {
  note: Note;
  highlighted: boolean;
  /** Edit draft from NotesWindow. It outlives this card when the remote note disappears. */
  draft: EditDraft | null;
  deleted?: boolean;
  onBeginEdit: (note: Note) => void;
  onDraftChange: (noteId: string, value: NoteDraft) => void;
  onDropEdit: (noteId: string) => void;
  onReloadEdit: (note: Note) => void;
}) {
  const remove = useNotes((s) => s.remove);
  const update = useNotes((s) => s.update);
  const create = useNotes((s) => s.create);
  const cardRef = useRef<HTMLElement | null>(null);
  const [conflict, setConflict] = useState<NoteDraft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (highlighted) cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [highlighted]);

  useEffect(() => {
    if (deleted) setConflict(null);
  }, [deleted]);

  const onCopy = async () => {
    const text = note.title ? `${note.title}\n\n${note.content}` : note.content;
    if (await copyText(text)) toast("已复制便签", "success");
  };
  const onDelete = () => {
    void remove(note.id).catch((err: Error) => toast(err.message, "error"));
  };
  const editingDraft = draft;
  const onSave = async (draft: NoteDraft, force = false) => {
    if (!editingDraft) return;
    const originalId = editingDraft.baseline.id;
    const clearAtStart = notesClearEpoch();
    setSaving(true);
    try {
      if (deleted) {
        // Explicit "save as new": use the original conversation, never resurrect the old id.
        await create({
          sessionId: editingDraft.baseline.sessionId,
          title: draft.title,
          content: draft.content,
          color: draft.color,
        });
        toast("已另存为新便签", "success");
        setConflict(null);
        onDropEdit(originalId);
        return;
      } else {
        await update(originalId, {
          ...draft,
          baseUpdatedAt: editingDraft.baseline.updatedAt,
          ...(force ? { force: true } : {}),
        });
        if (!noteStillPresent(originalId, notesClearEpoch())) {
          // Checked after update() has refreshed the list across any racing clear: if the note
          // still exists on the server this is our own successful save, not a remote overwrite.
          setConflict(null);
          return;
        }
        toast("便签已保存", "success");
      }
      setConflict(null);
      onDropEdit(originalId);
    } catch (err) {
      const present = noteStillPresent(originalId, clearAtStart);
      if (!deleted && present && err instanceof ApiError && err.status === 409 && !force) {
        setConflict(draft);
      } else if (!deleted && !present) {
        // The old note is gone and its draft is already retained as an orphan.
        setConflict(null);
        return;
      } else {
        toast((err as Error).message, "error");
      }
      throw err;
    } finally {
      setSaving(false);
    }
  };

  if (editingDraft) {
    return (
      <article
        ref={cardRef}
        className={`rz-note-card editing color-${editingDraft.value.color}${highlighted ? " focus" : ""}${deleted ? " deleted" : ""}`}
      >
        <NoteForm
          formId={`edit:${editingDraft.baseline.sessionId}:${editingDraft.baseline.id}`}
          inline
          autoFocus
          initial={{
            title: editingDraft.baseline.title,
            content: editingDraft.baseline.content,
            color: editingDraft.baseline.color,
            updatedAt: editingDraft.baseline.updatedAt,
          }}
          value={editingDraft.value}
          onChange={(value) => onDraftChange(editingDraft.baseline.id, value)}
          latestUpdatedAt={deleted ? undefined : note.updatedAt}
          saving={saving}
          deleted={deleted}
          onSubmit={(next) => onSave(next)}
          onReloadLatest={() => onReloadEdit(note)}
          onCancel={() => onDropEdit(editingDraft.baseline.id)}
        />
        <ConfirmDialog
          open={conflict !== null && !deleted}
          title="便签刚被更新"
          confirmLabel="仍要覆盖"
          cancelLabel="重新加载"
          destructive
          confirmDisabled={saving}
          onClose={() => setConflict(null)}
          onCancel={() => {
            setConflict(null);
            onReloadEdit(note);
          }}
          onConfirm={() => {
            const draft = conflict;
            setConflict(null);
            if (draft) void onSave(draft, true).catch(() => undefined);
          }}
        >
          <p className="rz-note-dialog-text dim">
            此便签刚被更新（可能是 agent 写入）。「重新加载」会放弃当前草稿并查看最新内容；「仍要覆盖」会用当前草稿覆盖最新内容。
          </p>
        </ConfirmDialog>
      </article>
    );
  }

  return (
    <article ref={cardRef} className={`rz-note-card color-${note.color}${highlighted ? " focus" : ""}`}>
      <div className="rz-note-card-head">
        <div className="rz-note-card-meta">
          {note.title && <div className="rz-note-card-title">{note.title}</div>}
          <div className="rz-note-card-sub">
            <span>{relativeTime(note.updatedAt || note.createdAt)}</span>
          </div>
        </div>
        <div className="rz-note-card-actions">
          <Tooltip title="复制">
            <IconButton size="small" onClick={() => void onCopy()} aria-label="复制便签">
              <Copy size={13} />
            </IconButton>
          </Tooltip>
          <Tooltip title="编辑">
            <IconButton size="small" onClick={() => onBeginEdit(note)} aria-label="编辑便签">
              <Pencil size={13} />
            </IconButton>
          </Tooltip>
          <Tooltip title="移除便签">
            <IconButton size="small" onClick={onDelete} aria-label="移除便签">
              <Trash2 size={13} />
            </IconButton>
          </Tooltip>
        </div>
      </div>
      <div className="rz-note-card-body">
        <Markdown text={note.content} sans />
      </div>
    </article>
  );
}

export function NotesWindow() {
  const isMobile = useIsMobile();
  const route = useUi((s) => s.route);
  const sessions = useApp((s) => s.sessions);
  const items = useNotes((s) => s.items);
  const open = useNotes((s) => s.open);
  const minimized = useNotes((s) => s.minimized);
  const focusNoteId = useNotes((s) => s.focusNoteId);
  const setOpen = useNotes((s) => s.setOpen);
  const setMinimized = useNotes((s) => s.setMinimized);
  const clearFocus = useNotes((s) => s.clearFocus);
  const create = useNotes((s) => s.create);
  const requestExit = useNotes((s) => s.requestExit);
  const pendingExit = useNotes((s) => s.pendingExit);
  const confirmExit = useNotes((s) => s.confirmExit);
  const cancelExit = useNotes((s) => s.cancelExit);
  const newNoteDirty = useNotes((s) => s.dirtyForms.has(NEW_NOTE_FORM_ID));

  const [box, setBox] = useState<Box>(() => initialBox());
  const boxRef = useRef(box);
  boxRef.current = box;

  const [adding, setAdding] = useState(false);
  const [newNoteSessionId, setNewNoteSessionId] = useState<string | null>(null);
  const [newDraft, setNewDraft] = useState<NoteDraft>(EMPTY_DRAFT);
  const [editDrafts, setEditDrafts] = useState<Record<string, EditDraft>>({});
  const [saving, setSaving] = useState(false);

  // The conversation on screen: a subagent opened over another page belongs to its parent session.
  const subagent = useUi((s) => s.subagent);
  const sessionId = subagent?.sessionId ?? (route.view === "session" ? route.sessionId : null);
  const visible = useMemo(
    () => (sessionId ? notesForSession(items, sessions, sessionId) : []),
    [items, sessions, sessionId],
  );
  const visibleIds = new Set(visible.map((n) => n.id));
  const activeChain = sessionChain(sessions, sessionId);
  const orphanDrafts = Object.values(editDrafts).filter(
    (d) => activeChain.has(d.baseline.sessionId) && !visibleIds.has(d.baseline.id),
  );
  const cards = [
    ...visible.map((note) => ({ note, draft: editDrafts[note.id] ?? null, deleted: false })),
    ...orphanDrafts.map((draft) => ({ note: draft.baseline, draft, deleted: true })),
  ];

  useEffect(() => {
    if (!focusNoteId || !open) return;
    const timer = window.setTimeout(() => clearFocus(), 2600);
    return () => window.clearTimeout(timer);
  }, [focusNoteId, open, clearFocus]);

  // Closing/minimizing or switching sessions is only reached after the existing dirty guard confirms.
  // Drop all local editors here; remote list refreshes and deletions never clear them.
  useEffect(() => {
    setAdding(false);
    setNewNoteSessionId(null);
    setNewDraft(EMPTY_DRAFT);
    setEditDrafts({});
  }, [open, minimized, sessionId]);

  // Keep floating window inside viewport when the browser resizes.
  useEffect(() => {
    const onResize = () => setBox((cur) => clampBox(cur));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const discardDialog = (
    <ConfirmDialog
      open={pendingExit !== null}
      title="放弃未保存的修改？"
      confirmLabel="放弃修改"
      cancelLabel="继续编辑"
      destructive
      onCancel={cancelExit}
      onConfirm={confirmExit}
    >
      <p className="rz-note-dialog-text dim">未保存的便签内容将丢失。</p>
    </ConfirmDialog>
  );

  if (!open || !sessionId) return discardDialog;

  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isMobile || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input, textarea")) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = boxRef.current;
    const onMove = (ev: PointerEvent) => {
      setBox(clampBox({ ...orig, x: orig.x + ev.clientX - startX, y: orig.y + ev.clientY - startY }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      storage.set("notesWin.v1", boxRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isMobile || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = boxRef.current;
    const onMove = (ev: PointerEvent) => {
      setBox(clampBox({ ...orig, w: orig.w + ev.clientX - startX, h: orig.h + ev.clientY - startY }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      storage.set("notesWin.v1", boxRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const submitDraft = async (draft: NoteDraft) => {
    // Bound to the session where the composer was opened, never whichever session is current later.
    const targetSessionId = newNoteSessionId ?? sessionId;
    if (!targetSessionId) return;
    setSaving(true);
    try {
      await create({
        sessionId: targetSessionId,
        title: draft.title,
        content: draft.content,
        color: draft.color,
      });
      setAdding(false);
      setNewNoteSessionId(null);
      setNewDraft(EMPTY_DRAFT);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const beginEdit = (note: Note) => {
    setEditDrafts((cur) => cur[note.id] ? cur : {
      ...cur,
      [note.id]: { baseline: note, value: draftFromNote(note) },
    });
  };
  const changeDraft = (noteId: string, value: NoteDraft) => {
    setEditDrafts((cur) => cur[noteId] ? { ...cur, [noteId]: { ...cur[noteId], value } } : cur);
  };
  const dropEdit = (noteId: string) => {
    setEditDrafts((cur) => {
      if (!(noteId in cur)) return cur;
      const next = { ...cur };
      delete next[noteId];
      return next;
    });
  };
  const reloadEdit = (note: Note) => {
    setEditDrafts((cur) => cur[note.id] ? {
      ...cur,
      [note.id]: { baseline: note, value: draftFromNote(note) },
    } : cur);
  };

  const style = isMobile
    ? undefined
    : { left: box.x, top: box.y, width: box.w, height: minimized ? "auto" : box.h };

  return (
    <>
      <aside
        className={`rz-notes-win${isMobile ? " mobile" : ""}${minimized ? " minimized" : ""}`}
        style={style}
        aria-label="便签浮动窗口"
      >
        <div className="rz-notes-head" onPointerDown={startDrag}>
          {!isMobile && <GripHorizontal size={14} className="rz-notes-grip" />}
          <StickyNote size={15} className="rz-notes-head-icon" />
          <span className="rz-notes-head-title">便签</span>
          {visible.length > 0 && <span className="rz-notes-head-count">{visible.length}</span>}
          <div className="rz-spacer" />
          {!minimized && (
            <Tooltip title={adding ? "取消新建" : "新建便签"}>
              <IconButton
                size="small"
                onClick={() => {
                  if (!adding) {
                    setNewNoteSessionId(sessionId);
                    setNewDraft(EMPTY_DRAFT);
                    setAdding(true);
                  } else if (newNoteDirty) {
                    requestExit(() => { setAdding(false); setNewNoteSessionId(null); setNewDraft(EMPTY_DRAFT); });
                  } else {
                    setAdding(false);
                    setNewNoteSessionId(null);
                    setNewDraft(EMPTY_DRAFT);
                  }
                }}
                aria-label={adding ? "取消新建" : "新建便签"}
                className={adding ? "active" : ""}
              >
                <Plus size={15} />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={minimized ? "展开" : "收起"}>
            <IconButton size="small" onClick={() => setMinimized(!minimized)} aria-label={minimized ? "展开便签" : "收起便签"}>
              {minimized ? <Maximize2 size={14} /> : <Minus size={15} />}
            </IconButton>
          </Tooltip>
          <Tooltip title="关闭">
            <IconButton size="small" onClick={() => setOpen(false)} aria-label="关闭便签">
              <X size={15} />
            </IconButton>
          </Tooltip>
        </div>

        {!minimized && (
          <>
            {adding && (
              <NoteForm
                formId={NEW_NOTE_FORM_ID}
                autoFocus
                initial={{ title: "", content: "", color: "amber" }}
                value={newDraft}
                onChange={setNewDraft}
                saving={saving}
                onSubmit={submitDraft}
                onCancel={() => { setAdding(false); setNewNoteSessionId(null); setNewDraft(EMPTY_DRAFT); }}
              />
            )}

            <div className="rz-notes-body">
              {cards.map(({ note: n, draft, deleted }) => (
                <NoteCard
                  key={`note:${n.sessionId}:${n.id}`}
                  note={n}
                  highlighted={n.id === focusNoteId}
                  draft={draft}
                  deleted={deleted}
                  onBeginEdit={beginEdit}
                  onDraftChange={changeDraft}
                  onDropEdit={dropEdit}
                  onReloadEdit={reloadEdit}
                />
              ))}
              {cards.length === 0 && <div className="rz-notes-empty dim">本会话暂无便签</div>}
            </div>

            {!isMobile && <div className="rz-notes-resize" onPointerDown={startResize} aria-hidden="true" />}
          </>
        )}
      </aside>
      {discardDialog}
    </>
  );
}
