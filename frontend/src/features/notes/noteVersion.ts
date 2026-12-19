/** Version check for an HTTP note response racing with a newer WebSocket refresh. */
export interface VersionedNote {
  id: string;
  updatedAt: number;
}

/**
 * An older write-response snapshot must never replace a newer cached note.
 * Equal or newer versions are accepted (equal can be the same snapshot returned by a retry).
 */
export function noteResponseIsFresh(
  current: VersionedNote | undefined,
  incoming: VersionedNote,
): boolean {
  return current === undefined || current.id !== incoming.id || incoming.updatedAt >= current.updatedAt;
}
