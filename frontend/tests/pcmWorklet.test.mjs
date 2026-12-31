import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const worklet = readFileSync(new URL("../public/pcm-worklet.js", import.meta.url), "utf8");

for (const sampleRate of [16_000, 24_000, 44_100, 48_000]) {
  test(`voice capture at ${sampleRate} Hz delivers continuous 40 ms PCM16 frames`, () => {
    const frames = [];
    let node;
    runInNewContext(worklet, {
      sampleRate,
      AudioWorkletProcessor: class {
        port = {
          postMessage: (buffer, transfer) => frames.push(new Int16Array(structuredClone(buffer, { transfer }))),
        };
      },
      registerProcessor(name, Processor) {
        assert.equal(name, "pcm-capture");
        node = new Processor();
      },
    });
    assert.equal(node.process([[]]), true);
    // Each 40 ms interval has a different level. Blocks straddle frame boundaries.
    const input = new Float32Array(sampleRate);
    for (let i = 0; i < 25; i++) {
      input.fill(i % 2 ? -1 : 1, i * sampleRate / 25, (i + 1) * sampleRate / 25);
    }
    for (let i = 0; i < input.length; i += 128) {
      assert.equal(node.process([[input.subarray(i, i + 128)]]), true);
      assert.equal(frames.length, Math.floor(Math.min(i + 128, input.length) * 25 / sampleRate));
    }
    for (const [i, frame] of frames.entries()) {
      assert.equal(frame.length, 960);
      assert.ok(frame.every((sample) => sample === (i % 2 ? -32768 : 32767)));
    }
  });
}

test("flush emits remaining sub-40ms tail samples without waiting for a full chunk", () => {
  const frames = [];
  let node;
  runInNewContext(worklet, {
    sampleRate: 48_000,
    AudioWorkletProcessor: class {
      port = {
        onmessage: null,
        postMessage: (buffer, transfer) => frames.push(new Int16Array(structuredClone(buffer, { transfer }))),
      };
    },
    registerProcessor(_name, Processor) {
      node = new Processor();
    },
  });
  // Feed 20 ms at 48 kHz (960 input samples -> 480 output samples at 24 kHz, half of a 960-sample chunk).
  const half = new Float32Array(960).fill(0.5);
  for (let i = 0; i < half.length; i += 128) {
    node.process([[half.subarray(i, Math.min(i + 128, half.length))]]);
  }
  assert.equal(frames.length, 0);
  node.port.onmessage({ data: "flush" });
  assert.equal(frames.length, 1);
  assert.equal(frames[0].length, 480);
  assert.ok(frames[0].every((s) => s > 16000));
  // A second flush when empty emits nothing.
  node.port.onmessage({ data: "flush" });
  assert.equal(frames.length, 1);
});
