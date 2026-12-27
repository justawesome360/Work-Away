import { changeAppearanceLibrary, upgradeAppearance } from "./appearance-presets.js";
import { readLayout } from "./customization.js";
import { databaseTransactions, requestResult, transactionDone } from "./indexed-db.js";
import { changeLayoutLibrary, detachLegacyLayouts, migrateLayouts } from "./layout-presets.js";
import { hasPrivateTiming, recordedSession } from "./tracking.js";

let appearanceChannel;
let layoutChannel;
let savedPrivateTracker;
const privateTrackerKey = "private-tracker";

export function appearanceUpdates() {
  return appearanceChannel ??= new BroadcastChannel("work-and-away-appearance");
}

export function layoutUpdates() {
  return layoutChannel ??= new BroadcastChannel("work-and-away-layout");
}

const startTransaction = databaseTransactions("five-minute-web-timer", 2, (database, oldVersion) => {
  if (oldVersion < 1) {
    const sessions = database.createObjectStore("sessions", { keyPath: ["day", "id"] });
    sessions.createIndex("byDay", "day");
    database.createObjectStore("tracking");
  }
  database.createObjectStore("edits", { keyPath: "id" });
});

export async function readTracker() {
  const transaction = await startTransaction("tracking");
  const store = transaction.objectStore("tracking");
  const [state, preferences] = await Promise.all([
    requestResult(store.get("state")), requestResult(store.get("preferences")),
  ]);
  if (state?.privateCheckpoint) {
    const snapshots = (await chrome.storage.session.get(privateTrackerKey))[privateTrackerKey];
    savedPrivateTracker = [snapshots?.current, snapshots?.previous].find(snapshot => snapshot?.id === state.privateCheckpoint);
    return { state: savedPrivateTracker?.state ?? (state.offlineClock ? { offlineClock: state.offlineClock } : undefined), preferences };
  }
  return { state, preferences };
}

export async function readAppearance() {
  const transaction = await startTransaction("tracking");
  const store = transaction.objectStore("tracking");
  const [appearance, preferences] = await Promise.all([
    requestResult(store.get("appearance")), requestResult(store.get("preferences")),
  ]);
  return upgradeAppearance(appearance, preferences?.theme);
}

async function updatePersonalization(scheme, change) {
  const transaction = await startTransaction("tracking", "readwrite");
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
  const transaction = await startTransaction("tracking");
  const existing = await requestResult(transaction.objectStore("tracking").get("layouts"));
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

async function prepareTracker(state) {
  if (!hasPrivateTiming(state)) return { state };
  // Keep live timing through worker restarts without putting exact times on disk.
  // The prior snapshot remains usable if the IndexedDB commit is interrupted.
  const snapshot = { id: crypto.randomUUID(), state };
  await chrome.storage.session.set({ [privateTrackerKey]: { current: snapshot, previous: savedPrivateTracker ?? null } });
  return { snapshot, state: { privateCheckpoint: snapshot.id, ...(state.offlineClock ? { offlineClock: state.offlineClock } : {}) } };
}

function writeCheckpoint(tracker, sessions, state, changes) {
  tracker.put(state, "state");
  for (const session of changes) {
    if (session.end > session.start) sessions.put(recordedSession(session));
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
  const prepared = await prepareTracker(state);
  const stores = ["sessions", "tracking"];
  if (edits.length) stores.push("edits");
  const transaction = await startTransaction(stores, "readwrite");
  const saved = transactionDone(transaction);
  const sessions = transaction.objectStore("sessions");
  const tracker = transaction.objectStore("tracking");
  writeCheckpoint(tracker, sessions, prepared.state, changes);
  if (preferences) tracker.put(preferences, "preferences");
  if (personalization) writePersonalization(tracker, personalization);
  if (edits.length) {
    const entries = transaction.objectStore("edits");
    for (const entry of edits) entries.put(entry);
  }
  await saved;
  savedPrivateTracker = prepared.snapshot;
  if (personalization) notifyPersonalization();
}

export async function sessionsForRange(from, to) {
  const transaction = await startTransaction("sessions");
  const byDay = transaction.objectStore("sessions").index("byDay");
  const range = from === to ? from : IDBKeyRange.bound(from, to);
  const sessions = await requestResult(byDay.getAll(range));
  return sessions.sort((a, b) => a.start - b.start);
}

export async function allSessions() {
  const transaction = await startTransaction("sessions");
  return requestResult(transaction.objectStore("sessions").getAll());
}

export async function allEdits() {
  const transaction = await startTransaction("edits");
  return requestResult(transaction.objectStore("edits").getAll());
}

export async function readNotes() {
  const transaction = await startTransaction("tracking");
  return (await requestResult(transaction.objectStore("tracking").get("daily-notes"))) ?? [];
}

export async function saveNotes(notes) {
  const transaction = await startTransaction("tracking", "readwrite");
  const saved = transactionDone(transaction);
  transaction.objectStore("tracking").put(notes, "daily-notes");
  await saved;
}

export async function saveEdits(entries) {
  const transaction = await startTransaction("edits", "readwrite");
  const saved = transactionDone(transaction);
  const store = transaction.objectStore("edits");
  for (const entry of entries) store.put(entry);
  await saved;
}

export async function savePrivacyHistory(plan, state) {
  const prepared = state && await prepareTracker(state);
  const transaction = await startTransaction(["sessions", "edits", "tracking"], "readwrite");
  const done = transactionDone(transaction);
  const sessions = transaction.objectStore("sessions");
  const edits = transaction.objectStore("edits");
  const tracker = transaction.objectStore("tracking");
  for (const row of plan.removed) sessions.delete([row.day, row.id]);
  for (const row of plan.added) sessions.put(row);
  for (const row of plan.edits) edits.put(row);
  if (prepared) tracker.put(prepared.state, "state");
  const imported = plan.removed.filter(row => row.syncSource).map(row => row.id);
  if (imported.length) {
    const request = tracker.get("privacy-removed-sync-ids");
    request.onsuccess = () => tracker.put([...new Set([...(request.result ?? []), ...imported])], "privacy-removed-sync-ids");
  }
  await done;
  if (prepared) savedPrivateTracker = prepared.snapshot;
}

export async function mergeHistory(incoming, liveIds, edits, preferences, notes, { syncDevice, checkpoint, personalization } = {}) {
  const prepared = checkpoint && await prepareTracker(checkpoint.state);
  const transaction = await startTransaction(["sessions", "edits", "tracking"], "readwrite");
  const done = transactionDone(transaction);
  const store = transaction.objectStore("sessions");
  const tracker = transaction.objectStore("tracking");
  const suppressed = syncDevice && tracker.get("privacy-removed-sync-ids");
  if (prepared) writeCheckpoint(tracker, store, prepared.state, checkpoint.changes);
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
    const removed = new Set(suppressed?.result);
    for (const session of incoming) {
      if (removed.has(session.id)) continue;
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
  if (prepared) savedPrivateTracker = prepared.snapshot;
  if (personalization) notifyPersonalization();
  return { added, extended };
}

function canExtend(saved, incoming) {
  const oldKind = saved.kind ?? "work";
  const newKind = incoming.kind ?? "work";
  if (oldKind === "pause" && newKind === "idle") return incoming.end >= saved.end;
  return oldKind === newKind && incoming.end > saved.end;
}
