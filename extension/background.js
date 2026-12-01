import { allEdits, allSessions, mergeHistory, readAppearance, readTracker, readNotes, saveEdits, saveNotes, saveTracking, sessionsForRange } from "./history.js";
import { advance, canContinue, INPUT_IDLE_SECONDS, isDay, localDay, phaseOf, readTabTitle } from "./tracking.js";
import { changePreferences, isExcluded, readCategoryRules, readPreferences } from "./preferences.js";
import { makeBackup, readBackup } from "./backup.js";
import { backupDueAt, trackingWindow, weekStart } from "./schedule.js";
import { editConflict, mergeEdits, readEdit, readOrigin, visibleSessions } from "./sessions.js";
import { makeSettingsFile, readSettingsFile } from "./settings-file.js";

import { breakTypeAt, labelsFor, matchesHost } from "./organize.js";
import { readDayNotes } from "./day-notes.js";
import { scopedGoalProgress } from "./scoped-goals.js";
import { FOCUS_ALARM, changeFocus, focusStatus, sendReminder, tickFocus } from "./focus-timer.js";
import {
  OFFLINE_ALARM, offlineEntries, offlineReminderDue, offlineReminderId, resetOfflineReminder,
  restoreOfflineClock, returnedToBrowser, startOfflineClock, syncOfflineReminder,
} from "./offline-clock.js";
import { desktopState, updateDesktop } from "./desktop-connection.js";
import { SYNC_ALARM, configureSync, exchangeHistory, recordSync, syncSetup, syncStatus } from "./sync.js";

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
  const legacyClock = previous?.offlineClock;
  const clock = restoreOfflineClock(legacyClock, restored.preferences?.offlineReminderMinutes);
  if (clock !== legacyClock) {
    previous = { ...previous, offlineClock: clock };
    await saveTracking({ state: previous, changes: [] });
  }
  preferences = readPreferences(restored.preferences);
  chrome.idle.setDetectionInterval(INPUT_IDLE_SECONDS);
  if (!await chrome.alarms.get(HEARTBEAT)) {
    await chrome.alarms.create(HEARTBEAT, { periodInMinutes: 0.5 });
  }
  browserId = id;
  const sync = await syncSetup();
  if (sync.auto && !await chrome.alarms.get(SYNC_ALARM)) await chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 15 });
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
  return { status: "tracking", site: url.hostname.replace(/\.$/, ""), path: url.pathname, tabTitle };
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

async function transition(observation, prior, settings, offlineClock) {
  const { at, idle, idleEvent, desktopApp } = observation;
  const front = settings.desktopEnabled && desktopApp && observation.front.status === "unfocused"
    ? { status: "tracking", site: "", app: desktopApp } : observation.front;
  const { open } = trackingWindow(at, settings.schedule, settings.overrideUntil);
  const status = offlineClock ? "offline-work" : trackingStatus(front, idleEvent ?? idle, settings, open);
  const current = { at, site: front.site, status, pauseMinutes: settings.idleMinutes, breakTiers: settings.breakTiers };
  const titlesAllowed = settings.showTabTitles && !settings.titlePrivacy.some(site => matchesHost(front.site, site));
  if (status === "tracking") {
    if (titlesAllowed) current.tabTitle = readTabTitle(front.tabTitle);
    const labels = labelsFor({ ...front, tabTitle: current.tabTitle }, settings.rules);
    if (Object.keys(labels).length) current.labels = labels;
  }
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
  if (offlineClock) update.state.offlineClock = offlineClock;
  return { state: update.state, changes: [...earlier, ...update.changes] };
}

function withObservation({ windowId, idleEvent, activity } = {}, task) {
  // Capture the window when the event arrives and serialize all writes in event order.
  const at = Date.now();
  const desktopApp = desktopState().app;
  const observed = Promise.all([foreground(windowId), chrome.idle.queryState(INPUT_IDLE_SECONDS)])
    .then(([front, idle]) => ({ front, idle }), error => ({ error }));
  return enqueue(async () => {
    await initialize();
    const { front, idle, error } = await observed;
    if (error) throw error;
    return task({ at, front, idle, idleEvent, desktopApp, activity });
  });
}

async function checkpoint(observation) {
  const { at } = observation;
  const clock = previous?.offlineClock;
  if (!clock) return persistCheckpoint(at, await transition(observation, previous, preferences));
  if (preferences.offlineAutoStop && await returnedToBrowser(observation, clock)) {
    return stopOfflineClock(observation, clock);
  }
  // An open offline session has a saved start time and needs no tracking checkpoints.
  if (!clock.reminded && offlineReminderDue(clock, at)) {
    return persistCheckpoint(at, { state: previous, changes: [] });
  }
  await updateServices(at, clock);
}

async function persistCheckpoint(at, update, updatedPreferences, appearance) {
  const before = previous?.offlineClock;
  const clock = update.state.offlineClock;
  const notify = offlineReminderDue(clock, at) && !clock.reminded;
  if (notify) update.state = { ...update.state, offlineClock: { ...clock, reminded: true } };
  await saveTracking(update, updatedPreferences, appearance);
  previous = update.state;
  if (updatedPreferences) preferences = updatedPreferences;
  await updateServices(at, before, notify);
}

async function updateServices(at, before, notify = false) {
  await syncOfflineReminder(before, previous.offlineClock, notify)
    .catch(error => console.warn("Offline clock reminder:", error));
  await updateIndicators(at);
  await tickFocus(at);
  await updateDesktop(preferences.desktopEnabled, refresh);
}

async function stopOfflineClock(observation, clock) {
  const update = await transition(observation, previous, preferences);
  update.edits = offlineEntries(clock, observation.at, await allEdits()).map(readEdit);
  await persistCheckpoint(observation.at, update);
}

function changeOfflineClock(action, notificationId) {
  return withObservation(undefined, async observation => {
    const { at } = observation;
    const clock = previous?.offlineClock;
    if (notificationId && offlineReminderId(clock) !== notificationId) return {};
    if (action.type === "start") {
      if (clock) throw new Error("You’re already clocked in.");
      const started = startOfflineClock(action, at);
      await persistCheckpoint(at, await transition(observation, previous, preferences, started));
    } else {
      if (!clock || (!notificationId && clock.id !== action.id)) {
        throw new Error("The offline clock changed. Check its current state and try again.");
      }
      if (action.type === "stop") {
        await stopOfflineClock(observation, clock);
        return currentStatus(observation);
      }
      if (action.type !== "stay" || !offlineReminderDue(clock, at)
        || (!notificationId && action.reminderAt !== clock.reminderAt)) {
        throw new Error("This offline clock reminder is no longer due.");
      }
      const state = { ...previous, offlineClock: resetOfflineReminder(clock, at) };
      await persistCheckpoint(at, { state, changes: [] });
    }
    return currentStatus(observation);
  });
}

async function updateIndicators(at) {
  const dueAt = backupDueAt(preferences.backupReminder);
  const due = (dueAt !== null && at >= dueAt) || offlineReminderDue(previous.offlineClock, at);
  if (chrome.action?.setBadgeText && badgeDue !== due) {
    await chrome.action.setBadgeText({ text: due ? "!" : "" });
    badgeDue = due;
  }

  const window = trackingWindow(at, preferences.schedule, preferences.overrideUntil);
  const boundary = window.open ? window.until : window.nextStart;
  const next = preferences.paused || previous.offlineClock || !Number.isFinite(boundary) ? null : boundary;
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
    site: previous.quiet?.site ?? previous.visit?.site ?? observation.front.site,
    app: previous.visit?.app,
    focus: focusStatus(),
    offlineClock: previous.offlineClock ?? null,
    desktop: desktopState(),
    breakType: previous.quiet && breakTypeAt(previous.quiet.tiers, at - previous.quiet.start),
    breakStarted: previous.quiet?.start,
    pauseUntil: previous.quiet?.until,
    observedAt: at,
    nextStart: window.nextStart,
    backupNextAt: backupDueAt(preferences.backupReminder),
    preferences,
  };
}

async function goalProgress(at, edits, from, to, sessions) {
  if (!preferences.dailyGoal && !preferences.weeklyGoal && !preferences.scopedGoals.length) return null;
  const today = localDay(at);
  const monday = preferences.weeklyGoal || preferences.scopedGoals.some(goal => goal.period === "week") ? weekStart(today) : today;
  const rows = from <= monday && to >= today ? sessions
    : visibleSessions(await sessionsForRange(monday, today), edits ?? await allEdits(), monday, today);
  let daily = 0;
  let weekly = 0;
  for (const row of rows) {
    if (row.day < monday || row.day > today || phaseOf(row) !== "work") continue;
    const elapsed = row.end - row.start;
    weekly += elapsed;
    if (row.day === today) daily += elapsed;
  }
  return { daily, weekly, scoped: scopedGoalProgress(at, rows, preferences) };
}

function report(from, to) {
  return withObservation(undefined, async observation => {
    await checkpoint(observation);
    const [raw, edits, notes] = await Promise.all([sessionsForRange(from, to), allEdits(), readNotes()]);
    const sessions = visibleSessions(raw, edits, from, to);
    return {
      ...currentStatus(observation),
      sessions,
      notes: notes.filter(note => note.day >= from && note.day <= to),
      goals: await goalProgress(observation.at, edits, from, to, sessions),
    };
  });
}

async function storePreferences(observation, updated, appearance) {
  if (previous?.offlineClock) {
    await persistCheckpoint(observation.at, { state: previous, changes: [] }, updated, appearance);
    return currentStatus(observation);
  }
  const before = await transition(observation, previous, preferences);
  const after = await transition(observation, before.state, updated);
  await persistCheckpoint(observation.at,
    { state: after.state, changes: [...before.changes, ...after.changes] }, updated, appearance);
  return currentStatus(observation);
}

async function buildEdit(message, edits, at, idleOnly = false) {
  const current = edits.find(entry => entry.id === message.id && !entry.deleted);
  if (message.id && (!current || current.updatedAt !== message.revision)) {
    throw new Error("This entry changed. Refresh the timeline and try again.");
  }
  const updatedAt = Math.max(at, (current?.updatedAt ?? 0) + 1);
  if (message.type === "remove-entry") {
    if (!current) throw new Error("This entry was already removed.");
    return { id: current.id, updatedAt, deleted: true };
  }
  let origin = current?.origin;
  let source = current;
  if (!current && message.origin) {
    origin = readOrigin(message.origin);
    const raw = await sessionsForRange(origin.day, origin.day);
    const rows = visibleSessions(raw, edits, origin.day, origin.day);
    source = rows.find(row => row.id === origin.id && row.entryStart === undefined
      && row.start <= origin.start && row.end >= origin.end);
    if (!source) throw new Error("This session changed. Refresh the timeline and try again.");
  }
  if (idleOnly && (!source || phaseOf(source) === "work")) throw new Error("Select an idle period to review.");
  const entry = readEdit({
    ...source, ...message.entry, id: current?.id ?? crypto.randomUUID(), origin, updatedAt,
    deleted: false, tabTitle: source?.tabTitle,
  });
  if (entry.site !== source?.site) delete entry.tabTitle;
  if (entry.end > at) throw new Error("Choose an end time in the past.");
  if (editConflict(entry, edits)) throw new Error("This time overlaps another manual entry. Edit that entry or choose a different time.");
  return entry;
}

function changeSessions(items, idleOnly = false) {
  return withObservation(undefined, async observation => {
    await checkpoint(observation);
    const edits = await allEdits();
    const changes = [];
    for (const item of items) {
      const entry = await buildEdit(item, edits, observation.at, idleOnly);
      const index = edits.findIndex(row => row.id === entry.id);
      if (index === -1) edits.push(entry);
      else edits[index] = entry;
      changes.push(entry);
    }
    await saveEdits(changes);
    return { count: changes.length };
  });
}

async function mergeBackup(backup, syncDevice) {
  const liveIds = new Set([previous?.visit?.id, previous?.quiet?.id, ...(previous?.recentVisits ?? []).map(visit => visit.id)]);
  const edits = mergeEdits(await allEdits(), backup.edits);
  const categories = readCategoryRules([...backup.categories, ...preferences.categories]);
  const notes = readDayNotes([...(await readNotes()), ...backup.notes]);
  const updated = { ...preferences, categories };
  const result = await mergeHistory(backup.sessions, liveIds, edits.changes, updated, notes, syncDevice);
  preferences = updated;
  return { ...result, entries: edits.changes.length, skipped: edits.skipped };
}

let syncing;
let syncAbort;
function runSync(automatic = false) {
  if (syncing) return syncing;
  syncAbort = new AbortController();
  const signal = syncAbort.signal;
  syncing = (async () => {
    const setup = await syncSetup();
    if (!setup.endpoint || (automatic && !setup.auto)) {
      if (automatic) return {};
      throw new Error("Set up a sync server first.");
    }
    try {
      const local = await withObservation(undefined, async observation => {
        await checkpoint(observation);
        const [sessions, edits, notes] = await Promise.all([allSessions(), allEdits(), readNotes()]);
        return { sessions, edits, notes, categories: preferences.categories };
      });
      const result = await exchangeHistory(setup, local, (backup, device) => enqueue(async () => {
        const current = await syncSetup();
        if (current.endpoint !== setup.endpoint || current.device !== setup.device ||
            current.token !== setup.token) throw new Error("Sync settings changed.");
        return mergeBackup(backup, device);
      }), signal);
      await enqueue(() => recordSync(setup, result));
      const { added, extended, conflicts } = result;
      return { added, extended, conflicts, sync: await syncStatus() };
    } catch (error) {
      if (!signal.aborted) await enqueue(() => recordSync(setup, null, error.message));
      throw error;
    }
  })().finally(() => { syncing = syncAbort = undefined; });
  return syncing;
}

async function checkGoalReminders(at) {
  if (!preferences.scopedGoals.some(goal => goal.remind)) return;
  if (!await chrome.permissions.contains({ permissions: ["notifications"] })) return;
  const goals = await goalProgress(at);
  const today = localDay(at);
  const monday = weekStart(today);
  const stored = (await chrome.storage.local.get("goalReminders")).goalReminders ?? [];
  const sent = new Set(stored.filter(key => key.startsWith(today + "/") || key.startsWith(monday + "/")));
  for (const goal of goals.scoped) {
    if (!goal.remind || !goal.reached || sent.has(goal.key)) continue;
    if (await sendReminder(crypto.randomUUID(), goal.limit ? "Time limit reached" : "Time goal reached",
      `${goal.name} reached ${goal.minutes} minutes of active time.`)) sent.add(goal.key);
  }
  await chrome.storage.local.set({ goalReminders: [...sent] });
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
        const adopted = await readSettingsFile(message.settings, observation.at, preferences);
        return storePreferences(observation, adopted.preferences, adopted.appearance);
      });
    case "status":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        return currentStatus(observation);
      });
    case "save-entry":
    case "remove-entry":
      return changeSessions([message]);
    case "review-idle": {
      const { entries } = message;
      if (!Array.isArray(entries) || entries.length < 1 || entries.length > 100) throw new Error("Select 1 to 100 idle periods.");
      return changeSessions(entries.map(item => ({ ...item, type: "save-entry" })), true);
    }
    case "day-note":
      return enqueue(async () => {
        if (!isDay(message.day) || typeof message.text !== "string") throw new Error("Choose a valid date and note.");
        const notes = await readNotes();
        const existing = notes.find(note => note.day === message.day);
        if ((existing?.updatedAt ?? 0) !== message.revision) throw new Error("This note changed. Reopen it before saving.");
        const updatedAt = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1);
        await saveNotes(readDayNotes([...notes, { day: message.day, text: message.text, updatedAt }]));
        return {};
      });
    case "focus":
      return enqueue(async () => ({ focus: await changeFocus(message.action ?? {}) }));
    case "offline-clock":
      return changeOfflineClock(message.action ?? {});
    case "sync-status":
      return syncStatus().then(sync => ({ sync }));
    case "sync-settings":
      return enqueue(async () => {
        syncAbort?.abort(new Error("Sync settings changed."));
        return { sync: await configureSync(message.settings ?? {}) };
      });
    case "sync-now":
      return runSync();
    case "backup":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        const [sessions, edits, notes] = await Promise.all([allSessions(), allEdits(), readNotes()]);
        return { backup: makeBackup(sessions, edits, preferences.categories, notes) };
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
        return mergeBackup(backup);
      });
    }
    default:
      throw new Error("This timer action is unavailable.");
  }
}

chrome.idle.onStateChanged.addListener(idleEvent => refresh({ idleEvent, activity: idleEvent === "active" ? "input" : undefined }));
chrome.windows.onFocusChanged.addListener(windowId => refresh({ windowId, activity: "focus" }));
chrome.tabs.onActivated.addListener(() => refresh({ activity: "tab" }));
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (!tab.active) return;
  if (change.url) refresh();
  else if (change.title !== undefined || change.status === "complete") {
    withObservation(undefined, observation => {
      if (preferences.showTabTitles) return checkpoint(observation);
    });
  }
});
chrome.tabs.onRemoved.addListener(() => refresh());
chrome.tabs.onReplaced.addListener(() => refresh());
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === HEARTBEAT) {
    withObservation(undefined, async observation => {
      await checkpoint(observation);
      await checkGoalReminders(observation.at);
    });
  }
  if (alarm.name === SCHEDULE_BOUNDARY) refresh();
  if (alarm.name === OFFLINE_ALARM) refresh();
  if (alarm.name === FOCUS_ALARM) enqueue(() => tickFocus());
  if (alarm.name === SYNC_ALARM) runSync(true).catch(error => console.error("History sync:", error.message));
});
function onOfflineReminderButton(id, button) {
  if (id.startsWith(OFFLINE_ALARM + "-") && (button === 0 || button === 1)) {
    return changeOfflineClock({ type: button === 0 ? "stop" : "stay" }, id);
  }
}

function onOfflineReminderClick(id) {
  if (id.startsWith(OFFLINE_ALARM + "-")) {
    return chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html#offline-clock") });
  }
}

function bindOfflineNotifications() {
  chrome.notifications?.onButtonClicked?.addListener(onOfflineReminderButton);
  chrome.notifications?.onClicked?.addListener(onOfflineReminderClick);
}

bindOfflineNotifications();
chrome.permissions.onAdded?.addListener(permissions => {
  if (permissions.permissions?.includes("notifications")) bindOfflineNotifications();
});
chrome.permissions.onRemoved.addListener(() => refresh());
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
