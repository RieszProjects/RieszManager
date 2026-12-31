import assert from "node:assert/strict";
import { after, test } from "node:test";
import { startCapture } from "../src/features/composer/startCapture.ts";

const original = globalThis.MediaRecorder;
after(() => { globalThis.MediaRecorder = original; });

class Recorder {
  static isTypeSupported() { return true; }
  constructor(stream) { this.stream = stream; }
  start() { this.state = "recording"; }
  packet(data) { this.ondataavailable({ data: new Blob([data]) }); }
  stop() { this.state = "inactive"; this.onstop(); }
}
globalThis.MediaRecorder = Recorder;

function setup(waitForPcm) {
  const track = { enabled: true, muted: false, readyState: "live", stop() { this.readyState = "ended"; } };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  const events = [];
  const options = { waitForPcm, onReady: () => events.push("ready"), onStop: b => events.push(b) };
  return { ...startCapture(stream, options), track, events };
}

test("recording stays pending until a nonempty packet and the PCM path are both ready", async () => {
  const { recorder, releasePcmWait, events } = setup(true);
  recorder.packet("");
  recorder.packet("first");
  assert.deepEqual(events, []);
  releasePcmWait();
  recorder.packet("second");
  releasePcmWait();
  assert.deepEqual(events, ["ready"]);
  recorder.stop();
  assert.equal(await events[1].text(), "firstsecond");
});

test("PCM or fallback can be ready first, but neither can substitute for captured audio", () => {
  const { recorder, releasePcmWait, events } = setup(true);
  releasePcmWait();
  recorder.packet("");
  assert.deepEqual(events, []);
  recorder.packet(new Uint8Array(40));
  assert.deepEqual(events, ["ready"]);
});

test("upload mode waits through a first muted packet, then releases if track.muted stays latched across real packets", () => {
  const { recorder, track, events } = setup(false);
  track.muted = true;
  recorder.packet("muted-1");
  assert.deepEqual(events, []);
  recorder.packet("muted-2-latched");
  assert.deepEqual(events, ["ready"]);
});

test("disabled tracks stay pending until enabled", () => {
  const { recorder, track, events } = setup(false);
  track.enabled = false;
  recorder.packet("disabled-1");
  recorder.packet("disabled-2");
  assert.deepEqual(events, []);
  track.enabled = true;
  recorder.packet(new Uint8Array(40));
  assert.deepEqual(events, ["ready"]);
});

test("audio arriving after stop cannot signal readiness", () => {
  const { recorder, releasePcmWait, events, track } = setup(true);
  recorder.packet("early");
  recorder.stop();
  releasePcmWait();
  assert.equal(track.readyState, "ended");
  assert.equal(events.includes("ready"), false);
});

test("failed recorder startup releases the microphone", () => {
  const track = { stop() { this.stopped = true; } };
  globalThis.MediaRecorder = class extends Recorder { start() { throw new Error("capture failed"); } };
  try {
    assert.throws(() => startCapture({ getTracks: () => [track] }, {}), /capture failed/);
    assert.equal(track.stopped, true);
  } finally {
    globalThis.MediaRecorder = Recorder;
  }
});
