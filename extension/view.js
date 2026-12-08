import { PHASE_LABELS } from "./analytics.js";
import { paintSiteIcon } from "./site-icons.js";
import { phaseOf } from "./tracking.js";
import { sessionCategory } from "./preferences.js";

export const byId = id => document.getElementById(id);

export function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

export function symbol(name) {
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
  return data?.status === "break" && (data.observedAt ?? Date.now()) < data.breakWorkUntil;
}

export function timerStatus(data) {
  const labels = {
    tracking: data.app || data.site ? "Tracking " + (data.app || data.site) : "Tracking",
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
    if (at >= (data.breakSkipAt ?? Infinity)) {
      return { label: "Idle maximum reached", detail: staged ? "Time after the maximum is skipped." : "This gap will be skipped." };
    }
    const elapsed = Number.isFinite(data.breakStarted) ? " · " + duration(Math.max(0, at - data.breakStarted), true) : "";
    if (idleCountsAsWork(data)) {
      const remaining = duration(data.breakWorkUntil - at, true);
      return { label: "Idle counted as work" + elapsed, detail: `Counts as Active work for another ${remaining}.` };
    }
    const phase = data.breakType || (at < data.pauseUntil ? "Short idle" : "Long idle");
    return { label: "Break in progress" + elapsed, detail: staged ? phase : phase + " if you return now" };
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
  const reply = await chrome.runtime.sendMessage({ type, ...fields });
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

function csv(value) {
  const text = /^[\t\r\n]/.test(value) || /^[=+\-@＝＋－＠]/.test(value.trimStart()) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function exportCsv(sessions, from, to, categories) {
  const rows = sessions.map(row => [
    csv(row.site),
    csv(PHASE_LABELS[phaseOf(row)]),
    new Date(row.start).toISOString(),
    new Date(row.end).toISOString(),
    ((row.end - row.start) / 1000).toFixed(3),
    csv(row.label ?? ""),
    csv(sessionCategory(row, categories)),
    csv(row.note ?? ""),
    csv(row.tabTitle ?? ""),
    csv(row.app ?? ""),
    csv(row.project ?? ""),
    csv((row.tags ?? []).join(", ")),
    csv(row.breakType ?? ""),
  ].join(","));
  const content = ["website,phase,start_utc,end_utc,duration_seconds,label,category,notes,tab_title,application,project,tags,break_type", ...rows].join("\r\n") + "\r\n";
  const range = from === to ? from : `${from}_to_${to}`;
  download(content, `work-and-away-${range}.csv`, "text/csv;charset=utf-8");
}
