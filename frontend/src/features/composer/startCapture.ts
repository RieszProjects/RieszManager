interface CaptureOptions {
  waitForPcm: boolean;
  onReady: () => void;
  onError: () => void;
  onStop: (blob: Blob) => void;
}

/** Keep the whole recording, including the first packet. Permission and start() alone
 * do not mean the device is delivering audio. Silence is valid audio too. */
export function startCapture(stream: MediaStream, options: CaptureOptions) {
  const chunks: Blob[] = [];
  let waiting = options.waitForPcm;
  let ready = false;
  const checkReady = () => {
    if (ready || waiting || !chunks.length || recorder.state !== "recording") return;
    // Allow ready once non-empty encoded chunks arrive on a live enabled track (some Windows/Bluetooth drivers
    // leave `track.muted` briefly latched even after audio frames are already flowing).
    if (!stream.getAudioTracks().some((t) => t.readyState === "live" && t.enabled && (!t.muted || chunks.length >= 2))) return;
    ready = true;
    options.onReady();
  };

  let recorder: MediaRecorder;
  try {
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      chunks.push(event.data);
      checkReady();
    };
    recorder.onerror = options.onError;
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      options.onStop(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
    };
    recorder.start(250);
  } catch (err) {
    stream.getTracks().forEach((track) => track.stop());
    throw err;
  }

  return {
    recorder,
    // Called on the first buffered PCM frame or when switching to upload-only.
    releasePcmWait() {
      waiting = false;
      checkReady();
    },
  };
}
