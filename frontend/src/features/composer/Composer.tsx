/**
 * The message input: slash commands, @file mentions, prompt history, attachments,
 * voice input, interrupting (Esc) and permission-mode cycling (Shift+Tab).
 */
import { IconButton, Tooltip } from "@mui/material";
import { ArrowUp, FileText, Image as ImageIcon, LoaderCircle, Mic, Paperclip, Square, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { api } from "@/api/client";
import type { SessionState } from "@/api/types";
import { composerBus } from "@/lib/composerBus";
import { fileSize } from "@/lib/format";
import { defaultRoute, harnessLabel, useHarnesses, useRouteModels } from "@/lib/harnesses";
import { storage } from "@/lib/storage";
import { useIsMobile } from "@/lib/useIsMobile";
import { uuid4 } from "@/lib/uuid";
import { useApp } from "@/store/app";
import { toast, useUi } from "@/store/ui";
import { handOff } from "@/lib/handoff";
import { useSessions } from "@/store/sessions";
import { ContextMeter } from "./ContextMeter";
import { isSelectableEffort, modelEffortLevels } from "./effortLevels";
import { invalidateCommands, useCommands } from "./useCommands";
import { cycleMode, HarnessPicker, ModelPicker, ModePicker, resolveModel } from "./SessionControls";
import { NodeBindChip } from "../nodes/NodeBindChip";
import { SuggestMenu, type Suggestion } from "./SuggestMenu";
import { useAttachments } from "./useAttachments";
import { usePromptHistory } from "./useHistory";
import { useVoiceInput } from "./useVoiceInput";

interface Props {
  sessionId: string | null;
  projectId: string | null;
  state: SessionState | null;
  defaultModel?: string | null;
  defaultMode?: string | null;
  onCreated?: (sessionId: string) => void;
  autoFocus?: boolean;
  placeholder?: string;
  /** The session's harness and model API as the session list knows them, until its state arrives. */
  harness?: string | null;
  api?: string | null;
  /** Render the exact same composer chrome in disabled read-only mode (e.g. built-in subagents). */
  readOnly?: boolean;
  readOnlyModeLabel?: string;
  readOnlyModeTier?: string;
  readOnlyModeTitle?: string;
  readOnlyModelTitle?: string;
  extraChips?: ReactNode;
  rightNote?: ReactNode;
}

const isCoarse = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

function slashToken(text: string, caret: number): string | null {
  if (!text.startsWith("/")) return null;
  const before = text.slice(0, caret);
  if (/\s/.test(before)) return null;
  return before.slice(1);
}

function mentionToken(text: string, caret: number): { query: string; start: number } | null {
  const before = text.slice(0, caret);
  const m = before.match(/(^|\s)@([^\s@]*)$/);
  if (!m) return null;
  return { query: m[2], start: caret - m[2].length - 1 };
}

/** Continue an existing session in another harness (the chip's menu). */
async function moveTo(sessionId: string, target: string): Promise<void> {
  try {
    await handOff(sessionId, target);
  } catch (err) {
    toast((err as Error).message, "error");
  }
}

export function Composer({
  sessionId, projectId, state, defaultModel, defaultMode, onCreated, autoFocus, placeholder,
  harness: knownHarness, api: knownApi, readOnly = false, readOnlyModeLabel, readOnlyModeTier,
  readOnlyModeTitle, readOnlyModelTitle, extraChips, rightNote,
}: Props) {
  const config = useApp((s) => s.config);
  const isMobile = useIsMobile();
  const draftKey = `draft:${sessionId ?? `new:${projectId ?? ""}`}`;
  const [text, setText] = useState(() => storage.get(draftKey, ""));
  const [caret, setCaret] = useState(0);
  const [sending, setSending] = useState(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);
  /** File search results and the `@` query they answer: results for an earlier query are never shown or picked. */
  const [mentionResults, setMentionResults] = useState<{ query: string; items: Suggestion[] }>({ query: "", items: [] });
  const [localModel, setLocalModel] = useState<string | null>(null);
  const [localMode, setLocalMode] = useState<string | null>(null);
  // Empty string is an explicit clear: unlike null, it must not fall back to the session/default effort.
  const [localEffort, setLocalEffort] = useState<string | null>(null);
  const [localRoute, setLocalRoute] = useState<string | null>(null);
  const [modelPending, setModelPending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const attachments = useAttachments(readOnly);
  const history = usePromptHistory(projectId);
  const { commands: sessionCommands, models: sessionModels, defaults, routes: sessionRoutes } = useCommands(sessionId, projectId);

  // Which harness runs the session: Claude Code, or another one (Codex, DeepSeek Harness), picked for a new session.
  const harnesses = useHarnesses();
  const [pickedHarness, setPickedHarness] = useState<string>(() => storage.get("composer:harness", "claude"));
  const harness = sessionId
    ? state?.harness ?? knownHarness ?? "claude"
    : harnesses.some((h) => h.id === pickedHarness && h.available) ? pickedHarness : "claude";
  const other = harness !== "claude";
  const info = harnesses.find((h) => h.id === harness);
  const harnessModes = other ? state?.modes ?? info?.modes ?? [] : null;
  const providerConfigIssue = sessionId ? state?.providerConfigIssue ?? null : null;
  // The model API (route) it runs on, and the models of each: a subscription first, then API keys.
  const newSessionRoutes = useRouteModels(!sessionId && other ? harness : null, info?.routes);
  const routes = !sessionId && other ? newSessionRoutes : sessionRoutes;
  const route = (sessionId ? state?.api ?? knownApi : localRoute) ?? defaultRoute(routes);
  const currentRoute = routes.find((r) => r.id === route);
  const nativeProvider = info?.nativeProvider ?? "anthropic";
  const nativeRoute = !currentRoute || currentRoute.provider === nativeProvider;
  const models = currentRoute?.models?.length ? currentRoute.models : !sessionId && other ? [] : sessionModels;
  const routeLocked = Boolean(sessionId) && state?.capabilities?.apiSwitch === false;
  const effortSupported = (state?.capabilities?.effortSwitch ?? info?.capabilities?.effortSwitch) !== "none";
  // Slash commands: the session's own list, or (a new session of another harness) the ones it offers.
  const commands = !sessionId && other ? info?.commands ?? [] : sessionCommands;

  const hosted = Boolean(state?.hosted && state.alive);
  const external = Boolean(state?.external && state.alive && !hosted);
  const busy = Boolean(state?.busy);
  const model = readOnly
    ? (defaultModel ?? null)
    : (hosted ? state?.model : localModel ?? state?.model ?? defaultModel)
      ?? (!nativeRoute ? null : other ? info?.defaultModel ?? models.find((m) => m.isDefault)?.value : defaults?.model) ?? null;
  const effort = readOnly || !effortSupported
    ? null
    : (hosted ? state?.effort : localEffort ?? state?.effort) ?? (other || !nativeRoute ? null : defaults?.effort) ?? null;
  const mode = readOnly
    ? (defaultMode ?? "default")
    : (hosted ? state?.permissionMode : localMode ?? state?.permissionMode ?? defaultMode)
      ?? (other ? info?.defaultMode ?? harnessModes?.[0]?.id : config?.defaultPermissionMode) ?? "default";

  const pickHarness = (next: string) => {
    setPickedHarness(next);
    storage.set("composer:harness", next);
    setLocalModel(null);
    setLocalMode(null);
    setLocalEffort(null);
    setLocalRoute(null);
  };

  // Restore the draft when switching sessions, and cancel any in-flight voice dictation from the previous session.
  useEffect(() => {
    voiceSpan.current = null;
    caretTouched.current = false;
    voiceCancelRef.current();
    const restored = storage.get(draftKey, "");
    textRef.current = restored;
    setText(restored);
    setCaret(restored.length);
    setLocalModel(null);
    setLocalMode(null);
    setLocalEffort(null);
    setLocalRoute(null);
    setModelPending(false);
    attachments.clear();
    history.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  useEffect(() => {
    if (readOnly) return;
    const t = window.setTimeout(() => (text ? storage.set(draftKey, text) : storage.remove(draftKey)), 300);
    return () => window.clearTimeout(t);
  }, [text, draftKey, readOnly]);

  useEffect(() => {
    if (!readOnly && autoFocus && !isCoarse()) ta.current?.focus();
  }, [autoFocus, draftKey, readOnly]);

  // Text sent from elsewhere on the page, e.g. the doll's quick phrases (see lib/composerBus).
  // It goes where the caret last was, or at the end; on its own line if the text before it is not empty.
  const textRef = useRef(text);
  textRef.current = text;
  // Leaving the session (or the page) within the save delay above: keep the last words of the draft too.
  useEffect(() => {
    if (readOnly) return;
    return () => {
      const last = textRef.current;
      if (last) storage.set(draftKey, last);
      else storage.remove(draftKey);
    };
  }, [draftKey, readOnly]);
  /** The stretch of `text` the voice input is writing while it is still recognising: its start, the separator
   * put before the words, and what it holds now. */
  const voiceSpan = useRef<{ start: number; sep: string; text: string } | null>(null);
  const voiceCancelRef = useRef<() => void>(() => {});
  const caretTouched = useRef(false);
  useEffect(() => {
    if (readOnly) return;
    return composerBus.register((phrase) => {
      const el = ta.current;
      const cur = textRef.current;
      const at = el && caretTouched.current ? Math.min(el.selectionStart, cur.length) : cur.length;
      const before = cur.slice(0, at);
      const head = before + (before && !/\s$/.test(before) ? "\n" : "") + phrase;
      setText(head + cur.slice(at));
      requestAnimationFrame(() => {
        if (!el) return;
        if (!isCoarse()) el.focus();
        el.setSelectionRange(head.length, head.length);
        caretTouched.current = true;
        setCaret(head.length);
      });
    });
  }, [readOnly]);

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    const max = Math.max(160, window.innerHeight * 0.4);
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
    // Follow the words as they are recognised, when they are written at the end.
    const span = voiceSpan.current;
    if (span && span.start + span.text.length >= text.length) el.scrollTop = el.scrollHeight;
  }, [text]);

  // ---- suggestions -----------------------------------------------------------
  const slash = slashToken(text, caret);
  const mention = slash === null ? mentionToken(text, caret) : null;

  const slashItems = useMemo<Suggestion[]>(() => {
    if (slash === null) return [];
    const q = slash.toLowerCase();
    const list = commands
      .filter((c) => !c.name.startsWith("__"))
      .map((c) => ({ c, score: c.name.toLowerCase().startsWith(q) ? 0 : c.name.toLowerCase().includes(q) ? 1 : c.description.toLowerCase().includes(q) ? 2 : 9 }))
      .filter((x) => x.score < 9)
      .sort((a, b) => a.score - b.score || a.c.name.localeCompare(b.c.name));
    return list.slice(0, 60).map(({ c }) => ({
      key: c.name, label: `/${c.name}`, hint: c.argumentHint || undefined, description: c.description, kind: "command" as const,
    }));
  }, [slash, commands]);

  useEffect(() => {
    if (!mention || !projectId) {
      setMentionResults({ query: "", items: [] });
      return;
    }
    const query = mention.query;
    const ctrl = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await api<{ results: { path: string; dir: boolean }[] }>("files/search", {
          query: { project: projectId, q: mention.query }, signal: ctrl.signal,
        });
        setMentionResults({ query, items: res.results.map((r) => ({ key: r.path, label: r.path, kind: r.dir ? "dir" : "file" })) });
      } catch {
        /* ignore */
      }
    }, 120);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mention?.query, projectId]);

  const menu = menuDismissed ? null : slash !== null ? "slash" : mention ? "mention" : null;
  const mentionItems = mention && mentionResults.query === mention.query ? mentionResults.items : [];
  const menuItems = menu === "slash" ? slashItems : menu === "mention" ? mentionItems : [];
  /** What the keys act on must be what is on screen: the command menu shows even when empty, file results only when there are some. */
  const menuVisible = !readOnly && (menu === "slash" || (menu === "mention" && mentionItems.length > 0));
  useEffect(() => setMenuIndex(0), [menu, slash, mention?.query]);
  useEffect(() => setMenuDismissed(false), [text.startsWith("/"), mention?.start]);

  const replaceRange = (start: number, end: number, insert: string) => {
    const next = text.slice(0, start) + insert + text.slice(end);
    setText(next);
    const pos = start + insert.length;
    requestAnimationFrame(() => {
      ta.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
    return next;
  };

  const pick = (s: Suggestion, submitIfComplete: boolean) => {
    if (menu === "slash") {
      const cmd = commands.find((c) => c.name === s.key);
      const insert = `/${s.key} `;
      const rest = text.slice(caret).replace(/^\S*/, "");
      const next = insert + rest.trimStart();
      if (submitIfComplete && !cmd?.argumentHint && !rest.trim()) {
        void submit(`/${s.key}`);
        return;
      }
      setText(next);
      requestAnimationFrame(() => {
        ta.current?.setSelectionRange(insert.length, insert.length);
        setCaret(insert.length);
      });
    } else if (menu === "mention" && mention) {
      replaceRange(mention.start, caret, `@${s.label}${s.kind === "dir" ? "" : " "}`);
    }
  };

  // ---- actions ---------------------------------------------------------------
  const interrupt = useCallback(async () => {
    if (!sessionId) return;
    try {
      await api(`sessions/${sessionId}/interrupt`, { body: {} });
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }, [sessionId]);

  const changeMode = async (next: string) => {
    if (hosted && sessionId) {
      try {
        await api(`sessions/${sessionId}/mode`, { body: { mode: next } });
      } catch (err) {
        toast((err as Error).message, "error");
      }
    } else {
      setLocalMode(next);
    }
  };

  const changeModel = async (next: string, nextRoute?: string) => {
    const targetModels = nextRoute ? routes.find((item) => item.id === nextRoute)?.models ?? [] : models;
    const targetModel = resolveModel(targetModels, next);
    const nextLocalEffort = localEffort === "" ? ""
      : effort && !modelEffortLevels(targetModel).includes(effort) ? "" : localEffort;
    if (nextRoute && nextRoute !== route) {
      if (!sessionId) {
        setLocalRoute(nextRoute);
        setLocalModel(next);
        setLocalEffort(nextLocalEffort);
        return;
      }
      setModelPending(true);
      try {
        // The session moves to that API; a running process restarts on it and keeps the conversation.
        const res = await api<{ state: SessionState }>(`sessions/${sessionId}/api`, { body: { api: nextRoute, model: next } });
        useSessions.getState().setState(sessionId, res.state);
        invalidateCommands(sessionId);
        setLocalModel(null);
        setLocalEffort(nextLocalEffort);
      } catch (err) {
        toast((err as Error).message, "error");
      } finally {
        setModelPending(false);
      }
      return;
    }
    if (providerConfigIssue && sessionId) {
      setModelPending(true);
      try {
        // Changing the model is also an explicit choice to use the Provider's current configuration.
        const res = await api<{ state: SessionState }>(`sessions/${sessionId}/api`, { body: { api: route, model: next } });
        useSessions.getState().setState(sessionId, res.state);
        invalidateCommands(sessionId);
        setLocalModel(null);
        setLocalEffort(nextLocalEffort);
      } catch (err) {
        toast((err as Error).message, "error");
      } finally {
        setModelPending(false);
      }
      return;
    }
    if (hosted && sessionId) {
      setModelPending(true);
      try {
        const res = await api<{ state: SessionState }>(`sessions/${sessionId}/model`, { body: { model: next } });
        useSessions.getState().setState(sessionId, res.state);
      } catch (err) {
        toast((err as Error).message, "error");
      } finally {
        setModelPending(false);
      }
    } else {
      setLocalModel(next);
      setLocalEffort(nextLocalEffort);
    }
  };

  /** Resolves whether the level was accepted, so the slider can snap back after a failed request. */
  const changeEffort = async (next: string): Promise<boolean> => {
    if (!effortSupported || !isSelectableEffort(next)) return false;
    if (providerConfigIssue) {
      toast(providerConfigIssue, "error");
      return false;
    }
    if (hosted && sessionId) {
      try {
        const res = await api<{ state: SessionState }>(`sessions/${sessionId}/effort`, { body: { effort: next } });
        useSessions.getState().setState(sessionId, res.state);
        return true;
      } catch (err) {
        toast((err as Error).message, "error");
        return false;
      }
    }
    setLocalEffort(next);
    return true;
  };

  const submit = async (override?: string) => {
    dropVoice();
    const value = override ?? text;
    if (attachments.uploading) {
      toast("附件仍在上传", "warning");
      return;
    }
    if (!value.trim() && attachments.ids.length === 0) return;
    if (sending) return;
    if (providerConfigIssue) {
      toast(providerConfigIssue, "error");
      return;
    }
    setSending(true);
    const sentIds = attachments.ids;
    const body: Record<string, unknown> = { text: value, attachments: sentIds, uuid: uuid4() };
    let createdId: string | null = null;
    if (!hosted) {
      if (localModel) body.model = localModel;
      if (localMode) body.permissionMode = localMode;
      if (effortSupported && isSelectableEffort(localEffort)) body.effort = localEffort;
    }
    try {
      if (sessionId) {
        await api(`sessions/${sessionId}/messages`, { body });
      } else {
        if (!projectId) throw new Error("请先选择项目");
        const res = await api<{ sessionId: string }>("sessions", {
          body: {
            ...body, project: projectId, model: localModel ?? defaultModel ?? undefined,
            permissionMode: localMode ?? defaultMode ?? undefined,
            effort: effortSupported && isSelectableEffort(localEffort) ? localEffort : undefined,
            ...(other ? { harness } : {}),
            ...(localRoute ? { api: localRoute } : {}),
          },
        });
        createdId = res.sessionId;
      }
      // What was typed while it was being sent stays in the box (sending can take seconds when a session starts).
      const cur = textRef.current;
      const rest = override !== undefined ? "" : cur.startsWith(value) ? cur.slice(value.length).replace(/^\s+/, "") : cur;
      textRef.current = rest;
      setText(rest);
      if (rest) storage.set(draftKey, rest);
      else storage.remove(draftKey);
      attachments.removeUploaded(sentIds);
      history.reset();
      if (createdId) onCreated?.(createdId);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = async (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (menuVisible && menuItems.length) {
      if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
        e.preventDefault();
        setMenuIndex((i) => (i + 1) % menuItems.length);
        return;
      }
      if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
        e.preventDefault();
        setMenuIndex((i) => (i - 1 + menuItems.length) % menuItems.length);
        return;
      }
      if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        pick(menuItems[menuIndex], e.key === "Enter");
        return;
      }
    }
    if (e.key === "Escape") {
      if (menuVisible) {
        e.preventDefault();
        setMenuDismissed(true);
        return;
      }
      if (busy && hosted) {
        e.preventDefault();
        void interrupt();
      }
      return;
    }
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      void changeMode(cycleMode(mode, Boolean(config?.allowBypass), harnessModes));
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.altKey && !isCoarse()) {
      e.preventDefault();
      void submit();
      return;
    }
    const el = e.currentTarget;
    if (e.key === "ArrowUp" && el.selectionStart === 0 && el.selectionEnd === 0) {
      const prev = await history.step(1, text);
      if (prev !== null) {
        e.preventDefault();
        setText(prev);
      }
      return;
    }
    if (e.key === "ArrowDown" && el.selectionStart === text.length) {
      const next = await history.step(-1, text);
      if (next !== null) {
        e.preventDefault();
        setText(next);
      }
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files ?? []);
    if (files.length) {
      e.preventDefault();
      void attachments.add(files);
    }
  };

  const voice = useVoiceInput(config ? Boolean(config.transcription) : null, Boolean(config?.transcriptionLive), (spoken, isInterim) => {
    // The words go into the text itself, at the caret (or the end of an untouched draft); later versions replace that same stretch.
    const cur = textRef.current;
    let span = voiceSpan.current;
    if (span && cur.slice(span.start, span.start + span.text.length) !== span.text) {
      dropVoice();   // the text was changed under it: keep what is there
      return;
    }
    const el = ta.current;
    const caretWasAtSpanEnd = !el || !span || el.selectionStart === span.start + span.text.length;
    let tailOffset = 0;
    if (!span) {
      if (!spoken) return;
      const hasFocusOrTouch = Boolean(el && (caretTouched.current || document.activeElement === el));
      const start = hasFocusOrTouch && el ? Math.min(el.selectionStart, cur.length) : cur.length;
      const end = hasFocusOrTouch && el ? Math.min(Math.max(start, el.selectionEnd), cur.length) : start;
      tailOffset = end - start;
      // A space after Latin text; none after Chinese text, punctuation or whitespace.
      span = { start, sep: /[A-Za-z0-9.,;:!?)\]"']$/.test(cur.slice(0, start)) ? " " : "", text: "" };
    }
    const insert = spoken ? span.sep + spoken : "";
    const next = cur.slice(0, span.start) + insert + cur.slice(span.start + (span.text.length || tailOffset));
    span.text = insert;
    voiceSpan.current = isInterim ? span : null;
    textRef.current = next;
    setText(next);
    const pos = span.start + insert.length;
    if (caretWasAtSpanEnd) {
      requestAnimationFrame(() => {
        if (document.activeElement === ta.current || caretTouched.current) {
          ta.current?.setSelectionRange(pos, pos);
        }
        setCaret(pos);
      });
    }
  });
  voiceCancelRef.current = voice.cancel;
  const voiceLabel = { idle: "语音输入", starting: "取消准备录音", recording: "停止录音", transcribing: "正在转写" }[voice.phase];
  /** The user took over (edited or sent while voice input was active): end the recording, keep the text as it is. */
  const dropVoice = () => {
    const hadSpan = voiceSpan.current !== null;
    voiceSpan.current = null;
    if (hadSpan || voice.phase !== "idle") {
      voice.cancel();
    }
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  /** Phones and tablets: the plain file input opens the camera / file browser, so offer the photo library directly. */
  const photoButton = isMobile || isCoarse();
  const seniorMode = useUi((s) => s.seniorMode);
  const floatingActions = seniorMode && !readOnly;
  const canSend = (text.trim().length > 0 || attachments.ids.length > 0) && !sending && !providerConfigIssue;
  const showStop = busy && hosted && !canSend;
  // Sending to an idle terminal session ends that process and carries the session on here: the one case worth a word.
  const defaultPlaceholder = external && !busy
    ? "发送后从终端转到这里继续"
    : !sessionId
      ? "描述你想做的事"
      : `给 ${other ? harnessLabel(harness) : "Claude"} 发消息`;

  const chips = (
    <>
      {(harnesses.length > 1 || readOnly) && (sessionId
        ? <HarnessPicker value={harness} harnesses={harnesses} moving disabled={readOnly} onChange={(target) => moveTo(sessionId, target)} />
        : <HarnessPicker value={harness} harnesses={harnesses} disabled={readOnly} onChange={pickHarness} />)}
      <ModePicker
        value={mode}
        allowBypass={Boolean(config?.allowBypass)}
        disabled={readOnly}
        onChange={changeMode}
        options={harnessModes}
        labelOverride={readOnlyModeLabel}
        tierOverride={readOnlyModeTier}
        titleOverride={readOnlyModeTitle}
      />
      <ModelPicker
        value={model}
        effort={effort}
        models={models}
        disabled={readOnly}
        modelPending={modelPending}
        onChange={changeModel}
        onEffort={changeEffort}
        routes={routes}
        route={route}
        routeLocked={routeLocked}
        effortSupported={effortSupported}
        titleOverride={readOnlyModelTitle}
      />
      {extraChips}
      {sessionId && <NodeBindChip sessionId={sessionId} />}
    </>
  );

  const actionButtons = (
    <>
      {!readOnly && voice.available && (
        <Tooltip title={voice.transcribing ? "" : voiceLabel} placement={floatingActions ? "top" : "left"}>
          <span>
            <IconButton
              size={floatingActions ? "medium" : "small"}
              className={`${floatingActions ? "rz-float-action rz-float-mic" : ""}${voice.recording ? " rz-mic-on" : ""}`.trim()}
              onClick={() => void voice.toggle()}
              disabled={voice.transcribing}
              aria-busy={voice.busy}
              aria-label={voiceLabel}
            >
              {voice.busy ? <LoaderCircle size={floatingActions ? 22 : 17} className="spin rz-mic-busy" /> : <Mic size={floatingActions ? 22 : 17} />}
              {voice.recording && <span className="rz-mic-time">{voice.elapsed}s</span>}
            </IconButton>
          </span>
        </Tooltip>
      )}
      {!readOnly && showStop ? (
        <Tooltip title="中断（Esc）" placement={floatingActions ? "top" : "bottom"}>
          <IconButton
            className={`rz-send stop${floatingActions ? " rz-float-action" : ""}`}
            aria-label="中断"
            onClick={() => void interrupt()}
          >
            <Square size={floatingActions ? 18 : 14} fill="currentColor" />
          </IconButton>
        </Tooltip>
      ) : (
        <Tooltip
          title={readOnly ? "只读模式，无法发送消息" : providerConfigIssue ? "当前会话不能继续发送" : busy ? "加入队列" : "发送"}
          placement={floatingActions ? "top" : "bottom"}
        >
          <span>
            <IconButton
              className={`rz-send${floatingActions ? " rz-float-action" : ""}`}
              disabled={readOnly || !canSend}
              aria-label={readOnly ? "发送" : busy ? "加入队列" : "发送"}
              onClick={() => void submit()}
            >
              {sending ? <LoaderCircle size={floatingActions ? 22 : 17} className="spin" /> : <ArrowUp size={floatingActions ? 24 : 18} />}
            </IconButton>
          </span>
        </Tooltip>
      )}
    </>
  );

  return (
    <div className={`rz-composer-wrap${floatingActions ? " float-actions" : ""}`}>
      {/* Phones: session controls sit above the box so the input row never wraps. */}
      {isMobile && <div className={`rz-composer-chips${readOnly ? " rz-composer-readonly-chips" : ""}`}>{chips}</div>}
      {providerConfigIssue && <div className="rz-composer-provider-issue" role="alert">{providerConfigIssue}</div>}
      {menuVisible && (
        <SuggestMenu
          items={menuItems}
          active={menuIndex}
          onPick={(s) => pick(s, true)}
          onHover={setMenuIndex}
          title={menu === "slash" ? "命令" : "文件"}
          empty={menu === "slash" ? "没有匹配的命令" : "没有匹配的文件"}
        />
      )}
      <div className={`rz-composer${readOnly ? " readonly" : ""}${voice.recording ? " recording" : ""}${floatingActions ? " float-actions" : ""}`}>
        {floatingActions && <div className="rz-composer-float">{actionButtons}</div>}
        {!readOnly && attachments.items.length > 0 && (
          <div className="rz-attachments">
            {attachments.items.map((a) => (
              <div key={a.localId} className={`rz-attachment ${a.status}`}>
                {a.previewUrl ? <img src={a.previewUrl} alt="" /> : <FileText size={18} />}
                <div className="rz-attachment-info">
                  <span className="clamp-1">{a.name}</span>
                  <span className="dim">{a.status === "uploading" ? "上传中…" : a.status === "error" ? "失败" : fileSize(a.size)}</span>
                </div>
                <button type="button" aria-label="移除" onClick={() => attachments.remove(a.localId)}><X size={13} /></button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={ta}
          rows={1}
          disabled={readOnly}
          value={readOnly ? "" : text}
          placeholder={readOnly ? (placeholder ?? "当前为只读视图") : ((other ? undefined : placeholder) ?? defaultPlaceholder)}
          onChange={readOnly ? undefined : (e) => {
            dropVoice();
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            caretTouched.current = true;
          }}
          onSelect={readOnly ? undefined : (e) => {
            setCaret(e.currentTarget.selectionStart);
            caretTouched.current = true;
          }}
          onKeyDown={readOnly ? undefined : onKeyDown}
          onPaste={readOnly ? undefined : onPaste}
          enterKeyHint={isCoarse() ? "enter" : "send"}
          spellCheck={false}
        />
        <div className="rz-composer-bar">
          <Tooltip title={readOnly ? "只读模式" : "添加图片或文件"}>
            <span>
              <IconButton size="small" disabled={readOnly} aria-label="添加文件" onClick={() => fileInput.current?.click()}><Paperclip size={17} /></IconButton>
            </span>
          </Tooltip>
          {!readOnly && photoButton && (
            <>
              <IconButton size="small" aria-label="从相册选择照片" onClick={() => photoInput.current?.click()}><ImageIcon size={17} /></IconButton>
              {/* accept="image/*" without `capture`: Android and iOS open the photo library instead of the file browser. */}
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  void attachments.add(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            </>
          )}
          {!readOnly && (
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                void attachments.add(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          )}
          {!isMobile && chips}
          <div className="rz-spacer" />
          {rightNote}
          {!readOnly && sessionId && (state || knownHarness) && (
            <ContextMeter sessionId={sessionId} model={state?.model} hosted={hosted} live={other ? state?.context ?? null : undefined} />
          )}
          {!floatingActions && actionButtons}
        </div>
      </div>
    </div>
  );
}
