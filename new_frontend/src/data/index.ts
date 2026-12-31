import { useSyncExternalStore } from "react";
import { api } from "@/api/client";
import type { Item } from "@/api/types";
import type { Person } from "./people";
import { initial, watchRoster, type Roster } from "./roster";

export type { Person, Project } from "./people";

const listeners = new Set<() => void>();
let snapshot = initial;
let stop: (() => void) | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  stop ??= watchRoster(next => {
    snapshot = next;
    for (const notify of listeners) notify();
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    stop?.();
    stop = undefined;
    snapshot = initial;
  };
}

export function useRoster(): Roster {
  return useSyncExternalStore(subscribe, () => snapshot);
}

export async function excerptFor(person: Person, cancel?: AbortSignal): Promise<string> {
  const child = person.agent ? `/subagents/${encodeURIComponent(person.agent)}` : "";
  const path = `sessions/${encodeURIComponent(person.session)}${child}/items`;
  const deadline = AbortSignal.timeout(15000);
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
  let before: number | undefined;
  // A busy turn can end in several pages of tools. Bound the cost of a quick question.
  for (let page = 0; page < 3; page++) {
    const { items, hasMore }: { items: Item[]; hasMore: boolean } = await api(path, {
      query: { limit: 32, before }, signal,
    });
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (item.kind !== "assistant" || item.synthetic || item.isError) continue;
      const text = item.blocks.flatMap(b => b.type === "text" ? [b.text] : []).join(" ").trim().replace(/\s+/g, " ");
      if (!text) continue;
      const chars = Array.from(text);
      return chars.length > 160 ? chars.slice(0, 159).join("") + "…" : text;
    }
    if (!hasMore || !items.length) break;
    before = items[0].seq;
  }
  return person.excerpt;
}
