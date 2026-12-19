/** Effort levels shared by the model picker and the composer's request checks. */

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];
/** mcode uses this option name for "let the model decide"; it is not an intensity level. */
export const UNSET_EFFORT = "default";

const EFFORT_ORDER = ["off", "none", "minimal", "low", "medium", "high", "xhigh", "max"];

export interface EffortModel {
  supportedEffortLevels?: string[];
  managed?: boolean;
}

export function isSelectableEffort(level: string | null | undefined): level is string {
  return Boolean(level) && level !== UNSET_EFFORT;
}

/** Provider metadata is keyed by effort id, so object order is not a guaranteed slider direction. */
export function orderEfforts(levels: readonly string[]): string[] {
  const rank = (level: string) => {
    const index = EFFORT_ORDER.indexOf(level);
    return index < 0 ? EFFORT_ORDER.length : index;
  };
  return [...levels].sort((a, b) => rank(a) - rank(b));
}

export function modelEffortLevels(model: EffortModel | undefined): string[] {
  if (model?.supportedEffortLevels?.length) {
    // "default" is the provider's term for an unset effort, not a stop users can pick.
    return orderEfforts(model.supportedEffortLevels.filter(isSelectableEffort));
  }
  return model?.managed ? [] : [...EFFORT_LEVELS];
}
