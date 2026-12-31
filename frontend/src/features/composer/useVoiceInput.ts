/**
 * Voice input, in order of preference:
 * - live: the microphone's audio is streamed to the server (`/ws/transcribe`) and the text appears while
 *   you speak. The recording is kept as well: if the stream fails at any point, it is uploaded instead.
 * - server: record, then upload for transcription (with the project names as keywords).
 * - browser: the browser's own Web Speech API, when the server has no transcription configured.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import { openMicrophone } from "@/lib/microphone";
import { startCapture } from "./startCapture";
import { useApp } from "@/store/app";
import { toast } from "@/store/ui";

type Mode = "live" | "server" | "browser" | "none";
type Phase = "idle" | "starting" | "recording" | "transcribing";

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onaudiostart: (() => void) | null;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

function speechCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function audioContextCtor(): typeof AudioContext | null {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Names the transcription should recognise: the workspace's projects. */
const keywords = () => useApp.getState().projects.slice(0, 60).map((p) => p.name);

/** How long to wait for the final text after stopping before uploading the recording instead. */
const LIVE_FINISH_MS = 25_000;
/** Keep up to 20 seconds of 24 kHz mono PCM16 while the socket opens. */
const PCM_BYTES_PER_MS = 24 * 2;
const LIVE_QUEUE_BYTES = 20_000 * PCM_BYTES_PER_MS;
/** The audio pipeline normally delivers within a few ms. When the first chunk comes later than this after the
 * microphone opened, the stream missed the first words, so the final text is taken from the whole recording. */
const LIVE_LATE_MS = 400;
/** Expected PCM delivery is one 40 ms frame every 40 ms. A gap or cumulative shortfall larger than these means the
 * AudioWorklet dropped audio mid-recording (e.g. virtual-sink underrun), so stop falls back to the complete recording. */
const LIVE_MAX_CHUNK_GAP_MS = 650;
const LIVE_MAX_DRIFT_MS = 900;
/** Peak PCM16 amplitude (of 32768) below which a multi-second empty recording indicates a muted or dead microphone. */
const SILENT_MIC_PEAK = 25;
const SILENT_MIC_MIN_MS = 2500;
/** Peak PCM16 amplitude counting as audible speech energy for detecting silent/garbled live streams. */
const VOICED_FRAME_PEAK = 350;
/** Flipped to true if MediaRecorder captures speech while WebAudio's silent virtual sink delivers pure zeros. */
let nullSinkBroken = false;

interface LiveSession {
  ws: WebSocket | null;
  ctx: AudioContext | null;
  workletNode: AudioWorkletNode | null;
  /** Retained references to Web Audio nodes so Blink/V8 never collects active capture wrappers mid-recording. */
  nodes: AudioNode[];
  /** streaming: text is arriving; done: the final text was delivered; failed: upload the recording instead. */
  state: "streaming" | "done" | "failed";
  /** The latest text from the stream, kept if the upload fails too. */
  text: string;
  /** The stream started late or dropped PCM frames mid-recording: show its text live, but transcribe the recording at the end. */
  late: boolean;
  firstChunkAt: number;
  lastChunkAt: number;
  stoppedAt: number;
  pcmBytes: number;
  voicedMs: number;
  maxPeak: number;
  /** The complete recording, once the recorder has stopped. */
  blob: Blob | null;
  stopped: boolean;
  flushing: boolean;
  timer: number | null;
  blobTimer: number | null;
  watchdog: number | null;
  switchedSink: boolean;
}

/**
 * `onText(text, interim)`: interim text replaces the previous interim text of the same recording; the final
 * text (possibly empty) replaces it for good. `cancel()` ends a recording and drops whatever it would still deliver.
 */
/** The browser speech recogniser's error codes, as shown. */
const SPEECH_ERRORS: Record<string, string> = {
  "not-allowed": "没有麦克风权限",
  "service-not-allowed": "浏览器不允许使用语音识别",
  "audio-capture": "找不到麦克风",
  network: "语音识别需要联网",
  "language-not-supported": "不支持这种语言的语音识别",
};

export function useVoiceInput(
  serverAvailable: boolean | null,
  liveAvailable: boolean,
  onText: (text: string, interim: boolean) => void,
) {
  const canRecord = serverAvailable === true && typeof MediaRecorder !== "undefined";
  const canStream = canRecord && liveAvailable && typeof AudioWorkletNode !== "undefined" && audioContextCtor() !== null;
  // Do not silently fall back to browser SpeechRecognition while `/api/config` is still loading (`serverAvailable === null`).
  const mode: Mode = canStream ? "live" : canRecord ? "server" : serverAvailable === false && speechCtor() ? "browser" : "none";
  const [phase, setPhase] = useState<Phase>("idle");
  const currentPhase = useRef<Phase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const live = useRef<LiveSession | null>(null);
  const timer = useRef<number | null>(null);
  /** Bumped by cancel(): results of recordings started before it are dropped. */
  const generation = useRef(0);
  const startupTimeout = useRef<number | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const clearTimers = () => {
    if (startupTimeout.current !== null) window.clearTimeout(startupTimeout.current);
    startupTimeout.current = null;
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
  };
  const transition = (next: Phase) => {
    // The ref closes the double-tap window before React paints the new button.
    if (currentPhase.current === next) return;
    clearTimers();
    currentPhase.current = next;
    setPhase(next);
    if (next !== "recording") return;
    setElapsed(0);
    const started = performance.now();
    timer.current = window.setInterval(() => setElapsed(Math.floor((performance.now() - started) / 1000)), 250);
  };

  const closeLive = (s: LiveSession) => {
    if (s.timer) window.clearTimeout(s.timer);
    s.timer = null;
    if (s.blobTimer) window.clearTimeout(s.blobTimer);
    s.blobTimer = null;
    if (s.watchdog) window.clearInterval(s.watchdog);
    s.watchdog = null;
    s.workletNode = null;
    for (const n of s.nodes.splice(0)) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (s.ctx) s.ctx.onstatechange = null;
    void s.ctx?.close().catch(() => undefined);
    s.ctx = null;
    if (s.ws && s.ws.readyState <= WebSocket.OPEN) s.ws.close();
  };

  const discardLive = () => {
    const s = live.current;
    live.current = null;
    if (s) {
      s.state = "done";
      closeLive(s);
    }
  };

  const release = useCallback(() => {
    generation.current++;
    clearTimers();
    discardLive();
    const rec = recorder.current;
    recorder.current = null;
    if (rec && rec.state !== "inactive") rec.stop();
    rec?.stream.getTracks().forEach((t) => t.stop());
    const r = recognition.current;
    recognition.current = null;
    r?.stop();
  }, []);

  useEffect(() => release, [release]);

  const cancel = useCallback(() => {
    release();
    transition("idle");
  }, [release]);

  const failed = (mine: number) => {
    if (generation.current !== mine) return;
    cancel();
    toast("无法使用麦克风", "error");
  };

  const warnIfSilentMic = (s: LiveSession | null, finalText: string) => {
    if (!s || finalText.trim() || !s.firstChunkAt || !s.pcmBytes) return;
    const durationMs = (s.stoppedAt || performance.now()) - s.firstChunkAt;
    if (durationMs >= SILENT_MIC_MIN_MS && s.maxPeak < SILENT_MIC_PEAK) {
      toast("麦克风没有录到声音，请检查系统麦克风或静音开关", "warning");
    }
  };

  const blobHasSpeech = async (blob: Blob): Promise<boolean> => {
    const Ctx = audioContextCtor();
    if (!Ctx) return true;
    let probeCtx: AudioContext | null = null;
    try {
      try {
        probeCtx = new Ctx({ latencyHint: "playback", sinkId: { type: "none" } } as unknown as AudioContextOptions);
      } catch {
        probeCtx = new Ctx();
      }
      const decoded = await probeCtx.decodeAudioData(await blob.arrayBuffer());
      const threshold = SILENT_MIC_PEAK / 32768;
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        const data = decoded.getChannelData(ch);
        for (let i = 0; i < data.length; i++) {
          const v = data[i] < 0 ? -data[i] : data[i];
          if (v >= threshold) return true;
        }
      }
      return false;
    } catch {
      return true;
    } finally {
      void probeCtx?.close().catch(() => undefined);
    }
  };

  /** Upload a finished recording; `fallbackText` (from a stream that failed) is kept if that fails too. */
  const upload = async (blob: Blob, fallbackText = "", sessionHint: LiveSession | null = null) => {
    const mine = generation.current;
    const deliver = (text: string) => {
      if (generation.current === mine) {
        onTextRef.current(text, false);
        warnIfSilentMic(sessionHint, text);
      }
    };
    if (blob.size < 2000) {
      deliver(fallbackText);
      transition("idle");
      return;
    }
    // When WebAudio saw pure silence, check the MediaRecorder blob locally first: if MediaRecorder also
    // captured pure silence, warn immediately without risking batch-STT hallucinations on empty audio; if
    // MediaRecorder captured speech (a WebAudio silent-sink glitch), rescue via upload and stop using NullAudioSink.
    if (!fallbackText.trim() && sessionHint && sessionHint.maxPeak < SILENT_MIC_PEAK) {
      if (!(await blobHasSpeech(blob))) {
        deliver("");
        transition("idle");
        return;
      }
      if (!sessionHint.switchedSink) nullSinkBroken = true;
    }
    transition("transcribing");
    const form = new FormData();
    form.append("audio", blob, blob.type.includes("mp4") ? "speech.mp4" : "speech.webm");
    for (const name of keywords()) form.append("keywords", name);
    try {
      const res = await api<{ text: string }>("transcribe", { body: form });
      deliver(res.text || fallbackText);
    } catch (err) {
      deliver(fallbackText);
      if (generation.current === mine) toast((err as Error).message, "error");
    } finally {
      if (generation.current === mine) transition("idle");
    }
  };

  const record = (stream: MediaStream, onDone: (blob: Blob) => void, waitForPcm = false) => {
    const mine = generation.current;
    const capture = startCapture(stream, {
      waitForPcm,
      onReady: () => {
        if (mine === generation.current && currentPhase.current === "starting") transition("recording");
      },
      onError: () => failed(mine),
      onStop: (blob) => {
        if (generation.current !== mine) return;
        if (recorder.current === capture.recorder) {
          // The device stopped on its own. Keep whatever was recorded.
          recorder.current = null;
          if (currentPhase.current === "starting") return failed(mine);
          transition("transcribing");
          if (live.current) stopLive(live.current);
        }
        onDone(blob);
      },
    });
    recorder.current = capture.recorder;
    return capture.releasePcmWait;
  };

  /** Drop a late permission grant after cancellation or unmount. */
  const microphone = async (): Promise<MediaStream | null> => {
    const mine = generation.current;
    const stream = await openMicrophone();
    if (generation.current !== mine) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    return stream;
  };

  const startServer = async () => {
    const stream = await microphone();
    if (!stream) return;
    record(stream, (blob) => void upload(blob));
  };

  /** The stream is over one way or the other: once the recording is complete too, finish. */
  const settleLive = (s: LiveSession) => {
    if (live.current !== s || !s.stopped || s.state === "streaming") return;
    if (s.state === "failed" && !s.blob) {
      if (s.ws && s.ws.readyState <= WebSocket.OPEN) s.ws.close();
      if (s.blobTimer === null) {
        // Guard against a wedged MediaRecorder never firing `onstop`.
        s.blobTimer = window.setTimeout(() => {
          if (live.current !== s) return;
          live.current = null;
          closeLive(s);
          if (s.text.trim()) onTextRef.current(s.text, false);
          warnIfSilentMic(s, s.text);
          transition("idle");
        }, 5000);
      }
      return;
    }
    live.current = null;
    closeLive(s);
    if (s.state === "failed" && s.blob) void upload(s.blob, s.text, s);
    else transition("idle");
  };

  const startLive = async () => {
    const Ctx = audioContextCtor();
    if (!Ctx) return startServer();
    // Created before the first await, while the tap still counts as a user gesture (Safari).
    // Request a silent sink with `playback` buffering so capture starts immediately without waking an OS
    // playback endpoint (or switching Bluetooth headsets into call mode); if a prior recording proved
    // `NullAudioSink` zero-filled WebAudio on this host, use the real OS audio clock directly.
    let ctx: AudioContext;
    try {
      ctx = nullSinkBroken
        ? new Ctx({ latencyHint: "playback" })
        : new Ctx({ latencyHint: "playback", sinkId: { type: "none" } } as unknown as AudioContextOptions);
    } catch {
      try {
        ctx = new Ctx();
      } catch {
        return startServer();
      }
    }
    // Loaded while the microphone is being opened, so that capturing starts with the first word.
    const worklet = ctx.resume().then(() => ctx.audioWorklet.addModule("/pcm-worklet.js"));
    worklet.catch(() => undefined);
    const s: LiveSession = {
      ws: null, ctx, workletNode: null, nodes: [], state: "streaming", text: "", late: true,
      firstChunkAt: 0, lastChunkAt: 0, stoppedAt: 0, pcmBytes: 0, voicedMs: 0, maxPeak: 0,
      blob: null, stopped: false, flushing: false, timer: null, blobTimer: null,
      watchdog: null, switchedSink: nullSinkBroken,
    };
    ctx.onstatechange = () => {
      if (live.current === s && !s.stopped && s.state === "streaming" && ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
    };
    live.current = s;
    const stream = await microphone();
    if (!stream) return;
    const opened = performance.now();
    const releasePcmWait = record(stream, (blob) => {
      s.blob = blob;
      settleLive(s);
    }, true);
    const fail = () => {
      if (s.state !== "streaming") return;
      s.state = "failed";
      closeLive(s);
      releasePcmWait();
      settleLive(s);
    };
    // A stalled worklet must not block a working MediaRecorder indefinitely.
    s.timer = window.setTimeout(fail, 5000);
    try {
      await worklet;
      if (live.current !== s || s.stopped || s.state !== "streaming") return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/transcribe`);
      ws.binaryType = "arraybuffer";
      s.ws = ws;
      const queue: ArrayBuffer[] = [];
      let queuedBytes = 0;
      const node = new AudioWorkletNode(ctx, "pcm-capture");
      s.workletNode = node;
      node.onprocessorerror = fail;
      let first = true;
      let connectedAt = 0;
      node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
        if ((s.stopped && !s.flushing) || s.state !== "streaming") return;
        if (!e.data.byteLength) return;
        const now = performance.now();
        const samples = new Int16Array(e.data);
        let framePeak = 0;
        for (let i = 0; i < samples.length; i++) {
          const v = samples[i] < 0 ? -samples[i] : samples[i];
          if (v > framePeak) framePeak = v;
        }
        if (framePeak > s.maxPeak) s.maxPeak = framePeak;
        const chunkMs = e.data.byteLength / PCM_BYTES_PER_MS;
        if (framePeak >= VOICED_FRAME_PEAK) s.voicedMs += chunkMs;
        s.pcmBytes += e.data.byteLength;
        if (!first && s.lastChunkAt > 0 && now - s.lastChunkAt > LIVE_MAX_CHUNK_GAP_MS) {
          s.late = true;
        }
        s.lastChunkAt = now;
        if (ws.readyState === WebSocket.OPEN) ws.send(e.data);
        else {
          queuedBytes += e.data.byteLength;
          if (queuedBytes > LIVE_QUEUE_BYTES) return fail();
          queue.push(e.data);
        }
        if (first) {
          first = false;
          s.firstChunkAt = now - chunkMs;
          if (s.timer !== null) window.clearTimeout(s.timer);
          s.timer = null;
          const graphDelay = (connectedAt || opened) ? now - (connectedAt || opened) - chunkMs : 0;
          s.late = (connectedAt - opened > 1500) || (graphDelay > LIVE_LATE_MS);
          releasePcmWait();
        }
      };
      // Through a silent gain to the output, so that the graph is pulled.
      const source = ctx.createMediaStreamSource(stream);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      s.nodes.push(source, node, mute);
      connectedAt = performance.now();
      source.connect(node).connect(mute).connect(ctx.destination);
      // If a silent virtual sink (`sinkId: { type: "none" }`) stalls mid-recording while the microphone track is
      // still live, switch to the OS hardware audio clock (muted by `mute`) so live streaming resumes, and keep
      // `s.late = true` so stopping polishes from the full MediaRecorder blob.
      s.watchdog = window.setInterval(() => {
        if (live.current !== s || s.stopped || s.state !== "streaming" || !s.firstChunkAt) return;
        if (performance.now() - s.lastChunkAt <= LIVE_MAX_CHUNK_GAP_MS) return;
        if (!stream.getAudioTracks().some((t) => t.readyState === "live" && t.enabled)) return;
        s.late = true;
        if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
        const sinkAware = ctx as AudioContext & { sinkId?: unknown; setSinkId?: (id: string) => Promise<void> };
        if (!s.switchedSink && typeof sinkAware.sinkId === "object" && typeof sinkAware.setSinkId === "function") {
          s.switchedSink = true;
          void sinkAware.setSinkId("").then(() => {
            if (live.current === s && !s.stopped && s.state === "streaming") return ctx.resume();
          }).catch(() => undefined);
        }
      }, 500);
      ws.onopen = () => {
        if (s.state !== "streaming") return;
        ws.send(JSON.stringify({ type: "start", keywords: keywords() }));
        for (const chunk of queue.splice(0)) ws.send(chunk);
        if (s.stopped && !s.flushing) ws.send(JSON.stringify({ type: "stop" }));
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== "string" || s.state !== "streaming") return;
        let msg: { type?: string; text?: string };
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        if (msg.type === "text") {
          s.text = msg.text ?? "";
          onTextRef.current(s.text, true);
        } else if (msg.type === "done") {
          const text = (msg.text || "").trim() ? msg.text! : s.text;
          const durationMs = s.firstChunkAt ? (s.stoppedAt || performance.now()) - s.firstChunkAt : 0;
          // Rescue from the parallel MediaRecorder recording when:
          // 1) PCM capture started late or dropped frames (`s.late`),
          // 2) WebAudio delivered silence/empty transcript on a >= 2s recording where MediaRecorder may have real audio
          //    (skipping upload only if PCM was truly pure digital zero < SILENT_MIC_PEAK AND < 1.8s), or
          // 3) >= 3.5s of audible voice energy produced fewer than 3 characters on the live stream.
          const suspiciouslySparse =
            (durationMs >= 2000 && !text.trim()) ||
            (s.voicedMs >= 3500 && text.trim().length < 3);
          if (s.late || suspiciouslySparse) {
            s.text = text;
            if (!s.stopped) {
              s.stopped = true;
              recorder.current?.stop();
              recorder.current = null;
            }
            fail();
            return;
          }
          s.state = "done";
          if (!s.stopped) {
            s.stopped = true;
            const rec = recorder.current;
            recorder.current = null;
            if (rec && rec.state !== "inactive") rec.stop();
          }
          onTextRef.current(text, false);
          warnIfSilentMic(s, text);
          settleLive(s);
        } else if (msg.type === "error") {
          if (!s.stopped) {
            s.stopped = true;
            recorder.current?.stop();
            recorder.current = null;
          }
          fail();
        }
      };
      ws.onerror = fail;
      ws.onclose = fail;
    } catch {
      fail();
    }
  };

  const stopLive = (s: LiveSession) => {
    if (s.stopped) return;
    s.stopped = true;
    s.flushing = true;
    s.stoppedAt = performance.now();
    if (s.watchdog) window.clearInterval(s.watchdog);
    s.watchdog = null;
    try {
      s.workletNode?.port.postMessage("flush");
    } catch {
      /* ignore */
    }
    const finalizeStop = () => {
      s.flushing = false;
      if (live.current !== s) return;
      if (s.firstChunkAt > 0) {
        const wallMs = s.stoppedAt - s.firstChunkAt;
        const pcmMs = s.pcmBytes / PCM_BYTES_PER_MS;
        if (wallMs > 1500 && wallMs - pcmMs > LIVE_MAX_DRIFT_MS) {
          s.late = true;
        }
      }
      void s.ctx?.suspend().catch(() => undefined);
      if (s.state === "streaming" && s.late) s.state = "failed";   // the recording has the whole of it
      if (s.state === "streaming") {
        if (s.ws?.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: "stop" }));
        s.timer = window.setTimeout(() => {
          if (s.state !== "streaming") return;
          s.state = "failed";
          settleLive(s);
        }, LIVE_FINISH_MS);
      }
      settleLive(s);
    };
    // Yield briefly so the flushed tail PCM frame from the AudioWorklet reaches `port.onmessage` before `stop`.
    window.setTimeout(finalizeStop, 60);
  };

  const startBrowser = () => {
    const Ctor = speechCtor();
    if (!Ctor) return transition("idle");
    const r = new Ctor();
    const mine = generation.current;
    r.lang = navigator.language?.startsWith("zh") ? "zh-CN" : navigator.language || "zh-CN";
    r.continuous = true;
    r.interimResults = true;
    r.onaudiostart = () => {
      if (recognition.current === r && currentPhase.current === "starting") transition("recording");
    };
    r.onresult = (ev) => {
      if (generation.current !== mine) return;
      let finalText = "";
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      if (finalText) onTextRef.current(finalText, false);
      else if (interim) onTextRef.current(interim, true);
    };
    r.onerror = (ev) => {
      if (generation.current !== mine) return;
      if (ev.error !== "aborted" && ev.error !== "no-speech") toast(SPEECH_ERRORS[ev.error] ?? "语音识别出错", "error");
      if (recognition.current === r) cancel();
    };
    r.onend = () => {
      if (recognition.current !== r) return;
      recognition.current = null;
      transition("idle");
    };
    recognition.current = r;
    r.start();
  };

  const toggle = useCallback(async () => {
    if (currentPhase.current === "starting") {
      cancel();
      return;
    }
    if (currentPhase.current === "recording") {
      transition(recorder.current ? "transcribing" : "idle");
      if (live.current) stopLive(live.current);
      recorder.current?.stop();
      recorder.current = null;
      recognition.current?.stop();
      recognition.current = null;
      return;
    }
    if (currentPhase.current !== "idle" || mode === "none") return;
    const mine = ++generation.current;
    transition("starting");
    startupTimeout.current = window.setTimeout(() => failed(mine), 30_000);
    try {
      if (mode === "live") await startLive();
      else if (mode === "server") await startServer();
      else if (mode === "browser") startBrowser();
    } catch {
      failed(mine);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  return {
    available: mode !== "none",
    recording: phase === "recording",
    starting: phase === "starting",
    transcribing: phase === "transcribing",
    busy: phase === "starting" || phase === "transcribing",
    phase, elapsed, toggle, cancel,
  };
}
