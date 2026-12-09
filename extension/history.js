import { changeAppearanceLibrary, upgradeAppearance } from "./appearance-presets.js";
import { readLayout } from "./customization.js";
import { changeLayoutLibrary, detachLegacyLayouts, migrateLayouts } from "./layout-presets.js";

let appearanceChannel;
let layoutChannel;

export function appearanceUpdates() {
  return appearanceChannel ??= new BroadcastChannel("work-and-away-appearance");
}

export function layoutUpdates() {
  return layoutChannel ??= new BroadcastChannel("work-and-away-layout");
}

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
  const store = db.transaction("tracking").objectStore("tracking");
  const [appearance, preferences] = await Promise.all([
    requestResult(store.get("appearance")), requestResult(store.get("preferences")),
  ]);
  return upgradeAppearance(appearance, preferences?.theme);
}

async function updatePersonalization(scheme, change) {
  const db = await database();
  const transaction = db.transaction("tracking", "readwrite");
  const saved = transactionDone(transaction);
  const store = transaction.objectStore("tracking");
  const current = store.get("appearance");
  const preferences = store.get("preferences");
  const layoutRecord = store.get("layouts");
  let failure;
  let result;
  layoutRecord.onsuccess = () => {
    try {
      let appearance = upgradeAppearance(current.result, preferences.result?.theme);
      let layouts = layoutRecord.result;
      if (!layouts) {
        layouts = migrateLayouts(appearance, scheme);
        store.put(layouts, "layouts");
        const detached = detachLegacyLayouts(appearance);
        if (appearance !== detached) store.put(detached, "appearance");
        appearance = detached;
      }
      result = { appearance, layouts };
      change?.(store, result);
    } catch (error) {
      failure = error;
      transaction.abort();
    }
  };
  await saved.catch(error => { throw failure ?? error; });
  return result;
}

export function readPersonalization(scheme) {
  return updatePersonalization(scheme);
}

export async function readLayouts(scheme) {
  const db = await database();
  const existing = await requestResult(db.transaction("tracking").objectStore("tracking").get("layouts"));
  if (!existing) return (await readPersonalization(scheme)).layouts;
  const presets = existing.presets.map(preset => ({ ...preset, layout: readLayout(preset.layout) }));
  return { ...existing, presets };
}

export async function changeAppearance(action, scheme) {
  await updatePersonalization(scheme, (store, { appearance }) =>
    store.put(changeAppearanceLibrary(appearance, action), "appearance"));
  appearanceUpdates().postMessage(null);
}

export async function changeLayout(action, scheme) {
  await updatePersonalization(scheme, (store, { layouts }) =>
    store.put(changeLayoutLibrary(layouts, action), "layouts"));
  layoutUpdates().postMessage(null);
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}

function writeCheckpoint(tracker, sessions, { state, changes }) {
  tracker.put(state, "state");
  for (const session of changes) {
    if (session.end > session.start) sessions.put(session);
    else sessions.delete([session.day, session.id]);
  }
}

function writePersonalization(tracker, { appearance, layouts }) {
  tracker.put(appearance, "appearance");
  tracker.put(layouts, "layouts");
}

function notifyPersonalization() {
  appearanceUpdates().postMessage(null);
  layoutUpdates().postMessage(null);
}

export async function saveTracking({ state, changes, edits = [] }, preferences, personalization) {
  const db = await database();
  const stores = ["sessions", "tracking"];
  if (edits.length) stores.push("edits");
  const transaction = db.transaction(stores, "readwrite");
  const saved = transactionDone(transaction);
  const sessions = transaction.objectStore("sessions");
  const tracker = transaction.objectStore("tracking");
  writeCheckpoint(tracker, sessions, { state, changes });
  if (preferences) tracker.put(preferences, "preferences");
  if (personalization) writePersonalization(tracker, personalization);
  if (edits.length) {
    const entries = transaction.objectStore("edits");
    for (const entry of edits) entries.put(entry);
  }
  await saved;
  if (personalization) notifyPersonalization();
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

export async function readNotes() {
  const db = await database();
  return (await requestResult(db.transaction("tracking").objectStore("tracking").get("daily-notes"))) ?? [];
}

export async function saveNotes(notes) {
  const db = await database();
  const transaction = db.transaction("tracking", "readwrite");
  const saved = transactionDone(transaction);
  transaction.objectStore("tracking").put(notes, "daily-notes");
  await saved;
}

export async function saveEdits(entries) {
  const db = await database();
  const transaction = db.transaction("edits", "readwrite");
  const saved = transactionDone(transaction);
  const store = transaction.objectStore("edits");
  for (const entry of entries) store.put(entry);
  await saved;
}

export async function mergeHistory(incoming, liveIds, edits, preferences, notes, { syncDevice, checkpoint, personalization } = {}) {
  const db = await database();
  const transaction = db.transaction(["sessions", "edits", "tracking"], "readwrite");
  const done = transactionDone(transaction);
  const store = transaction.objectStore("sessions");
  const tracker = transaction.objectStore("tracking");
  if (checkpoint) writeCheckpoint(tracker, store, checkpoint);
  const request = store.getAll();
  const editStore = transaction.objectStore("edits");
  for (const entry of edits) editStore.put(entry);
  if (preferences) tracker.put(preferences, "preferences");
  if (notes) tracker.put(notes, "daily-notes");
  if (personalization) writePersonalization(tracker, personalization);
  let added = 0;
  let extended = 0;

  request.onsuccess = () => {
    const key = session => `${session.day}/${session.id}`;
    const existing = new Map(request.result.map(session => [key(session), session]));
    if (syncDevice) {
      const fromDevice = new Set(incoming.map(key));
      for (const row of request.result) {
        if (row.syncSource === syncDevice && !fromDevice.has(key(row))) store.delete([row.day, row.id]);
      }
    }
    for (const session of incoming) {
      const id = key(session);
      const saved = existing.get(id);
      if (!saved) {
        store.put(session);
        existing.set(id, session);
        added += 1;
      } else if (syncDevice && saved.syncSource === syncDevice) {
        // Old snapshots can contain work that was later shortened by idle detection.
        if (JSON.stringify(saved) !== JSON.stringify(session)) {
          store.put(session);
          existing.set(id, session);
          extended += 1;
        }
      } else if (!syncDevice && !liveIds.has(session.id) && saved.site === session.site
        && saved.start === session.start && canExtend(saved, session)) {
        const updated = saved.tabTitle ? { ...session, tabTitle: saved.tabTitle } : session;
        store.put(updated);
        existing.set(id, updated);
        extended += 1;
      }
    }
  };

  await done;
  if (personalization) notifyPersonalization();
  return { added, extended };
}

function canExtend(saved, incoming) {
  const oldKind = saved.kind ?? "work";
  const newKind = incoming.kind ?? "work";
  if (oldKind === "pause" && newKind === "idle") return incoming.end >= saved.end;
  return oldKind === newKind && incoming.end > saved.end;
}
