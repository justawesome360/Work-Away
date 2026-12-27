import { allEdits, allSessions, mergeHistory, readPersonalization, readTracker, readNotes, saveEdits, saveNotes, savePrivacyHistory, saveTracking, sessionsForRange } from "./history.js";
import { advance, canContinue, hasTimes, INPUT_IDLE_SECONDS, isDay, localDay, offsetDay, phaseOf, readTabTitle } from "./tracking.js";
import { changePreferences, isExcluded, readCategoryRules, readPreferences, sessionCategory, sitePrivacyFor, websiteLoggingFields } from "./preferences.js";
import { makeBackup, readBackup } from "./backup.js";
import { BLOCKERS_FORMAT, fullBackup } from "./backup-files.js";
import { bindBackupTransfers } from "./backup-transfer.js";
import { backupDueAt, trackingWindow, weekStart } from "./schedule.js";
import { editConflict, mergeEdits, readEdit, readOrigin, visibleSessions } from "./sessions.js";
import { makeSettingsFile, readSettingsFile } from "./settings-file.js";

import { breakTypeAt, labelsFor } from "./organize.js";
import { readDayNotes } from "./day-notes.js";
import { scopedGoalProgress } from "./scoped-goals.js";
import { workProgress, weeklyForecast } from "./work-goals.js";
import { calculatePay, payRange } from "./pay.js";
import { WARNING_ALARM, RESUME_ALARM, resumeDue, syncTrackingAlerts, warningTime } from "./tracking-alerts.js";
import { FOCUS_ALARM, changeFocus, focusStatus, sendReminder, tickFocus } from "./focus-timer.js";
import {
  OFFLINE_ALARM, offlineEntries, offlineReminderDue, playBreakWarning, resetOfflineReminder,
  restoreOfflineClock, returnedToBrowser, startOfflineClock, syncOfflineReminder,
} from "./offline-clock.js";
import { desktopState, updateDesktop } from "./desktop-connection.js";
import { SYNC_ALARM, configureSync, exchangeHistory, recordSync, syncSetup, syncStatus } from "./sync.js";
import { readBlockingBackup } from "./blocking/backup.js";
import { installBlocking } from "./blocking/service.js";
import { planPrivacy } from "./privacy-history.js";
import { privacyConfirmations } from "./privacy-confirmation.js";
import { readPrivacyConfirmation } from "./privacy-options.js";

const HEARTBEAT = "save-session";
const SCHEDULE_BOUNDARY = "tracking-hours";
let pending = Promise.resolve();
let browserId;
let previous;
let preferences = readPreferences();
let badgeDue;
let boundaryAt;
const confirmation = privacyConfirmations();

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
  // tracking rules can use the estimated start of inactivity.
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

function trackingStatus(front, idle, settings, open, privacy) {
  if (settings.paused) return "manual";
  if (!open) return "scheduled";
  if (front.status === "unfocused") return "unfocused";
  if (idle !== "active") return idle;
  if (privacy?.mode === "skip" || front.site && (isExcluded(front.site, settings.excluded)
    || !settings.showTabTitles && !Object.values(settings.websiteLogging).some(Boolean))) return "excluded";
  return front.status;
}

async function transition(observation, prior, settings, offlineClock) {
  const { at, idle, idleEvent, desktopApp } = observation;
  const front = settings.desktopEnabled && desktopApp && observation.front.status === "unfocused"
    ? { status: "tracking", site: "", app: desktopApp } : observation.front;
  const privacy = sitePrivacyFor(front.site, settings.sitePrivacy);
  const logging = front.site ? settings.websiteLogging : null;
  const { open } = trackingWindow(at, settings.schedule, settings.overrideUntil);
  const status = offlineClock ? "offline-work" : trackingStatus(front, idleEvent ?? idle, settings, open, privacy);
  const current = {
    at, site: logging?.site === false || ["category", "skip"].includes(privacy?.mode) ? "" : front.site,
    status, pauseMinutes: settings.idleMinutes,
    idleGraceMinutes: settings.idleGraceMinutes, idleMaxMinutes: settings.idleMaxMinutes, breakTiers: settings.breakTiers,
  };
  const titlesAllowed = settings.showTabTitles && !privacy;
  if (status === "tracking") {
    if (logging) {
      if (!logging.duration) current.recording = logging.times ? "start" : "date";
      else if (!logging.times) current.recording = "duration";
      if (!logging.breakNames) current.omitBreakName = true;
    }
    if (titlesAllowed) current.tabTitle = readTabTitle(front.tabTitle);
    let labels = labelsFor({ ...front, tabTitle: current.tabTitle }, settings.rules);
    if (privacy?.mode === "domain") labels = { hideCategory: true, ...(labels.personal ? { personal: true } : {}) };
    if (privacy?.mode === "category") labels = {
      category: privacy.category || sessionCategory({ site: front.site, category: labels.category }, settings.categories) || "Uncategorized",
      ...(labels.personal ? { personal: true } : {}),
    };
    if (logging) {
      if (!current.site) labels.web = true;
      if (!logging.category) {
        delete labels.category;
        labels.hideCategory = true;
      } else if (!current.site && !labels.hideCategory && !labels.category) {
        const category = sessionCategory(front, settings.categories);
        if (category) labels.category = category;
      }
      if (!logging.project) delete labels.project;
      if (!logging.tags) delete labels.tags;
    }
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
    // A one-shot alarm might have fired while the browser was closed.
    if (resumeDue(preferences, at)) {
      const resumed = changePreferences(preferences, { paused: false }, at);
      await saveTracking({ state: previous, changes: [] }, resumed);
      preferences = resumed;
    }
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
  await updateServices(at);
}

async function persistCheckpoint(at, update, updatedPreferences, personalization) {
  const gap = update.state.quiet;
  const when = warningTime(gap, (updatedPreferences ?? preferences).breakWarningMinutes, at);
  const warn = when && at >= when && Date.now() < gap.until;
  // Save this flag with the checkpoint so a worker restart cannot replay the sound.
  if (warn) gap.warned = true;
  await saveTracking(update, updatedPreferences, personalization);
  if (update.edits?.length || update.changes.some(row => row.day !== localDay(at))) pastWork = undefined;
  previous = update.state;
  if (updatedPreferences) preferences = updatedPreferences;
  await updateServices(at);
  if (warn && Date.now() < gap.until) {
    await playBreakWarning().catch(error => console.warn("Break warning:", error));
  }
}

async function updateServices(at) {
  await syncTrackingAlerts(previous, preferences, at)
    .catch(error => console.warn("Tracking alarms:", error));
  await syncOfflineReminder(previous.offlineClock, at)
    .catch(error => console.warn("Offline clock alarm:", error));
  await updateIndicators(at);
  await tickFocus(at);
  await updateDesktop(preferences.desktopEnabled, refresh);
}

async function stopOfflineClock(observation, clock) {
  const update = await transition(observation, previous, preferences);
  update.edits = offlineEntries(clock, observation.at, await allEdits()).map(readEdit);
  await persistCheckpoint(observation.at, update);
}

function changeOfflineClock(action) {
  return withObservation(undefined, async observation => {
    const { at } = observation;
    const clock = previous?.offlineClock;
    if (action.type === "start") {
      if (clock) throw new Error("You’re already clocked in.");
      const started = startOfflineClock(action, at);
      await persistCheckpoint(at, await transition(observation, previous, preferences, started));
    } else {
      if (!clock || clock.id !== action.id) {
        throw new Error("The offline clock changed. Check its current state and try again.");
      }
      if (action.type === "stop") {
        await stopOfflineClock(observation, clock);
        return currentStatus(observation);
      }
      if (action.type !== "stay" || !offlineReminderDue(clock, at)
        || action.reminderAt !== clock.reminderAt) {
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
  const due = dueAt !== null && at >= dueAt;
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
  const quiet = previous.quiet;
  const mode = sitePrivacyFor(observation.front.site, preferences.sitePrivacy)?.mode;
  let breakStart = quiet?.start;
  if (quiet && !quiet.wholeGap && quiet.workUntil !== undefined) breakStart = at < quiet.until ? quiet.workUntil : quiet.until;
  return {
    status: previous.status,
    personal: Boolean(quiet?.personal || previous.visit?.personal),
    site: quiet?.site ?? previous.visit?.site
      ?? (!preferences.websiteLogging.site || ["category", "skip"].includes(mode) ? "" : observation.front.site),
    app: previous.visit?.app ?? quiet?.workVisits?.at(-1)?.app ?? quiet?.graceVisit?.app,
    focus: focusStatus(),
    offlineClock: previous.offlineClock ?? null,
    desktop: desktopState(),
    breakType: quiet && breakTypeAt(quiet.tiers, at - breakStart),
    breakStarted: quiet?.start,
    breakWhole: quiet?.wholeGap === true,
    breakWorkUntil: quiet?.workUntil,
    pauseUntil: quiet?.until,
    breakSkipAt: quiet?.skipAt,
    observedAt: at,
    nextStart: window.nextStart,
    backupNextAt: backupDueAt(preferences.backupReminder),
    preferences,
  };
}

// Reuse closed days across popup and mini timer ticks. All history mutations
// run in this worker's queue and invalidate the cache when they touch the past.
let pastWork;
async function liveReport(status, edits, currentRows) {
  const at = status.observedAt;
  const today = localDay(at);
  const yesterday = offsetDay(today, -1);
  const start = weekStart(today, preferences.totalsWeeks);
  const payFrom = payRange(at, preferences.pay, preferences.totalsWeeks).from;
  const from = [start, payFrom, yesterday].sort()[0];
  if (pastWork?.from !== from || pastWork.to !== yesterday) {
    const raw = await sessionsForRange(from, today);
    const rows = visibleSessions(raw, edits, from, yesterday).filter(row => !row.personal);
    const spansToToday = raw.filter(row => !row.personal && row.through === today);
    pastWork = { from, to: yesterday, rows, spansToToday };
  }
  const todayRows = currentRows ?? visibleSessions(await sessionsForRange(today, today), edits, today, today)
    .filter(row => !row.personal);
  const goalRows = pastWork.rows.concat(pastWork.spansToToday, todayRows).filter(row => row.day >= start);
  const goals = { ...workProgress(at, goalRows, preferences), scoped: scopedGoalProgress(at, goalRows, preferences) };
  const pay = calculatePay(at, preferences.pay.enabled ? pastWork.rows.concat(todayRows) : [], preferences);
  const recentBreaks = [];
  for (const rows of [todayRows, pastWork.rows]) {
    for (let i = rows.length - 1; i >= 0 && recentBreaks.length < 20; i--) {
      const row = rows[i];
      if (!hasTimes(row)) continue;
      if (row.day < yesterday) break;
      if (row.entryStart === undefined && phaseOf(row) !== "work" && row.end <= at) recentBreaks.push(row);
    }
  }
  const forecast = weeklyForecast({ ...status, goals });
  const live = { today: goals.daily, weekly: goals.weekly, pay, earnings: pay.todayFormatted, forecast, recentBreaks };
  return { goals, live };
}

function report(from, to, includeLive = false) {
  return withObservation(undefined, async observation => {
    await checkpoint(observation);
    const [raw, edits, notes] = await Promise.all([sessionsForRange(from, to), allEdits(), readNotes()]);
    const visible = visibleSessions(raw, edits, from, to);
    const sessions = visible.filter(row => !row.personal);
    const status = currentStatus(observation);
    const today = localDay(observation.at);
    const todayRows = from <= today && today <= to ? sessions.filter(row => row.day === today) : undefined;
    return {
      ...status, sessions, personalSessions: visible.filter(row => row.personal),
      notes: notes.filter(note => note.day >= from && note.day <= to),
      ...includeLive && await liveReport(status, edits, todayRows),
    };
  });
}

async function preferencesCheckpoint(observation, updated) {
  if (previous?.offlineClock) return { state: previous, changes: [] };
  const before = await transition(observation, previous, preferences);
  const loggingChanged = preferences.showTabTitles !== updated.showTabTitles
    || websiteLoggingFields.some(field => preferences.websiteLogging[field] !== updated.websiteLogging[field])
    || JSON.stringify(preferences.sitePrivacy) !== JSON.stringify(updated.sitePrivacy);
  if (loggingChanged && before.state.quiet) {
    const closed = advance(before.state, { at: observation.at, status: "scheduled" }, browserId);
    before.state = closed.state;
    before.changes.push(...closed.changes);
  }
  const after = await transition(observation, before.state, updated);
  return { state: after.state, changes: [...before.changes, ...after.changes] };
}

async function storePreferences(observation, updated, personalization) {
  const checkpoint = await preferencesCheckpoint(observation, updated);
  await persistCheckpoint(observation.at, checkpoint, updated, personalization);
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
  if (entry.category) delete entry.hideCategory;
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
    pastWork = undefined;
    return { count: changes.length };
  });
}

async function privacyPlan(input) {
  const [raw, edits] = await Promise.all([allSessions(), allEdits()]);
  return planPrivacy(raw, edits, preferences, input, Date.now());
}

async function commitPrivacy(plan) {
  const ids = new Set(plan.removed.map(row => row.id));
  let state = previous;
  if (state && ids.size) {
    const touched = row => ids.has(row?.id);
    const quiet = state.quiet;
    state = { ...state, recentVisits: state.recentVisits?.filter(row => !touched(row)) };
    if (touched(state.visit)) state.visit = null;
    if (touched(quiet) || touched(quiet?.graceVisit) || quiet?.workVisits?.some(touched)) state.quiet = null;
  }
  await savePrivacyHistory(plan, state);
  previous = state;
  pastWork = undefined;
  return plan.preview;
}

async function mergeBackup(backup, { syncDevice, restored, checkpoint } = {}) {
  const liveIds = new Set([previous?.visit?.id, previous?.quiet?.id, previous?.quiet?.graceVisit?.id,
    ...(previous?.quiet?.workVisits ?? []).map(visit => visit.id),
    ...(previous?.recentVisits ?? []).map(visit => visit.id)]);
  for (const row of checkpoint?.changes ?? []) liveIds.add(row.id);
  const edits = mergeEdits(await allEdits(), backup.edits);
  const notes = readDayNotes([...(await readNotes()), ...backup.notes]);
  const updated = restored?.preferences ?? {
    ...preferences, categories: readCategoryRules([...backup.categories, ...preferences.categories]),
  };
  const result = await mergeHistory(backup.sessions, liveIds, edits.changes, updated, notes, {
    syncDevice, checkpoint, personalization: restored,
  });
  if (checkpoint) previous = checkpoint.state;
  pastWork = undefined;
  preferences = updated;
  return { ...result, entries: edits.changes.length, skipped: edits.skipped };
}

async function exportSettings(scheme) {
  const [personalization, blockers] = await Promise.all([readPersonalization(scheme), blocking.exportBackup()]);
  const settings = await makeSettingsFile(preferences, { ...personalization, blocking: blockers });
  return { ...settings, extensionVersion: chrome.runtime.getManifest().version };
}

function restoreFiles({ history, settings, scheme }) {
  const backup = history === undefined ? undefined : readBackup(history);
  if (!backup && settings === undefined) throw new Error("Choose settings or history to restore.");
  return withObservation(undefined, async observation => {
    if (settings === undefined) {
      await checkpoint(observation);
      return mergeBackup(backup);
    }
    const restored = await readSettingsFile(settings, observation.at, preferences, scheme);
    async function saveSettings() {
      if (!backup) return storePreferences(observation, restored.preferences, restored);
      const update = await preferencesCheckpoint(observation, restored.preferences);
      const result = await mergeBackup(backup, { restored, checkpoint: update });
      await updateServices(observation.at).catch(error => console.warn("Backup restored:", error));
      return result;
    }
    return restored.blocking ? blocking.restoreBackup(restored.blocking, saveSettings) : saveSettings();
  });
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
        return mergeBackup(backup, { syncDevice: device });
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
  const today = localDay(at);
  const firstDay = weekStart(today, preferences.totalsWeeks);
  const rows = visibleSessions(await sessionsForRange(firstDay, today), await allEdits(), firstDay, today);
  const stored = (await chrome.storage.local.get("goalReminders")).goalReminders ?? [];
  const sent = new Set(stored.filter(key => key.startsWith(today + "/") || key.startsWith(firstDay + "/")));
  for (const goal of scopedGoalProgress(at, rows, preferences)) {
    if (!goal.remind || !goal.reached || sent.has(goal.key)) continue;
    if (await sendReminder(crypto.randomUUID(), goal.limit ? "Time limit reached" : "Time goal reached",
      `${goal.name} reached ${goal.minutes} minutes of active time.`)) sent.add(goal.key);
  }
  await chrome.storage.local.set({ goalReminders: [...sent] });
}

function handleMessage(message) {
  switch (message.type) {
    case "privacy-preview":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        const plan = await privacyPlan(message.input);
        return { ...plan.preview, ...confirmation.begin(preferences.privacyConfirmation, "cleanup", {
          input: message.input, stamp: plan.stamp,
        }) };
      });
    case "privacy-confirm":
      return enqueue(async () => {
        await initialize();
        return confirmation.respond(message, preferences.privacyConfirmation);
      });
    case "privacy-apply":
      return enqueue(async () => {
        await initialize();
        const { input, stamp } = confirmation.consume(message.id, preferences.privacyConfirmation, "cleanup");
        const plan = await privacyPlan(input);
        if (plan.stamp !== stamp) throw new Error("This history changed. Preview it again before applying changes.");
        return commitPrivacy(plan);
      });
    case "privacy-edit-summary":
      return enqueue(async () => {
        await initialize();
        const plan = await privacyPlan({ ...message.input, operation: "edit-summary" });
        return commitPrivacy(plan);
      });
    case "privacy-settings-challenge":
      return enqueue(async () => {
        await initialize();
        return confirmation.begin(preferences.privacyConfirmation, "settings", null);
      });
    case "privacy-settings":
      return enqueue(async () => {
        await initialize();
        const config = readPrivacyConfirmation(message.config, true);
        if (config.length !== preferences.privacyConfirmation.length) {
          confirmation.consume(message.id, preferences.privacyConfirmation, "settings");
        }
        const updated = { ...preferences, privacyConfirmation: config };
        await saveTracking({ state: previous, changes: [] }, updated);
        preferences = updated;
        return { preferences };
      });
    case "day": {
      const day = isDay(message.day) ? message.day : localDay();
      return report(day, day, true);
    }
    case "report": {
      const { from, to } = message;
      if (!isDay(from) || !isDay(to) || from > to) throw new Error("Choose a valid date range.");
      return report(from, to, message.live === true);
    }
    case "preferences":
      return withObservation(undefined, observation =>
        storePreferences(observation, changePreferences(preferences, message.patch ?? {}, observation.at)));
    case "export-settings":
      return enqueue(async () => {
        await initialize();
        return { settings: await exportSettings(message.scheme) };
      });
    case "import-settings":
      return restoreFiles({ settings: message.settings, scheme: message.scheme });
    case "export-blockers":
      return blocking.exportBackup().then(backup => ({
        backup: { format: BLOCKERS_FORMAT, ...backup, extensionVersion: chrome.runtime.getManifest().version },
      }));
    case "restore-blockers":
      return blocking.restoreBackup(readBlockingBackup(message.blocking, Date.now()));
    case "live":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        const status = currentStatus(observation);
        return { ...status, ...await liveReport(status, await allEdits()) };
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
    case "backup-all":
      return withObservation(undefined, async observation => {
        await checkpoint(observation);
        const [sessions, edits, notes] = await Promise.all([allSessions(), allEdits(), readNotes()]);
        const history = makeBackup(sessions, edits, preferences.categories, notes);
        return { backup: message.type === "backup" ? history : fullBackup(await exportSettings(message.scheme), history) };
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
    case "restore":
      return restoreFiles({ history: message.backup });
    case "restore-backup":
      return restoreFiles(message);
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
  if ([SCHEDULE_BOUNDARY, RESUME_ALARM, WARNING_ALARM].includes(alarm.name)) refresh();
  if (alarm.name === OFFLINE_ALARM) refresh();
  if (alarm.name === FOCUS_ALARM) enqueue(() => tickFocus());
  if (alarm.name === SYNC_ALARM) runSync(true).catch(error => console.error("History sync:", error.message));
});
chrome.permissions.onRemoved.addListener(() => refresh());
chrome.runtime.onStartup.addListener(() => refresh());
chrome.runtime.onInstalled.addListener(() => refresh());
bindBackupTransfers(handleMessage);
const blocking = installBlocking();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || typeof message?.type !== "string" || message.type.startsWith("blocking-")) return false;
  Promise.resolve().then(() => handleMessage(message)).then(
    data => respond({ ok: true, ...data }),
    error => respond({ ok: false, error: error.message || "Couldn’t read the timer." }),
  );
  return true;
});
