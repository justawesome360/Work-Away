import { prepareImage } from "../image-assets.js";
import { MAX_LOCK_SECONDS, MAX_PHOTO_BYTES, MINUTE } from "./rules.js";
import { calendarTime, duration } from "../view.js";

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const allDays = days.map((_, index) => index);
export const defaultSchedule = { start: "09:00", end: "17:00", days: allDays };

const daysFields = prefix => days.map((name, i) =>
  '<label><input type="checkbox" name="' + prefix + 'day" value="' + i + '">' + name + "</label>").join("");

export function scheduleFields(prefix) {
  return '<div class="blocking-fields"><label>From <input name="' + prefix + 'from" type="time" required></label>'
    + '<label>Until <input name="' + prefix + 'to" type="time" required></label></div>'
    + '<div class="blocking-days" role="group" aria-label="Days when the window starts">' + daysFields(prefix) + "</div>"
    + '<p class="form-help">Uses local time. An earlier end time runs into the next day. Matching times run for one day.</p>';
}

export function lockFields() {
  return [
    '<label>Editing lock<select name="lockMode">',
    '<option value="none">No additional lock</option>',
    '<option value="timer">Lock for a set duration</option>',
    '<option value="schedule">Lock on a schedule</option>',
    '<option value="emergency">Lock until emergency unlock</option></select></label>',
    '<fieldset data-lock="timer"><div class="blocking-fields">',
    '<label>Duration <input name="lockLength" type="number" min="1" step="1" required></label>',
    '<label>Unit<select name="lockUnit"><option value="1">Seconds</option><option value="60">Minutes</option>',
    '<option value="3600">Hours</option><option value="86400">Days</option></select></label></div>',
    '<p data-lock-expiry class="form-help"></p>',
    '<label class="check-label" data-lock-restart hidden><input name="restartLock" type="checkbox">Restart this lock when saved</label></fieldset>',
    '<fieldset data-lock="schedule">', scheduleFields("lock"), '</fieldset>',
  ].join("");
}

export function value(form, name) {
  return form.elements.namedItem(name);
}

export function readFormSchedule(form, prefix) {
  return {
    start: value(form, prefix + "from").value, end: value(form, prefix + "to").value,
    days: [...form.querySelectorAll('input[name="' + prefix + 'day"]:checked')].map(day => Number(day.value)),
  };
}

export function setFormSchedule(form, prefix, schedule = defaultSchedule) {
  value(form, prefix + "from").value = schedule.start;
  value(form, prefix + "to").value = schedule.end;
  for (const day of form.querySelectorAll('input[name="' + prefix + 'day"]')) day.checked = schedule.days.includes(Number(day.value));
}

export function reveal(form, selector, active) {
  for (const group of form.querySelectorAll(selector)) {
    const [mode] = Object.values(group.dataset);
    group.hidden = group.disabled = mode !== active;
  }
}

export function showLock(form) {
  reveal(form, "[data-lock]", value(form, "lockMode").value);
  const limit = Number(value(form, "lockUnit").value);
  value(form, "lockLength").max = String(Math.floor(MAX_LOCK_SECONDS / limit));
}

export function paintLock(form, lock = { mode: "none" }) {
  value(form, "lockMode").value = lock.mode;
  const length = lock.seconds ?? (lock.minutes ?? 60) * 60;
  const unit = [86_400, 3600, 60, 1].find(divisor => length % divisor === 0);
  value(form, "lockLength").value = String(length / unit);
  value(form, "lockUnit").value = String(unit);
  value(form, "restartLock").checked = false;
  form.querySelector("[data-lock-restart]").hidden = lock.mode !== "timer";
  form.querySelector("[data-lock-expiry]").textContent = lock.mode === "timer"
    ? (lock.until > Date.now() ? "Ends " + calendarTime(lock.until) : "This timed lock has expired.")
    : "The lock starts when you save.";
  setFormSchedule(form, "lock", lock.schedule);
  showLock(form);
}

export function readFormLock(form) {
  const mode = value(form, "lockMode").value;
  if (mode === "schedule") return { mode, schedule: readFormSchedule(form, "lock") };
  if (mode === "timer") return { mode, seconds: value(form, "lockLength").valueAsNumber * Number(value(form, "lockUnit").value),
    restart: value(form, "restartLock").checked };
  return { mode };
}

export function formatSchedule(schedule) {
  const time = value => new Date("2000-01-01T" + value + ":00").toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const list = schedule.days.length === 7 ? "Daily" : schedule.days.map(day => days[day]).join(", ");
  return list + " · " + time(schedule.start) + "–" + time(schedule.end) + (schedule.end < schedule.start ? " overnight" : "");
}

export function formatTrigger(rule) {
  const { trigger, blockMinutes } = rule;
  if (trigger.kind === "schedule") return formatSchedule(trigger.schedule);
  const begins = trigger.kind === "time" ? "After " + duration(trigger.minutes * MINUTE) +
    (trigger.countMode === "continuous" ? " in one visit" : " across visits")
    : trigger.count + (trigger.count === 1 ? " launch" : " launches") + " in " + duration(trigger.minutes * MINUTE);
  const reset = trigger.countMode === "continuous"
    ? trigger.resetMinutes ? " · resets after " + duration(trigger.resetMinutes * MINUTE) + " away"
      : " · resets when you leave"
    : "";
  return begins + " · block for " + duration(blockMinutes * MINUTE) + reset;
}

export async function preparePhoto(file) {
  if (file.size > 18_000_000) throw new Error("Choose a photo smaller than 18 MB.");
  const { name, image } = await prepareImage(file, 1280);
  if (image.size > MAX_PHOTO_BYTES) throw new Error("Choose a smaller photo.");
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Couldn’t read this photo."));
    reader.readAsDataURL(image);
  });
  if (!url.startsWith("data:image/webp;base64,")) throw new Error("Couldn’t prepare a WebP photo in this browser.");
  return { name, data: url.slice(url.indexOf(",") + 1) };
}
