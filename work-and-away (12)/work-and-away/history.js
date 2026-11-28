import { readColors } from "./palette.js";

let connection;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function database() {
  if (!connection) {
    const request = indexedDB.open("five-minute-web-timer", 2);
    request.onupgradeneeded = event => {
      const db = request.result;
      if (event.oldVersion < 1) {
        const sessions = db.createObjectStore("sessions", { keyPath: ["day", "id"] });
        sessions.createIndex("byDay", "day");
        db.createObjectStore("tracking");
      }
      db.createObjectStore("edits", { keyPath: "id" });
    };
    connection = requestResult(request).catch(error => {
      connection = null;
      throw error;
    });
  }
  return connection;
}

export async function readTracker() {
  const db = await database();
  const store = db.transaction("tracking").objectStore("tracking");
  const [state, preferences] = await Promise.all([
    requestResult(store.get("state")), requestResult(store.get("preferences")),
  ]);
  return { state, preferences };
}

export async function readAppearance() {
  const db = await database();
  return requestResult(db.transaction("tracking").objectStore("tracking").get("appearance"));
}

export function popupOverrides(saved = {}) {
  if (saved.popupAppearance) return saved.popupAppearance;
  if (saved.popupBackground !== false) return {};
  // The old popup wallpaper opt-out still used the dashboard palette.
  const { accent, accent2, active, pause, idle } = saved;
  return { accent, accent2, active, pause, idle };
}

export function mergeAppearance(current = {}, patch) {
  // Save the resolved Active color before changing any colors in a legacy palette.
  const next = { ...current, active: readColors(current).active, ...patch };
  if (patch.popupAppearance || Object.hasOwn(patch, "popupSync")) {
    const popup = popupOverrides(current);
    next.popupAppearance = { ...popup, active: readColors(popup).active, ...patch.popupAppearance };
  }
  return next;
}

export async function saveAppearance(patch) {
  const db = await database();
  const transaction = db.transaction("tracking", "readwrite");
  const saved = transactionDone(transaction);
  const store = transaction.objectStore("tracking");
  const request = store.get("appearance");
  let appearance;
  request.onsuccess = () => {
    appearance = mergeAppearance(request.result, patch);
    store.put(appearance, "appearance");
  };
  await saved;
  return appearance;
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function saveTracking({ state, changes }, preferences, appearance) {
  const db = await database();
  const transaction = db.transaction(["sessions", "tracking"], "readwrite");
  const saved = transactionDone(transaction);
  const sessions = transaction.objectStore("sessions");
  for (const session of changes) {
    if (session.end > session.start) sessions.put(session);
    else sessions.delete([session.day, session.id]);
  }
  const tracker = transaction.objectStore("tracking");
  tracker.put(state, "state");
  if (preferences) tracker.put(preferences, "preferences");
  if (appearance) tracker.put(appearance, "appearance");
  await saved;
}

export async function sessionsForRange(from, to) {
  const db = await database();
  const byDay = db.transaction("sessions").objectStore("sessions").index("byDay");
  const range = from === to ? from : IDBKeyRange.bound(from, to);
  const sessions = await requestResult(byDay.getAll(range));
  return sessions.sort((a, b) => a.start - b.start);
}

export async function allSessions() {
  const db = await database();
  return requestResult(db.transaction("sessions").objectStore("sessions").getAll());
}

export async function allEdits() {
  const db = await database();
  return requestResult(db.transaction("edits").objectStore("edits").getAll());
}

export async function saveEdit(entry) {
  const db = await database();
  const transaction = db.transaction("edits", "readwrite");
  const saved = transactionDone(transaction);
  transaction.objectStore("edits").put(entry);
  await saved;
}

export async function mergeHistory(incoming, liveIds, edits, preferences) {
  const db = await database();
  const transaction = db.transaction(["sessions", "edits", "tracking"], "readwrite");
  const done = transactionDone(transaction);
  const store = transaction.objectStore("sessions");
  const request = store.getAll();
  const editStore = transaction.objectStore("edits");
  for (const entry of edits) editStore.put(entry);
  transaction.objectStore("tracking").put(preferences, "preferences");
  let added = 0;
  let extended = 0;

  request.onsuccess = () => {
    const key = session => `${session.day}/${session.id}`;
    const existing = new Map(request.result.map(session => [key(session), session]));
    for (const session of incoming) {
      const id = key(session);
      const saved = existing.get(id);
      if (!saved) {
        store.put(session);
        existing.set(id, session);
        added += 1;
      } else if (!liveIds.has(session.id) && saved.site === session.site
        && saved.start === session.start && canExtend(saved, session)) {
        const updated = saved.tabTitle ? { ...session, tabTitle: saved.tabTitle } : session;
        store.put(updated);
        existing.set(id, updated);
        extended += 1;
      }
    }
  };

  await done;
  return { added, extended };
}

function canExtend(saved, incoming) {
  const oldKind = saved.kind ?? "work";
  const newKind = incoming.kind ?? "work";
  if (oldKind === "pause" && newKind === "idle") return incoming.end >= saved.end;
  return oldKind === newKind && incoming.end > saved.end;
}
