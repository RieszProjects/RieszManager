/** Which microphone the voice input records from (a per-device choice).
 *
 * "auto" (the default) avoids Bluetooth headsets when the device has its own built-in microphone:
 * opening a headset's microphone switches it to HFP call mode, which takes a second or two (the
 * first words are lost) and degrades recognition and playback quality. When the OS default input
 * is already a non-Bluetooth microphone (such as a desktop USB mic), or on a desktop PC with no
 * built-in microphone, "auto" respects the OS default instead of guessing an unrelated input. */
import { storage } from "./storage";

/** "auto", "system" (whatever the system picks), or a concrete device id. */
export type MicChoice = string;

const KEY = "voice.mic";
export const getMicChoice = (): MicChoice => storage.get<string>(KEY, "auto");
export const setMicChoice = (choice: MicChoice) => storage.set(KEY, choice);

const BLUETOOTH = /bluetooth|蓝牙|airpods|\bbuds\b|hands-?free/i;
const OWN = /speakerphone|built-?in|internal|内置|内建|iphone|ipad|macbook|microphone array|麦克风阵列/i;
const VIRTUAL_INPUT = /stereo mix|立体声混音|what u hear|loopback|cable output|virtual cable|virtual audio|voicemeeter|vb-audio|oculus virtual|steam streaming/i;

export const isBluetooth = (label: string) => BLUETOOTH.test(label);
export const isVirtualInput = (label: string) => VIRTUAL_INPUT.test(label);

let lastActiveLabel = "";
const listeners = new Set<() => void>();

export const getLastMicLabel = () => lastActiveLabel;
export function onLastMicChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function recordActiveMic(stream: MediaStream): MediaStream {
  const label = stream.getAudioTracks?.()[0]?.label?.trim() ?? "";
  if (label && label !== lastActiveLabel) {
    lastActiveLabel = label;
    listeners.forEach((fn) => fn());
  }
  return stream;
}

/** The microphones by name. Empty until the microphone has been allowed once: browsers hide names before that. */
export async function listMicrophones(mediaDevices: Pick<MediaDevices, "enumerateDevices"> = navigator.mediaDevices): Promise<MediaDeviceInfo[]> {
  const devices = await mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === "audioinput" && d.label && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
}

/** The device's own built-in microphone among `devices`, if one clearly exists (never a random peripheral or virtual loopback). */
export function ownMicrophone(devices: MediaDeviceInfo[]): MediaDeviceInfo | undefined {
  return devices.find((d) => !isBluetooth(d.label) && !isVirtualInput(d.label) && OWN.test(d.label));
}

/** Fallback real microphone when the OS default accidentally points to a virtual loopback device (e.g. Stereo Mix). */
function nonVirtualMicrophone(devices: MediaDeviceInfo[]): MediaDeviceInfo | undefined {
  return ownMicrophone(devices) ?? devices.find((d) => !isBluetooth(d.label) && !isVirtualInput(d.label));
}

/** Resolve which microphone label `choice` will pick among raw `enumerateDevices()` entries (empty when permission is not yet granted). */
export function resolveMicLabel(raw: MediaDeviceInfo[], choice: MicChoice = getMicChoice()): string {
  const labeled = raw.filter((d) => d.kind === "audioinput" && d.label && d.deviceId);
  if (!labeled.length) return "";
  const defaultEntry = labeled.find((d) => d.deviceId === "default");
  const concrete = labeled.filter((d) => d.deviceId !== "default" && d.deviceId !== "communications");
  const cleanDefault = defaultEntry?.label.replace(/^(?:Default|默认)\s*[-–—:]\s*/i, "").trim() ?? "";
  if (choice === "system") return cleanDefault || concrete[0]?.label || "";
  if (choice !== "auto") {
    return concrete.find((d) => d.deviceId === choice)?.label || cleanDefault || "";
  }
  if (defaultEntry) {
    if (isVirtualInput(defaultEntry.label)) return nonVirtualMicrophone(concrete)?.label || cleanDefault;
    if (!isBluetooth(defaultEntry.label)) return cleanDefault;
    return ownMicrophone(concrete)?.label || cleanDefault;
  }
  return "";
}

/** Open the microphone the user chose; falls back to the system's when that one cannot be opened. */
export async function openMicrophone(mediaDevices: Pick<MediaDevices, "enumerateDevices" | "getUserMedia"> = navigator.mediaDevices): Promise<MediaStream> {
  const open = (deviceId?: string) =>
    mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true });

  const choice = getMicChoice();
  if (choice === "system") return recordActiveMic(await open());
  if (choice !== "auto") {
    try {
      return recordActiveMic(await open(choice));
    } catch {
      // Unplugged or browser rotated deviceId: fall through to "auto" selection (matching Settings preview).
    }
  }

  const raw = await mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
  const labeled = raw.filter((d) => d.kind === "audioinput" && d.label && d.deviceId);
  const defaultEntry = labeled.find((d) => d.deviceId === "default");
  const concrete = labeled.filter((d) => d.deviceId !== "default" && d.deviceId !== "communications");

  if (defaultEntry) {
    if (isVirtualInput(defaultEntry.label)) {
      const real = nonVirtualMicrophone(concrete);
      if (real) {
        try {
          return recordActiveMic(await open(real.deviceId));
        } catch {
          /* fall through to system default */
        }
      }
      return recordActiveMic(await open());
    }
    if (!isBluetooth(defaultEntry.label)) {
      // Respect the user's non-Bluetooth system default (e.g. a desktop USB mic while Bluetooth headphones are connected).
      return recordActiveMic(await open());
    }
    const own = ownMicrophone(concrete);
    if (own) {
      try {
        return recordActiveMic(await open(own.deviceId));
      } catch {
        /* fall through to system default */
      }
    }
    return recordActiveMic(await open());
  }

  // Browsers without a "default" pseudo-entry (Safari, Firefox, or first permission prompt):
  // open the OS default first, and only switch if it actually landed on Bluetooth or virtual loopback.
  const stream = await open();
  const trackLabel = stream.getAudioTracks?.()[0]?.label ?? "";
  if (isBluetooth(trackLabel) || isVirtualInput(trackLabel)) {
    const known = concrete.length ? concrete : await listMicrophones(mediaDevices).catch(() => []);
    const better = isVirtualInput(trackLabel) ? nonVirtualMicrophone(known) : ownMicrophone(known);
    if (better) {
      try {
        const next = await open(better.deviceId);
        stream.getTracks().forEach((t) => t.stop());
        return recordActiveMic(next);
      } catch {
        /* keep the opened stream */
      }
    }
  }
  return recordActiveMic(stream);
}
