import { sendReminder } from "./focus-timer.js";
import { shortText } from "./organize.js";
import { overlaps, removeRanges } from "./sessions.js";

export const OFFLINE_ALARM = "offline-clock-reminder";
const CLOCK_IN_GRACE_MS = 3000;
let alarmAt;

export function resetOfflineReminder(clock, minutes, at) {
  return { ...clock, reminderAt: minutes ? at + minutes * 60_000 : 0, reminded: false };
}

export function startOfflineClock(action, minutes, at) {
  return resetOfflineReminder({
    id: crypto.randomUUID(),
    start: at,
    label: shortText(action.title, 100) || "Offline work",
    note: shortText(action.description, 1000) || "Work away from the browser.",
  }, minutes, at);
}

export function offlineEntries(clock, end, edits, inProgress = false) {
  if (!clock || end <= clock.start) return [];
  const { id, start, label, note } = clock;
  const entry = { id, start, end, label, note, kind: "work", site: "", updatedAt: end };
  // Keep existing manual entries and count only the time the clock adds.
  const covered = edits.filter(row => !row.deleted && overlaps(entry, row)).sort((a, b) => a.start - b.start);
  return removeRanges(entry, covered).map((part, index) => ({
    ...part, id: index ? `${id}-${index}` : id, ...(inProgress ? { inProgress } : {}),
  }));
}

export function offlineReminderDue(clock, at) {
  return Boolean(clock?.reminderAt && at >= clock.reminderAt);
}

export function offlineReminderId(clock) {
  return clock?.reminderAt ? `${OFFLINE_ALARM}-${clock.id}-${clock.reminderAt}` : "";
}

export async function returnedToBrowser({ at, front, idle, idleEvent, activity }, clock) {
  if (!activity || at - clock.start < CLOCK_IN_GRACE_MS || front.status !== "tracking"
    || (idleEvent ?? idle) !== "active") return false;
  // Replying to a reminder can wake the device while a site is still focused.
  if (activity === "input" && offlineReminderDue(clock, at)) return false;
  if (!chrome.runtime.getContexts) return true;
  return chrome.runtime.getContexts({ contextTypes: ["POPUP"] }).then(popups => !popups.length, () => false);
}

export async function syncOfflineReminder(before, clock, notify) {
  const previousId = offlineReminderId(before);
  const id = offlineReminderId(clock);
  const next = clock && !clock.reminded ? clock.reminderAt : 0;
  if (next !== alarmAt) {
    if (next) await chrome.alarms.create(OFFLINE_ALARM, { when: next });
    else await chrome.alarms.clear(OFFLINE_ALARM);
    alarmAt = next;
  }
  if (previousId && previousId !== id && before.reminded) await chrome.notifications?.clear?.(previousId);
  if (notify) {
    await sendReminder(id, "Still working offline?",
      "Clock out if you’re done, or stay clocked in to restart the reminder.", {
        buttons: [{ title: "Clock out" }, { title: "Stay clocked in" }],
        requireInteraction: true,
      });
  }
}
