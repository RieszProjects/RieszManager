/**
 * One order for every subscription's limit windows, whatever order its source lists them in (Antigravity lists the
 * weekly window before the 5-hour one, Claude Code and Codex the other way round): per model group, the shortest
 * window first. Groups keep the order they come in. A window's group is the "(scope)" after its name.
 */

const KIND_RANK: Record<string, number> = { session: 0, day: 1, week: 2 };

interface Window {
  label: string;
  kind: string;
}

function scopeOf(label: string): string {
  const scope = /\(([^)]+)\)/.exec(label)?.[1]?.trim() ?? "";
  return /^all models$/i.test(scope) ? "" : scope;      // Claude's "Current week (all models)" goes with its session
}

export function orderWindows<T extends Window>(windows: T[]): T[] {
  const groups: string[] = [];
  for (const w of windows) {
    const g = scopeOf(w.label);
    if (!groups.includes(g)) groups.push(g);
  }
  return windows
    .map((w, i) => ({ w, i, g: groups.indexOf(scopeOf(w.label)), k: KIND_RANK[w.kind] ?? 3 }))
    .sort((a, b) => a.g - b.g || a.k - b.k || a.i - b.i)
    .map((x) => x.w);
}
