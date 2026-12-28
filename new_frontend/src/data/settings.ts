import { useEffect, useState } from "react";
import { api } from "@/api/client";
import type { AppConfig, HarnessInfo, SessionState, SessionSummary } from "@/api/types";
import { modelEffortLevels, UNSET_EFFORT } from "@/features/composer/effortLevels";
import { useCommands } from "@/features/composer/useCommands";
import { effortLabel } from "@/lib/format";
import { defaultRoute, useHarnesses } from "@/lib/harnesses";
import { access, type Person } from "./people";

type Detail = { session: SessionSummary | null; state: SessionState };
type Catalog = Pick<ReturnType<typeof useCommands>, "models" | "routes" | "defaults">;

// Match Composer and ModelPicker for an existing session without unsent local edits.
export function settings({ session, state }: Detail, catalog: Catalog, harnesses: HarnessInfo[], defaultMode?: string) {
  const harness = state.harness ?? session?.harness ?? "claude";
  const info = harnesses.find(h => h.id === harness);
  const claude = harness === "claude";
  const hosted = state.hosted && state.alive;
  const modes = state.modes ?? info?.modes;
  const mode = state.permissionMode ?? (hosted ? null : session?.permissionMode)
    ?? (claude ? defaultMode : info?.defaultMode ?? modes?.[0]?.id);

  const { routes, defaults } = catalog;
  const route = state.api ?? session?.api ?? defaultRoute(routes);
  const current = routes.find(r => r.id === route);
  const native = !current || current.provider === (info?.nativeProvider ?? "anthropic");
  const models = current?.models?.length ? current.models : catalog.models;
  const model = state.model ?? (hosted ? null : session?.model)
    ?? (!native ? null : claude ? defaults?.model : info?.defaultModel ?? models.find(m => m.isDefault)?.value);
  // Prefer a specific alias over the "default" entry for a resolved model ID.
  const shown = (current ?? routes.find(r => r.available))?.models;
  const options = shown?.length ? shown : models;
  const option = model ? options.find(m => m.value === model)
    ?? options.find(m => m.value !== "default" && m.resolvedModel === model)
    ?? options.find(m => m.resolvedModel === model) : undefined;
  const name = option?.value === "default" ? options.find(m => m.value !== "default" &&
    m.resolvedModel === option.resolvedModel)?.displayName ?? option.resolvedModel : option?.displayName;
  const supported = (state.capabilities?.effortSwitch ?? info?.capabilities?.effortSwitch) !== "none";
  const levels = modelEffortLevels(option);
  const effort = state.effort ?? (claude && native ? defaults?.effort : null) ?? session?.effort;
  const effective = effort && levels.includes(effort) ? effort
    : effort !== UNSET_EFFORT && option?.defaultEffort && levels.includes(option.defaultEffort)
      ? option.defaultEffort : null;
  return {
    harness: info?.label ?? info?.name,
    cwd: session?.cwd,
    model: name || model,
    effort: !supported || !levels.length ? "不适用" : effortLabel(effective) || (effort === UNSET_EFFORT ? "默认" : ""),
    access: access(harness, mode ?? null, modes),
  };
}

// Only mounted for an open session card. Native agents have no independent session endpoint.
export function useSessionSettings(person: Person) {
  const catalog = useCommands(person.session, null);
  const harnesses = useHarnesses();
  const [detail, setDetail] = useState<Detail>();
  const [defaultMode, setDefaultMode] = useState<string>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)]);
    setLoading(true);
    void api<Detail>(`sessions/${encodeURIComponent(person.session)}`, { signal }).then(data => {
      if (signal.aborted || !data.state || (data.session && data.session.sessionId !== person.session)) return;
      setDetail(data);
      if ((data.state.harness ?? data.session?.harness ?? "claude") === "claude" && !data.state.permissionMode &&
          (data.state.hosted && data.state.alive || !data.session?.permissionMode)) {
        return api<AppConfig>("config", { signal }).then(config => {
          if (!signal.aborted) setDefaultMode(config.defaultPermissionMode);
        });
      }
    }).catch(() => undefined).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [person]);

  if (!detail && loading) return { ...person, model: "…", effort: "…", access: "…" };
  if (!detail) return person;
  const facts = settings(detail, catalog, harnesses, defaultMode);
  return {
    ...person, ...facts, harness: facts.harness ?? person.harness, cwd: facts.cwd ?? person.cwd,
    access: facts.access || person.access, model: facts.model || person.model,
    effort: facts.effort,
  };
}
