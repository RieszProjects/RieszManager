/** Slash commands and models available for a session (or a project, before a session exists). */
import { useEffect, useState } from "react";
import { api } from "@/api/client";
import type { ApiRoute, ModelInfo, SlashCommand } from "@/api/types";

export interface ModelDefaults {
  model: string | null;
  resolvedModel: string | null;
  effort: string | null;
}

interface Result {
  commands: SlashCommand[];
  models: ModelInfo[];
  defaults: ModelDefaults | null;
  /** The model APIs the session's harness can run on, each with its models. */
  routes: ApiRoute[];
}

const cache = new Map<string, { at: number; data: Result }>();
const TTL = 5 * 60 * 1000;
const listeners = new Set<() => void>();
const empty: Result = { commands: [], models: [], defaults: null, routes: [] };

function notifyInvalidated(): void {
  for (const listener of [...listeners]) listener();
}

export function useCommands(sessionId: string | null, projectId: string | null): Result {
  const key = sessionId ? `s:${sessionId}` : `p:${projectId ?? ""}`;
  const [data, setData] = useState<Result>(() => cache.get(key)?.data ?? empty);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const update = () => setVersion((value) => value + 1);
    listeners.add(update);
    return () => { listeners.delete(update); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get(key);
    if (cached) setData(cached.data);
    if (cached && Date.now() - cached.at < TTL) return;
    if (!cached) setData(empty);
    const path = sessionId ? `sessions/${sessionId}/commands` : "commands";
    api<Result>(path, { query: sessionId ? {} : { project: projectId ?? undefined } })
      .then((res) => {
        const value = { commands: res.commands ?? [], models: res.models ?? [], defaults: res.defaults ?? null, routes: res.routes ?? [] };
        cache.set(key, { at: Date.now(), data: value });
        if (!cancelled) setData(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [key, sessionId, projectId, version]);

  return data;
}

export function invalidateCommands(sessionId: string): void {
  cache.delete(`s:${sessionId}`);
  notifyInvalidated();
}

/** Forget every cached listing (the API keys or logins changed). */
export function invalidateAllCommands(): void {
  cache.clear();
  notifyInvalidated();
}
