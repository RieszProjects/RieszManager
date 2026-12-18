/** Harnesses (Claude Code, Codex, DeepSeek Harness), the model APIs each can run on, and their models. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "@/api/client";
import type { ApiRoute, HarnessInfo, ModelInfo } from "@/api/types";

/** What the runner said about each harness (runner/riesz_runner/harnesses.py: HarnessSpec), by id. */
const known = new Map<string, HarnessInfo>();

/** The harness as the runner described it (undefined until the list has arrived). */
export function harnessMeta(id: string | null | undefined): HarnessInfo | undefined {
  return known.get(id ?? "claude");
}

/** A short name for tags and placeholders. */
export function harnessLabel(id: string | null | undefined): string {
  const meta = known.get(id ?? "claude");
  if (meta) return meta.label ?? meta.name;
  if (!id || id === "claude") return "Claude Code";
  return id[0].toUpperCase() + id.slice(1);
}

/** Reactive label: updates once `/api/harnesses` arrives (only re-renders if this harness's label changes). */
export function useHarnessLabel(id: string | null | undefined): string {
  return useSyncExternalStore(subscribeKnown, () => harnessLabel(id));
}

/** The terminal command that continues a session, or null when the harness has none by session id. */
export function resumeCommand(harness: string | null | undefined, sessionId: string): string | null {
  const template = known.get(harness ?? "claude")?.resumeCommand ?? (harness ? null : "claude --resume {id}");
  return template ? template.replace("{id}", sessionId) : null;
}

const TTL = 5 * 60 * 1000;
let listed: Promise<HarnessInfo[]> | null = null;
let listedAt = 0;
const listeners = new Set<(list: HarnessInfo[]) => void>();
const metaListeners = new Set<() => void>();

function subscribeKnown(fn: () => void): () => void {
  metaListeners.add(fn);
  return () => metaListeners.delete(fn);
}

function fetchHarnesses(force = false): Promise<HarnessInfo[]> {
  if (force || !listed || Date.now() - listedAt > TTL) {
    listedAt = Date.now();
    listed = api<{ harnesses: HarnessInfo[] }>("harnesses").then((r) => {
      for (const h of r.harnesses ?? []) known.set(h.id, h);
      metaListeners.forEach((fn) => fn());
      return r.harnesses ?? [];
    }).catch(() => {
      listed = null;
      return [];
    });
    void listed.then((l) => listeners.forEach((fn) => fn(l)));
  }
  return listed;
}

/** Eagerly load harness metadata at app startup so tags have canonical labels right away. */
export function preloadHarnesses(): void {
  void fetchHarnesses();
}

/** Ask again (after API keys changed in the settings). */
export function refreshHarnesses(): void {
  routeModels.clear();
  routeModelsGeneration += 1;
  routeModelListeners.forEach((fn) => fn());
  void fetchHarnesses(true);
}

/** Every harness the runner offers, Claude Code first (empty until the runner answers, or with an older runner). */
export function useHarnesses(): HarnessInfo[] {
  const [list, setList] = useState<HarnessInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    const update = (l: HarnessInfo[]) => !cancelled && setList(l);
    listeners.add(update);
    void fetchHarnesses().then(update);
    return () => {
      cancelled = true;
      listeners.delete(update);
    };
  }, []);
  return list;
}

const routeModels = new Map<string, { at: number; list: ModelInfo[]; error?: string }>();
let routeModelsGeneration = 0;
const routeModelListeners = new Set<() => void>();

/** Each available route of a harness with its models, before a session of it exists. */
export function useRouteModels(harness: string | null, routes: ApiRoute[] | undefined): ApiRoute[] {
  const [, setTick] = useState(0);
  const [loadErrors, setLoadErrors] = useState<Record<string, string>>({});
  const key = (routes ?? []).filter((r) => r.available).map((r) => r.id).join(",");
  useEffect(() => {
    const update = () => setTick((tick) => tick + 1);
    routeModelListeners.add(update);
    return () => {
      routeModelListeners.delete(update);
    };
  }, []);
  useEffect(() => {
    if (!harness || !key) return;
    let cancelled = false;
    const generation = routeModelsGeneration;
    const clearError = (key: string) => setLoadErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    for (const id of key.split(",")) {
      const k = `${harness}|${id}`;
      clearError(k);
      const hit = routeModels.get(k);
      if (hit && Date.now() - hit.at < TTL) continue;
      api<{ models: ModelInfo[] }>(`harnesses/${harness}/models`, { query: { route: id } })
        .then((r) => {
          if (generation !== routeModelsGeneration) return;
          const list = r.models ?? [];
          routeModels.set(k, { at: Date.now(), list, error: list.length ? undefined : "尚未配置可用模型" });
          if (!cancelled) {
            clearError(k);
            setTick((t) => t + 1);
          }
        })
        .catch(() => {
          if (cancelled || generation !== routeModelsGeneration) return;
          routeModels.delete(k);
          setLoadErrors((current) => ({ ...current, [k]: "模型列表加载失败，请稍后重试" }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [harness, key, routeModelsGeneration]);
  return (routes ?? []).map((r) => {
    const key = `${harness}|${r.id}`;
    const loaded = r.available ? routeModels.get(key) : undefined;
    const loadError = r.available ? loadErrors[key] : undefined;
    return {
      ...r,
      models: loaded?.list ?? [],
      error: r.available ? loadError ?? (loaded && loaded.list.length === 0 ? loaded.error ?? "尚未配置可用模型" : r.error) : r.error,
    };
  });
}

/** The route a new session takes: the first available one (a subscription before keys). */
export function defaultRoute(routes: ApiRoute[] | undefined): string | null {
  return routes?.find((r) => r.available)?.id ?? null;
}

const PROVIDER_NAMES: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", gemini: "Gemini", deepseek: "DeepSeek" };

/** A tag for a session on an API key ("DeepSeek API"); null on its harness's own login or provider. */
export function routeTag(route: string | null | undefined, harness?: string | null): string | null {
  if (!route || route.endsWith(":subscription")) return null;
  const provider = route.split(":")[0];
  const routes = known.get(harness ?? "claude")?.routes;
  const managed = routes?.find((item) => item.id === route && item.dshManaged);
  if (managed) return managed.label;
  if (routes?.[0]?.id === route) return null;   // the harness's own default route
  return `${PROVIDER_NAMES[provider] ?? provider} API`;
}

/** Reactive route tag: updates once `/api/harnesses` arrives. */
export function useRouteTag(route: string | null | undefined, harness?: string | null): string | null {
  return useSyncExternalStore(subscribeKnown, () => routeTag(route, harness));
}
