import { allEdits, allSessions, mergeHistory, readAppearance, readTracker, saveEdit, saveTracking, sessionsForRange } from "./history.js";
import { advance, canContinue, INPUT_IDLE_SECONDS, isDay, localDay, phaseOf, readTabTitle } from "./tracking.js";
import { changePreferences, isExcluded, readCategoryRules, readPreferences } from "./preferences.js";
import { makeBackup, readBackup } from "./backup.js";
import { backupDueAt, trackingWindow, weekStart } from "./schedule.js";
import { editConflict, mergeEdits, readEdit, readOrigin, visibleSessions } from "./sessions.js";
import { makeSettingsFile, readSettingsFile } from "./settings-file.js";

const HEARTBEAT = "save-session";
const SCHEDULE_BOUNDARY = "tracking-hours";
let pending = Promise.resolve();
let browserId;
let previous;
let preferences = readPreferences();
let badgeDue;
let boundaryAt;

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
  const tabTitle = tab.status === "loading" || tab.pendingUrl ? undefined : tab.title;
  return { status: "tracking", site: url.hostname.replace(/\.$/, ""), tabTitle };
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

function trackingStatus(front, idle, settings, open) {
  if (settings.paused) return "manual";
  if (!open) return "scheduled";
  if (front.status === "unfocused") return "unfocused";
  if (idle !== "active") return idle;
  if (front.site && isExcluded(front.site, settings.excluded)) return "excluded";
  return front.status;
}

async function transition(observation, prior, settings) {
  const { at, front, idle, idleEvent } = observation;
  const { open } = trackingWindow(at, settings.schedule, settings.overrideUntil);
  const status = trackingStatus(front, idleEvent ?? idle, settings, open);
  const current = { at, site: front.site, status, pauseMinutes: settings.idleMinutes };
  if (settings.showTabTitles && status === "tracking") current.tabTitle = readTabTitle(front.tabTitle);
  let earlier = [];
  if (settings.schedule && prior?.browserId === browserId && (prior.visit || prior.quiet) && prior.checkedAt <= at) {
    const window = trackingWindow(prior.checkedAt, settings.schedule, settings.overrideUntil);
    if (window.open && window.until <= at) {
      const closed = advance(prior, { at: window.until, status: "scheduled" }, browserId);
      prior = closed.state;
      earlier = closed.changes;
    }
  }
  if (status === "idle" && prior?.visit && canContinue(prior, browserId, at)) {
    current.quietSince = await lastInputTime(observation, prior.checkedAt);
  }
  const update = advance(prior, current, browserId);
  return { state: update.state, changes: [...earlier, ...update.changes] };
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
  await updateIndicators(observation.at);
}

async function updateIndicators(at) {
  const dueAt = backupDueAt(preferences.backupReminder);
  const due = dueAt !== null && at >= dueAt;
  if (chrome.action?.setBadgeText && badgeDue !== due) {
    await chrome.action.setBadgeText({ text: due ? "!" : "" });
    badgeDue = due;
  }

  const window = trackingWindow(at, preferences.schedule, preferences.overrideUntil);
  const boundary = window.open ? window.until : window.nextStart;
  const next = preferences.paused || !Number.isFinite(boundary) ? null : boundary;
  if (next === boundaryAt) return;
  if (next) await chrome.alarms.create(SCHEDULE_BOUNDARY, { when: next });
  else if (preferences.schedule || boundaryAt !== undefined) await chrome.alarms.clear?.(SCHEDULE_BOUNDARY);
  boundaryAt = next;
}

function refresh(signal) {
  return withObservation(signal, checkpoint);
}

function currentStatus(observation) {
  const { at } = observation;
  const window = trackingWindow(at, preferences.schedule, preferences.overrideUntil);
  return {
    status: previous.status,
    site: previous.quiet?.site ?? observation.front.site,
    breakStarted: previous.quiet?.start,
    pauseUntil: previous.quiet?.until,
    observedAt: at,
    nextStart: window.nextStart,
    backupNextAt: backupDueAt(preferences.backupReminder),
    preferences,
  };
}

async function goalProgress(at, edits, from, to, sessions) {
  if (!preferences.dailyGoal && !preferences.weeklyGoal) return null;
  const today = localDay(at);
  const monday = preferences.weeklyGoal ? weekStart(today) : today;
  const rows = from <= monday && to >= today ? sessions
    : visibleSessions(await sessionsForRange(monday, today), edits, monday, today);
  let daily = 0;
  let weekly = 0;
  for (const row of rows) {
    if (row.day < monday || row.day > today || phaseOf(row) !== "work") continue;
    const elapsed = row.end - row.start;
    weekly += elapsed;
    if (row.day === today) daily += elapsed;
  }
  return { daily, weekly };
}

function report(from, to) {
  return withObservation(undefined, async observation => {
    await checkpoint(observation);
    const [raw, edits] = await Promise.all([sessionsForRange(from, to), allEdits()]);
    const sessions = visibleSessions(raw, edits, from, to);
    return {
      ...currentStatus(observation),
      sessions,
      goals: await goalProgress(observation.at, edits, from, to, sessions),
    };
  });
}

async function storePreferences(observation, updated, appearance) {
  const before = await transition(observation, previous, preferences);
  const after = await transition(observation, before.state, updated);
  await saveTracking({ state: after.state, changes: [...before.changes, ...after.changes] }, updated, appearance);
  preferences = updated;
  previous = after.state;
  await updateIndicators(observation.at);
  return currentStatus(observation);
}

function changeSession(message) {
  return withObservation(undefined, async observation => {
    await checkpoint(observation);
    const { at } = observation;
    const edits = await allEdits();
    const current = edits.find(entry => entry.id === message.id && !entry.deleted);
    if (message.id && (!current || current.updatedAt !== message.revision)) {
      throw new Error("This entry changed. Close the editor and open it again.");
    }
    const updatedAt = Math.max(at, (current?.updatedAt ?? 0) + 1);
    if (message.type === "remove-entry") {
      if (!current) throw new Error("This entry was already removed.");
      await saveEdit({ id: current.id, updatedAt, deleted: true });
      return {};
    }
    let origin = current?.origin;
    let source = current;
    if (!current && message.origin) {
      origin = readOrigin(message.origin);
      const raw = await sessionsForRange(origin.day, origin.day);
      const rows = visibleSessions(raw, edits, origin.day, origin.day);
      source = rows.find(row => row.id === origin.id && row.entryStart === undefined
        && row.start <= origin.start && row.end >= origin.end);
      if (!source) {
        throw new Error("This session changed. Close the editor and open it again.");
      }
    }
    const entry = readEdit({
      ...message.entry, id: current?.id ?? crypto.randomUUID(), origin, updatedAt, deleted: false, tabTitle: source?.tabTitle,
    });
    if (entry.site !== source?.site) delete entry.tabTitle;
    if (entry.end > at) throw new Error("Choose an end time in the past.");
    if (editConflict(entry, edits)) throw new Error("This time overlaps another manual entry. Edit that entry or choose a different time.");
    await saveEdit(entry);
    return {};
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
      return withObservation(undefined, observation =>
        storePreferences(observation, changePreferences(preferences, message.patch ?? {}, observation.at)));
    case "export-settings":
      return enqueue(async () => {
        await initialize();
        return { settings: await makeSettingsFile(preferences, await readAppearance()) };
      });
    case "import-settings":
      return withObservation(undefined, async observation => {
        const adopted = await readSettingsFile(message.settings, observation.at, preferences.paused);
        return storePreferences(observation, adopted.preferences, adopted.appearance);
      });
    case "status":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        return currentStatus(observation);
      });
    case "save-entry":
    case "remove-entry":
      return changeSession(message);
    case "backup":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        const [sessions, edits] = await Promise.all([allSessions(), allEdits()]);
        return { backup: makeBackup(sessions, edits, preferences.categories) };
      });
    case "backup-started":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        if (preferences.backupReminder) {
          const backupReminder = { ...preferences.backupReminder, since: localDay(observation.at) };
          const updated = { ...preferences, backupReminder };
          await saveTracking({ state: previous, changes: [] }, updated);
          preferences = updated;
          await updateIndicators(observation.at);
        }
        return currentStatus(observation);
      });
    case "restore": {
      const backup = readBackup(message.backup);
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        const liveIds = new Set([previous.visit?.id, previous.quiet?.id]);
        const edits = mergeEdits(await allEdits(), backup.edits);
        const categories = readCategoryRules([...backup.categories, ...preferences.categories]);
        const updated = { ...preferences, categories };
        const result = await mergeHistory(backup.sessions, liveIds, edits.changes, updated);
        preferences = updated;
        return { ...result, entries: edits.changes.length, skipped: edits.skipped };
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
  if (!tab.active) return;
  if (change.url) refresh();
  else if ((!browserId || preferences.showTabTitles) && (change.title !== undefined || change.status === "complete")) {
    withObservation(undefined, observation => {
      if (preferences.showTabTitles) return checkpoint(observation);
    });
  }
});
chrome.tabs.onRemoved.addListener(() => refresh());
chrome.tabs.onReplaced.addListener(() => refresh());
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === HEARTBEAT || alarm.name === SCHEDULE_BOUNDARY) refresh();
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
