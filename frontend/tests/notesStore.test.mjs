/**
 * Store-level concurrency tests for note writes racing with WebSocket refreshes.
 *
 * Uses the real `features/notes/store.ts`, `api/client.ts` (including `ApiError` and JSON
 * error parsing) and `api/socket.ts`. Only HTTP transport (`fetch`), the WebSocket endpoint,
 * and the unrelated UI/app store boundaries are mocked. Delayed responses are released
 * explicitly by each test, so no timing sleeps are involved.
 */
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test, { after, before, beforeEach } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

const testEnv = {
  ui: { route: { view: "session", sessionId: "session-a" }, subagent: null },
  app: { sessions: {} },
  toasts: [],
};
globalThis.__notesStoreTestEnv = testEnv;

function resolveTsFile(base) {
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/store/ui") return { url: "mock:notes-ui", shortCircuit: true };
    if (specifier === "@/store/app") return { url: "mock:notes-app", shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const file = resolveTsFile(path.join(srcDir, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      fileURLToPath(context.parentURL).startsWith(srcDir)
    ) {
      const file = resolveTsFile(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:notes-ui") {
      return {
        format: "module",
        shortCircuit: true,
        source: [
          "export const useUi = { getState: () => globalThis.__notesStoreTestEnv.ui };",
          "export const toast = (message, severity = 'info') => { globalThis.__notesStoreTestEnv.toasts.push({ message, severity }); };",
        ].join("\n"),
      };
    }
    if (url === "mock:notes-app") {
      return {
        format: "module",
        shortCircuit: true,
        source: "export const useApp = { getState: () => globalThis.__notesStoreTestEnv.app };",
      };
    }
    return nextLoad(url, context);
  },
});

class FakeWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  static instances = [];

  readyState = FakeWebSocket.CONNECTING;
  onopen = null;
  onmessage = null;
  onclose = null;
  sent = [];

  constructor(url) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data) {
    this.sent.push(JSON.parse(String(data)));
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }

  emit(event) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
}

const baseTimestamp = 1700000000;
let seq = 0;
const nextNoteId = () => `note-${++seq}`;

const server = {
  notes: new Map(),
  pending: [],
  requests: [],
  clock: baseTimestamp,
  holdSuccessResponse: false,
  holdConflictResponse: false,
  holdCreateResponse: false,
  holdGets: false,
  tick() {
    this.clock += 10;
    return this.clock;
  },
  list() {
    return [...this.notes.values()].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  },
};

let ws = null;

function flush() {
  // Drain chained fetch/Response.text/store promises across macrotask boundaries.
  return new Promise((resolve) => setTimeout(resolve, 0)).then(() => new Promise((r) => setTimeout(r, 0)));
}

function broadcastNotes(event) {
  assert.ok(ws, "fake WebSocket connected");
  ws.emit({ ev: "notes", ...event });
}

function enqueuePending(entry) {
  server.pending.push(entry);
  return entry;
}

function fakeFetch(input, init = {}) {
  const url = new URL(String(input), "http://localhost");
  const method = init.method ?? (init.body !== undefined ? "POST" : "GET");
  const body = init.body !== undefined ? JSON.parse(String(init.body)) : undefined;
  const pathName = url.pathname;
  server.requests.push({ method, path: pathName, body });

  return new Promise((resolve) => {
    const respond = (entry, status, payload) => {
      if (entry) {
        const index = server.pending.indexOf(entry);
        if (index !== -1) server.pending.splice(index, 1);
      }
      resolve(new Response(JSON.stringify(payload), {
        status,
        headers: { "Content-Type": "application/json" },
      }));
    };

    if (method === "GET" && pathName === "/api/notes") {
      const snapshot = server.list();
      const entry = {
        kind: "get",
        snapshot,
        release: () => respond(entry, 200, { notes: snapshot }),
        respondWithServerNow: () => respond(entry, 200, { notes: server.list() }),
      };
      if (server.holdGets) enqueuePending(entry);
      else respond(entry, 200, { notes: snapshot });
      return;
    }

    if (method === "POST" && pathName === "/api/notes") {
      const now = server.tick();
      const note = {
        id: `created-${++seq}`,
        sessionId: "session-a",
        title: "",
        color: "amber",
        ...body,
        createdAt: now,
        updatedAt: now,
      };
      server.notes.set(note.id, note);
      broadcastNotes({ action: "create", note });
      const entry = {
        kind: "create-200",
        note,
        release: () => respond(entry, 200, { note, created: true }),
      };
      if (server.holdCreateResponse) enqueuePending(entry);
      else entry.release();
      return;
    }

    const updateMatch = /^\/api\/notes\/([^/]+)\/update$/.exec(pathName);
    if (method === "POST" && updateMatch) {
      const id = decodeURIComponent(updateMatch[1]);
      const prev = server.notes.get(id);
      if (!prev) {
        respond(null, 400, { error: "找不到便签" });
        return;
      }
      if (body.baseUpdatedAt !== undefined && body.force !== true && body.baseUpdatedAt !== prev.updatedAt) {
        const entry = {
          kind: "update-409",
          note: { ...prev },
          release: () => respond(entry, 409, {
            error: "便签刚被更新（可能是 agent 写入）",
            code: "note_conflict",
            note: { ...prev },
          }),
        };
        if (server.holdConflictResponse) enqueuePending(entry);
        else entry.release();
        return;
      }
      const note = {
        ...prev,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.content !== undefined ? { content: body.content } : {}),
        ...(body.color !== undefined ? { color: body.color } : {}),
        updatedAt: server.tick(),
      };
      server.notes.set(id, note);
      // Like runner/riesz_runner/notes.py upsert(): write, persist, broadcast, then answer HTTP.
      broadcastNotes({ action: "update", note });
      const entry = {
        kind: "update-200",
        note,
        release: () => respond(entry, 200, { note }),
      };
      if (server.holdSuccessResponse) enqueuePending(entry);
      else entry.release();
      return;
    }

    respond(null, 404, { error: `unhandled ${method} ${pathName}` });
  });
}

let useNotes;
let startNotes;
let noteStillPresent;
let notesClearEpoch;
let ApiError;
let socket;

before(async () => {
  const win = Object.assign(new EventTarget(), {
    location: { protocol: "http:", host: "localhost", origin: "http://localhost" },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible", cookie: "" });
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.WebSocket = FakeWebSocket;
  globalThis.fetch = fakeFetch;

  ({ useNotes, startNotes, noteStillPresent, notesClearEpoch } = await import("../src/features/notes/store.ts"));
  ({ ApiError } = await import("../src/api/client.ts"));

  startNotes();
  socket = (await import("../src/api/socket.ts")).socket;
  socket.start();
  ws = FakeWebSocket.instances.at(-1);
  ws.readyState = FakeWebSocket.OPEN;
  ws.onopen?.();
  await flush();
  assert.ok(ws, "initial notes load completed");
});

beforeEach(async () => {
  // Drain any requests a failing previous test might have left behind.
  for (const entry of [...server.pending]) entry.release();
  await flush();
  server.notes.clear();
  server.requests.length = 0;
  server.clock = baseTimestamp;
  server.holdSuccessResponse = false;
  server.holdConflictResponse = false;
  server.holdCreateResponse = false;
  server.holdGets = false;
  testEnv.toasts.length = 0;
  useNotes.setState({ items: [], loaded: false });
  await useNotes.getState().load();
});

after(async () => {
  for (const entry of [...server.pending]) entry.release();
  await flush();
  socket?.stop();
  delete globalThis.fetch;
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.WebSocket;
  delete globalThis.__notesStoreTestEnv;
});

function seedNote(overrides = {}) {
  const note = {
    id: nextNoteId(),
    sessionId: "session-a",
    title: "清单",
    content: "baseline",
    color: "amber",
    createdAt: baseTimestamp,
    updatedAt: baseTimestamp,
    ...overrides,
  };
  server.notes.set(note.id, note);
  return note;
}

const cachedNote = (id) => useNotes.getState().items.find((n) => n.id === id);
const pendingOf = (kind) => server.pending.filter((entry) => entry.kind === kind);

/** Simulate another client writing on the runner: server write + WS event (and its GET). */
function remoteWrite(id, content) {
  const prev = server.notes.get(id);
  const note = { ...prev, content, updatedAt: server.tick() };
  server.notes.set(id, note);
  broadcastNotes({ action: "update", note });
  return note;
}

async function loadInitial(note) {
  const seeded = seedNote(note);
  await useNotes.getState().load();
  await flush();
  return seeded;
}

test("store: a late 200 save response cannot overwrite a newer WS version or invalidate an in-flight load", async () => {
  const initial = await loadInitial({ content: "baseline" });
  const noteId = initial.id;
  assert.equal(cachedNote(noteId).updatedAt, initial.updatedAt);

  // 1. Save writes `first-save` on the server, broadcasts over WS, but its HTTP 200 is held.
  server.holdSuccessResponse = true;
  const save = useNotes.getState().update(noteId, { content: "first-save", baseUpdatedAt: baseTimestamp });
  const [held200] = pendingOf("update-200");
  assert.ok(held200, "save reached server and its 200 response is held");
  await flush();
  assert.equal(cachedNote(noteId).content, "first-save", "save's own WS refresh may cache the intermediate version");

  // 2. Another client writes `newer-remote`; WS refresh brings the store to that newer version.
  const remote = remoteWrite(noteId, "newer-remote");
  await flush();
  assert.equal(cachedNote(noteId).content, "newer-remote");
  assert.equal(cachedNote(noteId).updatedAt, remote.updatedAt);

  // 3. Start a GET whose snapshot includes another server-side note not in the store yet.
  //    It captures the current loadRequest/stateEpoch before the stale 200 arrives.
  const extraId = nextNoteId();
  server.notes.set(extraId, { ...initial, id: extraId, content: "other-new-note", updatedAt: remote.updatedAt + 5 });
  server.holdGets = true;
  const inFlightLoad = useNotes.getState().load();
  assert.equal(pendingOf("get").length, 1);
  const [heldGet] = pendingOf("get");

  // 4. Release the old HTTP 200.
  held200.release();
  await save;
  await flush();

  assert.equal(cachedNote(noteId).content, "newer-remote", "store keeps the newer remote content");
  assert.equal(cachedNote(noteId).updatedAt, remote.updatedAt);
  assert.equal(cachedNote(extraId), undefined, "the held GET has not resolved yet");
  assert.equal(pendingOf("get").length, 1, "stale 200 neither bumped loadRequest nor fired a competing reload");

  // 5. Releasing the pre-existing GET proves stateEpoch was NOT bumped by the stale 200:
  //    otherwise this response would be discarded and `other-new-note` would never appear.
  heldGet.release();
  await inFlightLoad;
  await flush();
  assert.equal(cachedNote(extraId)?.content, "other-new-note", "in-flight GET still applies (stateEpoch unchanged)");
  assert.equal(cachedNote(noteId).content, "newer-remote");
  assert.equal(pendingOf("get").length, 0);
});

test("store: a fresh 200 save commits immediately and reloads so an older in-flight GET cannot undo it", async () => {
  const initial = await loadInitial({ content: "baseline" });
  const noteId = initial.id;
  assert.equal(initial.content, "baseline");

  // An older GET is already in flight carrying the pre-save list.
  server.holdGets = true;
  const olderLoad = useNotes.getState().load();
  const [olderGet] = pendingOf("get");
  assert.equal(olderGet.snapshot[0].content, "baseline");

  // Save succeeds without delaying the 200; server broadcasts WS too (which starts another GET).
  const saved = await useNotes.getState().update(noteId, { content: "saved-local", baseUpdatedAt: initial.updatedAt });
  await flush();

  assert.equal(saved.content, "saved-local");
  assert.equal(cachedNote(noteId).content, "saved-local", "committed from HTTP 200 without waiting for GET");
  // WS-triggered GET + explicit post-commit resync GET must be in flight (or already queued).
  assert.ok(pendingOf("get").length >= 2, "fresh response triggers an immediate follow-up load to resync");

  // The pre-save GET arrives late and must not roll the note back to baseline.
  olderGet.release();
  await olderLoad;
  await flush();
  assert.equal(cachedNote(noteId).content, "saved-local", "pre-save in-flight GET cannot undo a committed save");

  // Remaining follow-up GETs resolve with current server state.
  for (const get of [...pendingOf("get")]) get.respondWithServerNow();
  await flush();
  assert.equal(cachedNote(noteId).content, "saved-local");
  assert.equal(server.list().find((n) => n.id === noteId).content, "saved-local");
});

test("store: a late 409 snapshot older than the cached note is ignored, still throws, and keeps in-flight loads", async () => {
  const initial = await loadInitial({ content: "baseline" });
  const noteId = initial.id;

  // Another client moves server note to snapshot V2; the local edit still holds baseline V1.
  const snapshotV2 = { ...initial, content: "superseded-conflict-snapshot", updatedAt: server.tick() };
  server.notes.set(noteId, snapshotV2);
  await useNotes.getState().load();
  await flush();
  assert.equal(cachedNote(noteId).updatedAt, snapshotV2.updatedAt);

  // Saving from stale baseline V1 produces a 409 carrying V2, held in the network.
  server.holdConflictResponse = true;
  const conflictPromise = useNotes.getState().update(noteId, {
    content: "local-draft",
    baseUpdatedAt: initial.updatedAt,
  });
  // Attach rejection handler immediately so holding the response never creates an unhandled rejection.
  const outcome = conflictPromise.then(() => null, (err) => err);
  const [held409] = pendingOf("update-409");
  assert.ok(held409, "409 response is held");
  assert.equal(held409.note.content, "superseded-conflict-snapshot");

  // Before the 409 arrives, a newer V3 lands via WS and the store caches V3.
  const newer = remoteWrite(noteId, "newer-after-409-snapshot");
  await flush();
  assert.equal(cachedNote(noteId).content, "newer-after-409-snapshot");

  // Also start an in-flight GET with data not yet cached, to detect an epoch bump from the stale 409.
  const extraId = nextNoteId();
  server.notes.set(extraId, { ...initial, id: extraId, content: "other-after-409", updatedAt: newer.updatedAt + 5 });
  server.holdGets = true;
  const inFlightLoad = useNotes.getState().load();
  const heldGetsBefore409 = pendingOf("get");
  assert.equal(heldGetsBefore409.length, 1);

  // Release the delayed 409.
  held409.release();
  const err = await outcome;
  await flush();

  assert.ok(err instanceof ApiError, "real ApiError instance is preserved");
  assert.equal(err.status, 409, "409 still throws so the editor keeps its draft and opens conflict UI");
  assert.equal(cachedNote(noteId).content, "newer-after-409-snapshot", "delayed 409 snapshot does not roll back the list");
  assert.equal(cachedNote(noteId).updatedAt, newer.updatedAt);
  assert.equal(pendingOf("get").length, 1, "stale 409 neither incremented epoch nor started a competing reload");

  // Pre-existing GET still applies (stateEpoch unchanged).
  heldGetsBefore409[0].release();
  await inFlightLoad;
  await flush();
  assert.equal(cachedNote(extraId)?.content, "other-after-409");
  assert.equal(cachedNote(noteId).content, "newer-after-409-snapshot");
});

test("store: a current 409 refreshes the cached note for reload and still rejects", async () => {
  const initial = await loadInitial({ content: "baseline" });
  const noteId = initial.id;

  // Server changed, but this client has not received/applied a WS refresh yet: cache still holds V1.
  server.holdGets = true; // hold the WS-triggered GET so cache still has V1 when 409 arrives
  const remoteVersion = remoteWrite(noteId, "remote-change-before-409");
  await flush();
  assert.equal(cachedNote(noteId).content, "baseline", "WS-triggered GET is held; cache still has baseline");

  const err = await useNotes.getState()
    .update(noteId, { content: "local-draft", baseUpdatedAt: initial.updatedAt })
    .then(() => null, (e) => e);
  await flush();

  assert.ok(err instanceof ApiError);
  assert.equal(err.status, 409);
  assert.equal(cachedNote(noteId).content, "remote-change-before-409", "409 snapshot updates store so reload shows latest");
  assert.equal(cachedNote(noteId).updatedAt, remoteVersion.updatedAt);
  assert.ok(pendingOf("get").length >= 1, "fresh 409 also schedules a resync load");

  for (const get of [...pendingOf("get")]) get.respondWithServerNow();
  await flush();
  assert.equal(cachedNote(noteId).content, "remote-change-before-409");
});

test("store: a delayed create response cannot overwrite a newer version of the same note id", async () => {
  server.holdCreateResponse = true;
  const createPromise = useNotes.getState().create({ content: "create-original" });
  const [heldCreate] = pendingOf("create-200");
  assert.ok(heldCreate, "create response is held");
  await flush();

  // Server-side note already advanced past the create snapshot and WS loaded it into the store.
  const createdId = heldCreate.note.id;
  assert.equal(cachedNote(createdId)?.content, "create-original");
  const remote = remoteWrite(createdId, "remote-after-create");
  await flush();
  assert.equal(cachedNote(createdId).updatedAt, remote.updatedAt);
  assert.equal(cachedNote(createdId).content, "remote-after-create");

  // Hold the follow-up GET so we can assert the create response itself did not write back
  // stale data (and only then let the unconditional resync complete).
  server.holdGets = true;
  heldCreate.release();
  await createPromise;
  await flush();

  assert.equal(pendingOf("get").length, 1, "create still schedules its follow-up load");
  assert.equal(cachedNote(createdId).content, "remote-after-create", "stale create response must not write back before follow-up GET");
  assert.equal(cachedNote(createdId).updatedAt, remote.updatedAt);

  pendingOf("get")[0].respondWithServerNow();
  await flush();
  assert.equal(cachedNote(createdId).content, "remote-after-create");
  assert.equal(cachedNote(createdId).updatedAt, remote.updatedAt);
});

test("store: an unrelated clear during a successful save still keeps the saved note present at current epoch", async () => {
  const initial = await loadInitial({ content: "baseline-before-clear" });
  const noteId = initial.id;
  const other = seedNote({ sessionId: "session-b", content: "other-session-note" });
  await useNotes.getState().load();

  // Hold WS-triggered GETs so the list only refreshes when store.update itself resyncs.
  server.holdGets = true;
  server.holdSuccessResponse = true;
  const savePromise = useNotes.getState().update(noteId, {
    content: "saved-despite-other-clear",
    baseUpdatedAt: initial.updatedAt,
  });
  await flush();
  const [held] = pendingOf("update-200");
  assert.ok(held, "save 200 response is held");
  const clearAtSave = notesClearEpoch();

  // Runner clears a *different* session's notes while our update HTTP response is delayed:
  // notes.py clear(session_ids) only broadcasts { action: "clear" } without ids or session scope.
  server.notes.delete(other.id);
  broadcastNotes({ action: "clear" });
  await flush();

  assert.equal(cachedNote(noteId)?.content, "baseline-before-clear", "held WS GETs leave cached content stale before 200 arrives");
  assert.notEqual(notesClearEpoch(), clearAtSave, "clear bumped the global clearEpoch");
  assert.equal(noteStillPresent(noteId, clearAtSave), false, "stale clear epoch captured at click no longer matches");

  // Allow update()'s own resync GET to complete while the two older WS GETs stay in flight.
  server.holdGets = false;
  assert.equal(pendingOf("get").length >= 1, true, "WS-triggered GETs are still in flight");
  held.release();
  await savePromise;
  await flush();

  assert.equal(pendingOf("get").length >= 1, true, "older WS GETs remain pending across update resolution");
  assert.equal(cachedNote(noteId)?.content, "saved-despite-other-clear");
  assert.equal(cachedNote(noteId).updatedAt, held.note.updatedAt);
  assert.equal(
    noteStillPresent(noteId, notesClearEpoch()),
    true,
    "at the current epoch the saved note is present, so the editor closes instead of showing a false remote-update banner",
  );
  assert.equal(
    server.requests.filter((r) => r.method === "POST" && r.path === `/api/notes/${noteId}/update`).length,
    1,
    "no duplicate save request is sent",
  );

  // Superseded older WS GETs arriving afterwards must not roll back the refreshed list.
  for (const get of [...pendingOf("get")]) get.release();
  await flush();
  assert.equal(cachedNote(noteId)?.content, "saved-despite-other-clear");
});

test("store: a clear that deleted the note keeps a delayed 200 from resurrecting it", async () => {
  const initial = await loadInitial({ content: "doomed-note" });
  const noteId = initial.id;

  server.holdGets = true;
  server.holdSuccessResponse = true;
  const savePromise = useNotes.getState().update(noteId, {
    content: "save-before-clear",
    baseUpdatedAt: initial.updatedAt,
  });
  await flush();
  const [held] = pendingOf("update-200");
  assert.ok(held, "save 200 response is held");
  const clearAtSave = notesClearEpoch();

  // Clear removes this note on the server before the delayed 200 reaches the client.
  server.notes.delete(noteId);
  broadcastNotes({ action: "clear" });
  await flush();

  assert.notEqual(notesClearEpoch(), clearAtSave, "clear bumped clearEpoch");
  assert.ok(cachedNote(noteId), "held WS GETs still show the note until a post-200 resync completes");

  server.holdGets = false;
  held.release();
  await savePromise;
  await flush();

  assert.equal(cachedNote(noteId), undefined, "update resync removes the deleted note before resolving");
  assert.equal(noteStillPresent(noteId, notesClearEpoch()), false, "caller keeps the orphan draft instead of closing as saved");

  for (const get of [...pendingOf("get")]) get.release();
  await flush();
  assert.equal(cachedNote(noteId), undefined, "late older GET snapshots never resurrect the cleared note");
});
