import { shortText } from "./organize.js";
import { overlaps, removeRanges } from "./sessions.js";

export const OFFLINE_ALARM = "offline-clock-reminder";
const CLOCK_IN_GRACE_MS = 3000;
const CHIME_PAGE = "offline-chime.html";
let alarmAt;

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
  return { ...clock, reminderAt: reminderMinutes ? at + reminderMinutes * 60_000 : 0, reminded: false };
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
  // Leave an overdue check-in open when the user wakes the device.
  if (activity === "input" && offlineReminderDue(clock, at)) return false;
  if (!chrome.runtime.getContexts) return true;
  return chrome.runtime.getContexts({ contextTypes: ["POPUP"] }).then(popups => !popups.length, () => false);
}

async function playChime() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(CHIME_PAGE)],
  });
  if (!contexts.length) {
    await chrome.offscreen.createDocument({
      url: CHIME_PAGE,
      reasons: ["AUDIO_PLAYBACK"],
      justification: "Play the offline reminder chime while the popup is closed.",
    });
  }
  const reply = await chrome.runtime.sendMessage({ target: "offline-chime" });
  if (!reply?.ok) throw new Error(reply?.error || "Couldn’t play the offline reminder chime.");
}

export async function syncOfflineReminder(clock, ring) {
  const next = clock && !clock.reminded ? clock.reminderAt : 0;
  if (next !== alarmAt) {
    if (next) await chrome.alarms.create(OFFLINE_ALARM, { when: next });
    else await chrome.alarms.clear(OFFLINE_ALARM);
    alarmAt = next;
  }
  if (ring) await playChime();
}
