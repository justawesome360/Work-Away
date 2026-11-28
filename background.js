import { allSessions, mergeSessions, readTracker, saveTracking, sessionsForRange } from "./history.js";
import { advance, canContinue, isDay, localDay } from "./tracking.js";
import { changePreferences, isExcluded, readPreferences } from "./preferences.js";
import { makeBackup, readBackup } from "./backup.js";

const HEARTBEAT = "save-session";
const INPUT_IDLE_SECONDS = 15;
let pending = Promise.resolve();
let browserId;
let previous;
let preferences = readPreferences();

function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch(error => console.error("Web timer:", error));
  return result;
}

async function initialize() {
  if (browserId) return;
  const saved = await chrome.storage.session.get("browserId");
  const id = saved.browserId ?? crypto.randomUUID();
  if (!saved.browserId) await chrome.storage.session.set({ browserId: id });
  const restored = await readTracker();
  previous = restored.state;
  preferences = readPreferences(restored.preferences);
  chrome.idle.setDetectionInterval(INPUT_IDLE_SECONDS);
  if (!await chrome.alarms.get(HEARTBEAT)) {
    await chrome.alarms.create(HEARTBEAT, { periodInMinutes: 0.5 });
  }
  browserId = id;
}

async function foreground(windowId) {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return { status: "unfocused" };
  const window = windowId === undefined
    ? await chrome.windows.getLastFocused().catch(() => null)
    : await chrome.windows.get(windowId).catch(() => null);
  if (!window || (!window.focused && windowId === undefined)) return { status: "unfocused" };
  if (window.incognito) return { status: "private" };

  const [tab] = await chrome.tabs.query({ windowId: window.id, active: true });
  if (!tab?.url || tab.incognito) return { status: "browser-page" };
  const url = new URL(tab.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return { status: "browser-page" };
  return { status: "tracking", site: url.hostname.replace(/\.$/, "") };
}

async function lastInputTime(observation, checkedAt) {
  const { at, idle } = observation;
  if (idle !== "idle" || await chrome.idle.queryState(INPUT_IDLE_SECONDS) !== "idle") {
    return at - INPUT_IDLE_SECONDS * 1000;
  }

  // The browser announces quiet after 15 seconds. Probe the idle age so the
  // time before the announcement is moved from website time into Pause Work.
  const measuredAt = Date.now();
  let low = INPUT_IDLE_SECONDS;
  let high = Math.min(14_400, low + Math.ceil((measuredAt - checkedAt) / 1000) + 1);
  while (high - low > 1) {
    const probe = Math.floor((low + high) / 2);
    if (await chrome.idle.queryState(probe) === "idle") low = probe;
    else high = probe;
  }
  return Math.min(at, measuredAt - low * 1000);
}

function trackingStatus(front, idle, settings) {
  if (settings.paused) return "manual";
  if (front.status === "unfocused") return "unfocused";
  if (idle !== "active") return idle;
  if (front.site && isExcluded(front.site, settings.excluded)) return "excluded";
  return front.status;
}

async function transition(observation, prior, settings) {
  const { at, front, idle, idleEvent } = observation;
  const state = idleEvent ?? idle;
  const status = trackingStatus(front, state, settings);
  const current = { at, site: front.site, status, pauseMinutes: settings.idleMinutes };
  if (status === "idle" && prior?.visit && canContinue(prior, browserId, at)) {
    current.quietSince = await lastInputTime(observation, prior.checkedAt);
  }
  return advance(prior, current, browserId);
}

function withObservation({ windowId, idleEvent } = {}, task) {
  // Capture the window when the event arrives and serialize all writes in event order.
  const at = Date.now();
  const observed = Promise.all([foreground(windowId), chrome.idle.queryState(INPUT_IDLE_SECONDS)])
    .then(([front, idle]) => ({ front, idle }), error => ({ error }));
  return enqueue(async () => {
    await initialize();
    const { front, idle, error } = await observed;
    if (error) throw error;
    return task({ at, front, idle, idleEvent });
  });
}

async function checkpoint(observation) {
  const update = await transition(observation, previous, preferences);
  await saveTracking(update);
  previous = update.state;
}

function refresh(signal) {
  return withObservation(signal, checkpoint);
}

function report(from, to) {
  return withObservation(undefined, async observation => {
    await checkpoint(observation);
    return {
      sessions: await sessionsForRange(from, to),
      status: previous.status,
      site: previous.quiet?.site ?? observation.front.site,
      pauseUntil: previous.quiet?.until,
      preferences,
    };
  });
}

function savePreferences(patch) {
  return withObservation(undefined, async observation => {
    const updated = changePreferences(preferences, patch);
    const before = await transition(observation, previous, preferences);
    const after = await transition(observation, before.state, updated);
    await saveTracking({ state: after.state, changes: [...before.changes, ...after.changes] }, updated);
    preferences = updated;
    previous = after.state;
    return { preferences, status: previous.status };
  });
}

function handleMessage(message) {
  switch (message.type) {
    case "day": {
      const day = isDay(message.day) ? message.day : localDay();
      return report(day, day);
    }
    case "report": {
      const { from, to } = message;
      if (!isDay(from) || !isDay(to) || from > to) throw new Error("Choose a valid date range.");
      return report(from, to);
    }
    case "preferences":
      return savePreferences(message.patch ?? {});
    case "backup":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        return { backup: makeBackup(await allSessions()) };
      });
    case "restore": {
      const sessions = readBackup(message.backup);
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        const liveIds = new Set([previous.visit?.id, previous.quiet?.id]);
        return mergeSessions(sessions, liveIds);
      });
    }
    default:
      throw new Error("This timer action is unavailable.");
  }
}

chrome.idle.onStateChanged.addListener(idleEvent => refresh({ idleEvent }));
chrome.windows.onFocusChanged.addListener(windowId => refresh({ windowId }));
chrome.tabs.onActivated.addListener(() => refresh());
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.url && tab.active) refresh();
});
chrome.tabs.onRemoved.addListener(() => refresh());
chrome.tabs.onReplaced.addListener(() => refresh());
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === HEARTBEAT) refresh();
});
chrome.runtime.onStartup.addListener(() => refresh());
chrome.runtime.onInstalled.addListener(() => refresh());
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || typeof message?.type !== "string") return false;
  Promise.resolve().then(() => handleMessage(message)).then(
    data => respond({ ok: true, ...data }),
    error => respond({ ok: false, error: error.message || "Couldn’t read the timer." }),
  );
  return true;
});
