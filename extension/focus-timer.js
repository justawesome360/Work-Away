export const FOCUS_ALARM = "focus-transition";
const defaults = { phase: "ready", work: 25, rest: 5, automatic: false, reminders: false };
let state;

export function focusStatus() {
  return state ?? defaults;
}

export async function sendReminder(id, title, message) {
  if (!chrome.notifications || !await chrome.permissions.contains({ permissions: ["notifications"] })) return false;
  try {
    await chrome.notifications.create(id, {
      type: "basic", iconUrl: chrome.runtime.getURL("icons/128.png"), title, message,
    });
    return true;
  } catch {
    return false;
  }
}

async function save(next) {
  await chrome.storage.local.set({ focusTimer: next });
  state = next;
  if (Number.isFinite(state.end)) await chrome.alarms.create(FOCUS_ALARM, { when: state.end });
  else await chrome.alarms.clear(FOCUS_ALARM);
}

export async function tickFocus(at = Date.now()) {
  if (!state) state = (await chrome.storage.local.get("focusTimer")).focusTimer ?? defaults;
  if (!Number.isFinite(state.end)) return state;
  if (at < state.end) {
    if (!await chrome.alarms.get(FOCUS_ALARM)) await chrome.alarms.create(FOCUS_ALARM, { when: state.end });
    return state;
  }
  const { phase, end, ...settings } = state;
  const breakEnd = end + settings.rest * 60_000;
  const next = phase === "work" && settings.automatic && at < breakEnd
    ? { ...settings, phase: "break", end: breakEnd }
    : { ...settings, phase: phase === "work" && !settings.automatic ? "break-ready" : "ready" };
  await save(next);
  if (settings.reminders) {
    await sendReminder(FOCUS_ALARM, phase === "work" ? "Focus session finished" : "Break finished",
      next.phase === "break" ? "Your break has started."
        : next.phase === "break-ready" ? "Take a break when you’re ready." : "You can start another focus session.");
  }
  return state;
}

export async function changeFocus(action, at = Date.now()) {
  const current = await tickFocus(at);
  const { end, remaining, ...settings } = current;
  // The alarm may have advanced to a break since the user clicked.
  if (action.phase && action.phase !== current.phase) return current;
  if (action.type === "stop") await save({ ...settings, phase: "ready" });
  else if (action.type === "pause" && Number.isFinite(end)) {
    await save({ ...settings, remaining: end - at });
  } else if (action.type === "resume" && Number.isFinite(remaining)) {
    await save({ ...settings, end: at + remaining });
  } else if (action.type === "extend" && Number.isFinite(end)) {
    await save({ ...settings, end: end + 5 * 60_000 });
  } else if (action.type === "extend" && Number.isFinite(remaining)) {
    await save({ ...settings, remaining: remaining + 5 * 60_000 });
  } else if (action.type === "break" && current.phase === "break-ready") {
    await save({ ...settings, phase: "break", end: at + settings.rest * 60_000 });
  } else if (action.type === "start" && ["ready", "break-ready"].includes(current.phase)) {
    const { work, rest, automatic, reminders } = action;
    if (![work, rest].every(value => Number.isInteger(value) && value >= 1 && value <= 180)) {
      throw new Error("Choose focus and break lengths between 1 and 180 minutes.");
    }
    await save({ phase: "work", work, rest, automatic: automatic === true, reminders: reminders === true,
      end: at + work * 60_000 });
  }
  return state;
}
