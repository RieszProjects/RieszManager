import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      fileURLToPath(context.parentURL).startsWith(srcDir)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { getLastMicLabel, openMicrophone, ownMicrophone, resolveMicLabel, setMicChoice } = await import("../src/lib/microphone.ts");

function installFakeStorage() {
  const map = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
  };
  return map;
}

function makeDevice(deviceId, label) {
  return { kind: "audioinput", deviceId, label, groupId: deviceId, toJSON: () => ({}) };
}

function makeStream(label) {
  let stopped = false;
  const track = { label, stop: () => { stopped = true; } };
  return {
    getAudioTracks: () => [track],
    getTracks: () => [track],
    isStopped: () => stopped,
  };
}

test("Windows PC with non-Bluetooth USB default mic keeps USB mic even when AirPods and Laptop Array exist", async () => {
  installFakeStorage();
  setMicChoice("auto");
  const calls = [];
  const devices = [
    makeDevice("default", "Default - Fifine USB Microphone"),
    makeDevice("communications", "Communications - Headset (AirPods Hands-Free)"),
    makeDevice("mix-1", "立体声混音 (Realtek(R) Audio)"),
    makeDevice("arr-1", "麦克风阵列 (Intel Smart Sound)"),
    makeDevice("usb-1", "Fifine USB Microphone"),
    makeDevice("bt-1", "Headset (AirPods Hands-Free AG Audio)"),
  ];
  const stream = await openMicrophone({
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      calls.push(constraints);
      return makeStream("Fifine USB Microphone");
    },
  });
  assert.deepEqual(calls, [{ audio: true }]);
  assert.equal(stream.getAudioTracks()[0].label, "Fifine USB Microphone");
  assert.equal(getLastMicLabel(), "Fifine USB Microphone");
});

test("Windows desktop PC with Bluetooth headset default and no built-in mic keeps headset instead of Stereo Mix or webcam", async () => {
  installFakeStorage();
  setMicChoice("auto");
  const calls = [];
  const devices = [
    makeDevice("default", "Default - Headset (AirPods Hands-Free AG Audio)"),
    makeDevice("mix-1", "Stereo Mix (Realtek High Definition Audio)"),
    makeDevice("cam-1", "HD Pro Webcam C920"),
    makeDevice("bt-1", "Headset (AirPods Hands-Free AG Audio)"),
  ];
  assert.equal(ownMicrophone(devices.slice(1)), undefined);
  await openMicrophone({
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      calls.push(constraints);
      return makeStream("Headset (AirPods Hands-Free AG Audio)");
    },
  });
  assert.deepEqual(calls, [{ audio: true }]);
});

test("Laptop or phone with Bluetooth default switches directly to built-in mic without opening Bluetooth first", async () => {
  installFakeStorage();
  setMicChoice("auto");
  const calls = [];
  const devices = [
    makeDevice("default", "默认 - AirPods Hands-Free"),
    makeDevice("builtin-1", "MacBook Pro 麦克风 (Built-in)"),
    makeDevice("bt-1", "AirPods Hands-Free"),
  ];
  await openMicrophone({
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      calls.push(constraints);
      return makeStream("MacBook Pro 麦克风 (Built-in)");
    },
  });
  assert.deepEqual(calls, [{ audio: { deviceId: { exact: "builtin-1" } } }]);
});

test("Windows PC whose default accidentally points to Stereo Mix rescues capture to a real microphone", async () => {
  installFakeStorage();
  setMicChoice("auto");
  const calls = [];
  const devices = [
    makeDevice("default", "默认 - 立体声混音 (Realtek(R) Audio)"),
    makeDevice("mix-1", "立体声混音 (Realtek(R) Audio)"),
    makeDevice("usb-1", "USB Desktop Mic"),
  ];
  await openMicrophone({
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      calls.push(constraints);
      return makeStream("USB Desktop Mic");
    },
  });
  assert.deepEqual(calls, [{ audio: { deviceId: { exact: "usb-1" } } }]);
});

test("Safari/Firefox without 'default' entry keeps non-Bluetooth system pick and switches only if system picked Bluetooth", async () => {
  installFakeStorage();
  setMicChoice("auto");
  const devices = [
    makeDevice("usb-1", "USB Condenser"),
    makeDevice("builtin-1", "Built-in Microphone"),
    makeDevice("bt-1", "AirPods"),
  ];

  // 1. OS default returns USB Condenser: keep it untouched even though AirPods is connected!
  const calls1 = [];
  const s1 = await openMicrophone({
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      calls1.push(constraints);
      return makeStream("USB Condenser");
    },
  });
  assert.deepEqual(calls1, [{ audio: true }]);
  assert.equal(s1.isStopped(), false);

  // 2. OS default returns AirPods: switches to Built-in Microphone and stops the AirPods stream!
  const calls2 = [];
  const openedStreams = [];
  await openMicrophone({
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      calls2.push(constraints);
      const s = makeStream(constraints.audio === true ? "AirPods" : "Built-in Microphone");
      openedStreams.push(s);
      return s;
    },
  });
  assert.deepEqual(calls2, [{ audio: true }, { audio: { deviceId: { exact: "builtin-1" } } }]);
  assert.equal(openedStreams[0].isStopped(), true);
  assert.equal(openedStreams[1].isStopped(), false);
});

test("resolveMicLabel previews the exact device chosen by auto, system, or explicit selection without opening the mic", () => {
  installFakeStorage();
  const laptopWithBt = [
    makeDevice("default", "Default - AirPods Hands-Free"),
    makeDevice("builtin-1", "麦克风阵列 (Realtek)"),
    makeDevice("bt-1", "AirPods Hands-Free"),
  ];
  assert.equal(resolveMicLabel(laptopWithBt, "auto"), "麦克风阵列 (Realtek)");
  assert.equal(resolveMicLabel(laptopWithBt, "system"), "AirPods Hands-Free");
  assert.equal(resolveMicLabel(laptopWithBt, "bt-1"), "AirPods Hands-Free");

  const desktopWithUsbAndBt = [
    makeDevice("default", "默认 - Fifine USB Microphone"),
    makeDevice("mix-1", "立体声混音 (Realtek)"),
    makeDevice("usb-1", "Fifine USB Microphone"),
    makeDevice("bt-1", "AirPods Hands-Free"),
  ];
  assert.equal(resolveMicLabel(desktopWithUsbAndBt, "auto"), "Fifine USB Microphone");
  assert.equal(resolveMicLabel([makeDevice("default", "")], "auto"), "");
});

test("Stale saved deviceId falls back to 'auto' selection rather than opening Bluetooth or Voicemeeter default", async () => {
  installFakeStorage();
  setMicChoice("unplugged-old-id");
  const calls = [];
  const devices = [
    makeDevice("default", "Default - AirPods Hands-Free"),
    makeDevice("vm-1", "Voicemeeter Out B1 (VB-Audio Voicemeeter VAIO)"),
    makeDevice("builtin-1", "麦克风阵列 (Realtek)"),
    makeDevice("bt-1", "AirPods Hands-Free"),
  ];
  const stream = await openMicrophone({
    enumerateDevices: async () => devices,
    getUserMedia: async (constraints) => {
      calls.push(constraints);
      if (constraints?.audio?.deviceId?.exact === "unplugged-old-id") {
        throw new Error("OverconstrainedError");
      }
      return makeStream("麦克风阵列 (Realtek)");
    },
  });
  assert.deepEqual(calls, [
    { audio: { deviceId: { exact: "unplugged-old-id" } } },
    { audio: { deviceId: { exact: "builtin-1" } } },
  ]);
  assert.equal(stream.getAudioTracks()[0].label, "麦克风阵列 (Realtek)");
});
