/** Moving a session to another harness (runner: hub.handoff): it continues there as the same conversation. */
import { api } from "@/api/client";
import { useApp } from "@/store/app";
import { useUi } from "@/store/ui";

/** Hand the session over to `harness` and open the session that continues it. */
export async function handOff(sessionId: string, harness: string): Promise<void> {
  const res = await api<{ sessionId: string }>(`sessions/${sessionId}/handoff`, { body: { harness } });
  const existing = useApp.getState().sessions[res.sessionId];
  if (existing?.handedOffTo) {
    // Switching back before sending a message restores the previous session directly: clear its
    // cached forward link right away so ChatView does not redirect before the socket update arrives.
    useApp.getState().upsertSession({ ...existing, handedOffTo: null });
  }
  useUi.getState().navigate({ view: "session", sessionId: res.sessionId }, true);
}
