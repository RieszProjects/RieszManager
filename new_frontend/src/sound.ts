// A pair of short Foley samples share the master mute switch with the score.
let enabled = false;
let step = 0;
function sample(file: string) {
  const audio = new Audio();
  audio.preload = "none";
  audio.src = "/" + file + ".wav";
  audio.preservesPitch = false;
  return audio;
}
const wood = sample("wood"),
  bell = sample("bell");
export function effects(on: boolean) {
  enabled = on;
}
export function cue(kind: "step" | "open" | "stamp" | "door") {
  if (!enabled) return;
  const el = kind === "stamp" ? bell : wood;
  el.volume = kind === "step" ? 0.085 : 0.29;
  el.playbackRate =
    kind === "step" ? 0.62 + 0.07 * (step++ % 2) : kind === "open" ? 1.28 : kind === "door" ? 0.83 : 1;
  el.currentTime = 0;
  void el.play().catch(() => {});
}
