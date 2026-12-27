import { paintSiteIcon } from "./site-icons.js";
import { isBackupAction, transferBackup } from "./backup-transfer.js";
import { elapsedOf, hasDuration } from "./tracking.js";

export const byId = id => document.getElementById(id);

export function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

export function symbol(name) {
  const template = byId("icon-" + name);
  if (template) return template.content.firstElementChild.cloneNode(true);
  const node = element("span", "icon", name);
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function duration(milliseconds, secondsVisible = false) {
  const seconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  const parts = [];
  if (hours) parts.push(`${hours}h`);
  if (minutes || hours) parts.push(`${minutes}m`);
  if (secondsVisible || !parts.length) parts.push(`${remainder}s`);
  return parts.join(" ");
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fullDate = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "long", day: "numeric", year: "numeric" });
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
const hourFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric" });

export const dateLabel = (day, long = false) => (long ? fullDate : shortDate).format(new Date(`${day}T12:00:00`));
export const timeLabel = timestamp => clock.format(timestamp);
export function sessionTime(row) {
  if (row.start === undefined) return "";
  return row.end === undefined ? timeLabel(row.start) : `${timeLabel(row.start)} – ${timeLabel(row.end)}`;
}
export const sessionDuration = row => hasDuration(row) ? duration(elapsedOf(row), true) : "";
export const hourLabel = hour => hourFormat.format(new Date(2026, 5, 16, hour));
export function rangeLabel(from, to) {
  if (from === to) return dateLabel(from, true);
  const year = from.slice(0, 4);
  const endYear = to.slice(0, 4);
  const start = year === endYear ? dateLabel(from) : `${dateLabel(from)}, ${year}`;
  return `${start} – ${dateLabel(to)}, ${endYear}`;
}

const shortClock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayClock = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
export const calendarTime = timestamp => dayClock.format(timestamp);

export function idleCountsAsWork(data) {
  return data?.status === "break" && !data.personal && (data.observedAt ?? Date.now()) < data.breakWorkUntil;
}

export function timerStatus(data) {
  const labels = {
    tracking: data.personal ? "Personal · " + (data.app || data.site) :
      data.app || data.site ? "Tracking " + (data.app || data.site) : "Tracking",
    idle: "Not working / Idle",
    locked: "Device locked",
    unfocused: "Browser out of focus",
    manual: "Tracking paused",
    "offline-work": "Clocked in offline",
    excluded: "This website is excluded",
    "browser-page": "Open a website to start tracking",
    private: "Private window",
  };
  if (data.status === "break") {
    const at = data.observedAt ?? Date.now();
    const staged = data.breakWorkUntil !== undefined;
    const maximum = data.breakSkipAt ?? Infinity;
    if (data.breakWhole ? at > maximum : at >= maximum) {
      return { label: "Idle maximum reached", detail: !data.breakWhole && staged ? "Time after the maximum is skipped." : "This entire gap will not be logged." };
    }
    const elapsed = Number.isFinite(data.breakStarted) ? " · " + duration(Math.max(0, at - data.breakStarted), true) : "";
    if (data.personal) {
      return { label: "Personal break" + elapsed, detail: "Excluded from work totals and earnings." };
    }
    if (idleCountsAsWork(data)) {
      const remaining = duration(data.breakWorkUntil - at, true);
      return data.breakWhole
        ? { label: "Idle in progress" + elapsed, detail: "Active work if you return now. Finalized when the gap ends." }
        : { label: "Idle counted as work" + elapsed, detail: `Counts as Active work for another ${remaining}.` };
    }
    const phase = at < data.pauseUntil ? "Short idle" : "Long idle";
    const named = data.breakType ? `${data.breakType} · ${phase}` : phase;
    return { label: "Break in progress" + elapsed,
      detail: data.breakWhole ? named + " if you return now. Finalized when the gap ends."
        : staged ? data.breakType || phase : (data.breakType || phase) + " if you return now" };
  }
  if (data.status === "manual" && data.preferences?.pausedUntil) {
    return { label: "Tracking paused", detail: "Resumes " + calendarTime(data.preferences.pausedUntil) };
  }
  if (data.status === "scheduled") {
    return { label: "Outside tracking hours", detail: data.nextStart ? "Next window " + calendarTime(data.nextStart) : "" };
  }
  const override = data.preferences?.overrideUntil;
  return {
    label: labels[data.status] ?? "Tracking status unavailable",
    detail: override > (data.observedAt ?? Date.now()) ? "Override until " + shortClock.format(override) : "",
  };
}

export function overrideAction(data) {
  if (data.preferences?.overrideUntil > (data.observedAt ?? Date.now())) return "End override";
  return data.status === "scheduled" ? "Track for 1 hour" : "";
}

export function backupIsDue(data) {
  return Number.isFinite(data.backupNextAt) && data.backupNextAt <= (data.observedAt ?? Date.now());
}

export function siteMark(site) {
  const hue = Array.from(site).reduce((hash, letter) => (hash * 31 + letter.charCodeAt(0)) % 360, 0);
  const mark = element("span", "site-mark");
  mark.dataset.site = site;
  paintSiteIcon(mark, site);
  mark.style.setProperty("--site-hue", hue);
  mark.setAttribute("aria-hidden", "true");
  return mark;
}

export async function send(type, fields) {
  const request = { type, ...fields };
  const reply = await (isBackupAction(type) ? transferBackup(request) : chrome.runtime.sendMessage(request));
  if (!reply?.ok) throw new Error(reply?.error || "Couldn’t reach the timer. Try opening it again.");
  return reply;
}

let themePreference = "system";
const mediaTheme = window.matchMedia("(prefers-color-scheme: dark)");

export const deviceTheme = () => mediaTheme.matches ? "dark" : "light";
export const onDeviceThemeChange = listener => mediaTheme.addEventListener("change", listener);

function paintTheme() {
  const theme = themePreference === "system" ? deviceTheme() : themePreference;
  document.documentElement.dataset.theme = theme;
}

mediaTheme.addEventListener("change", paintTheme);

export function setTheme(theme) {
  themePreference = theme;
  paintTheme();
}

paintTheme();

export function download(contents, filename, mimeType) {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const link = element("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const decimalHours = elapsed => (elapsed / 3_600_000).toFixed(2);

export async function copyHoursField(field, message, { current, success = "Hours copied.", hide = false }) {
  const value = field.value;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    if (!current() || field.value !== value) return;
    if (hide) field.hidden = true;
    message.textContent = success;
  } catch {
    if (!current() || field.value !== value) return;
    field.hidden = false;
    field.focus();
    field.select();
    message.textContent = "Copy the selected hours using your keyboard.";
  }
}

