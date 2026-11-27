import { localDay, offsetDay } from "./tracking.js";

const element = id => document.getElementById(id);
const popup = document.body.classList.contains("popup");
const sitesList = element("sites");
const totalLabel = element("total");
const dateInput = element("day");
const exportButton = element("export");
const formatTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
let currentDay = localDay();
let sessions = [];
let requestNumber = 0;

function duration(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  if (hours) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${seconds}s`;
}

function text(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

function renderSites(sites, total) {
  const ranked = Array.from(sites).sort((a, b) => b[1] - a[1]);
  const rows = (popup ? ranked.slice(0, 3) : ranked).map(([site, milliseconds]) => {
    const item = document.createElement("li");
    const pair = document.createElement("div");
    pair.className = "site-line";
    pair.append(text("span", "site-name", site), text("span", "duration", duration(milliseconds)));
    item.append(pair);
    const bar = document.createElement("progress");
    bar.max = total;
    bar.value = milliseconds;
    bar.setAttribute("aria-label", `${site} share of tracked time`);
    item.append(bar);
    return item;
  });
  sitesList.replaceChildren(...rows);
  element("empty-sites").hidden = rows.length > 0;
}

function renderTimeline() {
  const rows = sessions.map(session => {
    const item = document.createElement("li");
    const interval = document.createElement("div");
    const start = formatTime.format(session.start);
    const end = formatTime.format(session.end);
    interval.append(
      text("span", "site-name", session.site),
      text("span", "time-range", `${start} – ${end}`),
    );
    item.append(interval, text("span", "duration", duration(session.end - session.start)));
    return item;
  });
  element("timeline").replaceChildren(...rows);
  element("empty-timeline").hidden = rows.length > 0;
}

function render(data) {
  sessions = data.sessions;
  const sites = new Map();
  let total = 0;
  for (const session of sessions) {
    const elapsed = session.end - session.start;
    total += elapsed;
    sites.set(session.site, (sites.get(session.site) ?? 0) + elapsed);
  }
  totalLabel.textContent = duration(total);
  renderSites(sites, total);

  if (popup) {
    const labels = {
      tracking: `Tracking ${data.site}`,
      idle: "Paused · five minutes idle",
      locked: "Paused · device locked",
      unfocused: "Paused · browser out of focus",
      "browser-page": "Paused · open a website to track",
      private: "Paused · private window",
    };
    const status = element("status");
    status.textContent = labels[data.status];
    status.classList.toggle("is-tracking", data.status === "tracking");
    status.title = labels[data.status];
  } else {
    element("site-count").textContent = sites.size;
    element("session-count").textContent = sessions.length;
    element("error").hidden = true;
    exportButton.disabled = sessions.length === 0;
    renderTimeline();
  }
}

async function load() {
  const day = popup ? localDay() : currentDay;
  const request = ++requestNumber;
  try {
    const data = await chrome.runtime.sendMessage({ type: "day", day });
    if (request !== requestNumber) return;
    if (!data?.ok) throw new Error("Tracker unavailable");
    render(data);
  } catch {
    if (request !== requestNumber) return;
    if (popup) element("status").textContent = "Couldn’t read the timer";
    else element("error").hidden = false;
  }
}

function selectDay(day) {
  currentDay = day;
  const today = localDay();
  dateInput.value = currentDay;
  dateInput.max = today;
  element("next").disabled = currentDay >= today;
  exportButton.disabled = true;
  load();
}

function exportCsv() {
  const csvField = value => `"${value.replaceAll('"', '""')}"`;
  const rows = sessions.map(({ site, start, end }) => {
    const safeSite = /^[=+\-@]/.test(site) ? "'" + site : site;
    return [
      csvField(safeSite),
      new Date(start).toISOString(),
      new Date(end).toISOString(),
      ((end - start) / 1000).toFixed(3),
    ].join(",");
  });
  const file = new Blob([["website,start_utc,end_utc,duration_seconds", ...rows].join("\r\n") + "\r\n"], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `web-time-${currentDay}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

if (popup) {
  element("open-dashboard").addEventListener("click", async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
    window.close();
  });
  load();
  setInterval(load, 2000);
} else {
  dateInput.addEventListener("change", () => {
    selectDay(dateInput.validity.valid ? dateInput.value : currentDay);
  });
  element("previous").addEventListener("click", () => selectDay(offsetDay(currentDay, -1)));
  element("next").addEventListener("click", () => selectDay(offsetDay(currentDay, 1)));
  exportButton.addEventListener("click", exportCsv);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) selectDay(currentDay);
  });
  selectDay(currentDay);
}
