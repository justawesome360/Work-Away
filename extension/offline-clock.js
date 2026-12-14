import { shortText } from "./organize.js";
import { overlaps, removeRanges } from "./sessions.js";

export const OFFLINE_ALARM = "offline-clock-reminder";
const CLOCK_IN_GRACE_MS = 3000;
const CHIME_PAGE = "offline-chime.html";
let alarmAt;
let playing;

function validReminderMinutes(minutes) {
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440;
}

export function restoreOfflineClock(clock, legacyMinutes) {
  if (!clock || validReminderMinutes(clock.reminderMinutes)) return clock;
  const reminderMinutes = clock.reminderAt && validReminderMinutes(legacyMinutes) ? legacyMinutes : 0;
  return { ...clock, reminderMinutes, reminderAt: reminderMinutes ? clock.reminderAt : 0 };
}

export function resetOfflineReminder(clock, at) {
  const { reminderMinutes } = clock;
  return { ...clock, reminderAt: reminderMinutes ? at + reminderMinutes * 60_000 : 0 };
}

export function startOfflineClock(action, at) {
  const reminderMinutes = action.reminderMinutes ?? 0;
  if (!validReminderMinutes(reminderMinutes)) throw new Error("Enter a reminder from 0 to 1,440 minutes.");
  return resetOfflineReminder({
    id: crypto.randomUUID(),
    start: at,
    label: shortText(action.title, 100) || "Offline work",
    note: shortText(action.description, 1000) || "Work away from the browser.",
    reminderMinutes,
  }, at);
}

export function offlineEntries(clock, end, edits) {
  if (end <= clock.start) return [];
  const { id, start, label, note } = clock;
  const entry = { id, start, end, label, note, kind: "work", site: "", updatedAt: end };
  // Keep existing manual entries and count only the time the clock adds.
  const covered = edits.filter(row => !row.deleted && overlaps(entry, row)).sort((a, b) => a.start - b.start);
  return removeRanges(entry, covered).map((part, index) => ({
    ...part, id: index ? `${id}-${index}` : id,
  }));
}

export function offlineReminderDue(clock, at) {
  return Boolean(clock?.reminderAt && at >= clock.reminderAt);
}

export async function returnedToBrowser({ at, front, idle, idleEvent, activity }, clock) {
  if (!activity || at - clock.start < CLOCK_IN_GRACE_MS || front.status !== "tracking"
    || (idleEvent ?? idle) !== "active") return false;
  if (offlineReminderDue(clock, at)) return false;
  if (!chrome.runtime.getContexts) return true;
  return chrome.runtime.getContexts({ contextTypes: ["POPUP"] }).then(popups => !popups.length, () => false);
}

async function syncChime(ringing, once = false) {
  if (!ringing && !once && playing === false) return;
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(CHIME_PAGE)],
  });
  if (!ringing && !once) {
    if (contexts.length) await chrome.offscreen.closeDocument();
    playing = false;
    return;
  }
  if (!contexts.length) {
    playing = undefined;
    await chrome.offscreen.createDocument({
      url: CHIME_PAGE,
      reasons: ["AUDIO_PLAYBACK"],
      justification: "Play offline reminders and short break warnings while the popup is closed.",
    });
  }
  if (playing !== true) {
    playing = undefined;
    const reply = await chrome.runtime.sendMessage({ target: "offline-chime", once });
    if (!reply?.ok) throw new Error(reply?.error || "Couldn’t play the offline alarm.");
    // Chromium closes a silent AUDIO_PLAYBACK document after the one-shot ends.
    playing = !once;
  }
}

export const playBreakWarning = () => syncChime(false, true);

async function syncDeadline(next) {
  if (next === alarmAt) return;
  if (next) await chrome.alarms.create(OFFLINE_ALARM, { when: next });
  else await chrome.alarms.clear(OFFLINE_ALARM);
  alarmAt = next;
}

export async function syncOfflineReminder(clock, at) {
  const ringing = offlineReminderDue(clock, at);
  // A failed deadline update should still allow the playing alarm to stop.
  const results = await Promise.allSettled([
    syncDeadline(ringing ? 0 : clock?.reminderAt || 0),
    syncChime(ringing),
  ]);
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
}
