import { PHASE_LABELS, summarize } from "./analytics.js";
import { weekStart } from "./schedule.js";
import { daysInRange, localDay, offsetDay, phaseOf } from "./tracking.js";
import { byId, dateLabel, duration, element, rangeLabel, send, timeLabel } from "./view.js";

const shortMonth = new Intl.DateTimeFormat(undefined, { month: "short" });
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function dayButton(day, caption, openDay) {
  const button = element("button", "calendar-day-button", caption);
  button.type = "button";
  button.addEventListener("click", () => openDay(day));
  return button;
}

function weekGrid(from, sessions, notes, openDay, openEntry, openNote) {
  const table = element("div", "calendar-week");
  const axis = element("div", "calendar-axis");
  for (let hour = 0; hour <= 24; hour += 3) {
    const time = element("span", "", String(hour).padStart(2, "0") + ":00");
    time.style.top = `${hour / 24 * 100}%`;
    axis.append(time);
  }
  const axisColumn = element("div", "calendar-axis-column");
  axisColumn.append(element("div", "calendar-day-heading"), axis);
  table.append(axisColumn);
  weekdays.forEach((weekday, index) => {
    const day = offsetDay(from, index);
    const column = element("div", "calendar-day");
    const heading = element("div", "calendar-day-heading");
    const dayLink = dayButton(day, weekday + " " + dateLabel(day), openDay);
    if (day === localDay()) dayLink.setAttribute("aria-current", "date");
    const note = notes.find(item => item.day === day && item.text);
    const noteButton = element("button", "button subtle small", note ? "View note" : "Add note");
    noteButton.type = "button";
    noteButton.title = note?.text || "Add a day note";
    noteButton.setAttribute("aria-label", noteButton.textContent + " for " + dateLabel(day, true));
    noteButton.addEventListener("click", () => openNote(day));
    heading.append(dayLink, noteButton);
    const track = element("div", "calendar-day-track");
    const start = Date.parse(day + "T00:00:00");
    const span = Date.parse(offsetDay(day, 1) + "T00:00:00") - start;
    // Short sessions are still available through the full day’s Timeline.
    for (const row of sessions.filter(item => item.day === day)) {
      const phase = phaseOf(row);
      const label = row.label || row.breakType || row.site || row.app || PHASE_LABELS[phase];
      const block = element("button", `calendar-session ${phase}`, label);
      block.type = "button";
      block.title = `${label} · ${timeLabel(row.start)} – ${timeLabel(row.end)} · ${duration(row.end - row.start, true)}`;
      if (row.inProgress) block.title += " · Clocked in";
      block.disabled = row.inProgress === true;
      block.setAttribute("aria-label", block.title);
      block.style.top = `${(row.start - start) / span * 100}%`;
      block.style.height = `${(row.end - row.start) / span * 100}%`;
      block.addEventListener("click", () => openEntry(row, day));
      track.append(block);
    }
    column.append(heading, track);
    table.append(column);
  });
  return table;
}

function yearGrid(from, to, sessions, notes, openDay) {
  const grid = element("div", "calendar-year");
  const totals = new Map();
  for (const row of sessions) {
    if (phaseOf(row) === "work") totals.set(row.day, (totals.get(row.day) ?? 0) + row.end - row.start);
  }
  const noted = new Set(notes.filter(note => note.text).map(note => note.day));
  const first = weekStart(from);
  const colors = [0, 1, 2, 4, 6];
  for (let day = first; day <= to; day = offsetDay(day, 1)) {
    if (day < from) {
      grid.append(element("span"));
      continue;
    }
    const minutes = (totals.get(day) ?? 0) / 60_000;
    const density = minutes === 0 ? 0 : 1 + colors.slice(1).filter(hours => minutes >= hours * 60).length;
    const button = dayButton(day, "", openDay);
    button.title = dateLabel(day, true) + " · " + duration(minutes * 60_000) + " active" + (noted.has(day) ? " · day note" : "");
    button.setAttribute("aria-label", button.title);
    button.dataset.level = density;
    button.toggleAttribute("data-note", noted.has(day));
    if (day === localDay()) button.setAttribute("aria-current", "date");
    grid.append(button);
  }
  const months = element("div", "calendar-year-months");
  months.ariaHidden = "true";
  for (let i = 0; i < 12; i += 1) {
    const date = new Date(`${from.slice(0, 4)}-${String(i + 1).padStart(2, "0")}-01T12:00:00`);
    const month = element("span", "", shortMonth.format(date));
    month.style.gridColumn = 1 + Math.floor((daysInRange(first, localDay(date)) - 1) / 7);
    months.append(month);
  }
  const view = element("div", "calendar-year-view");
  view.append(months, grid);
  return view;
}

export function bindCalendar({ openDay, openEntry, openNote }) {
  let mode = "week";
  let day = localDay();
  let request = 0;
  let lastRange;
  let visible = false;
  const body = byId("calendar-content");
  const feedback = byId("calendar-feedback");

  async function load() {
    if (!visible) return;
    const year = day.slice(0, 4);
    const from = mode === "year" ? year + "-01-01" : weekStart(day);
    const to = mode === "year" ? year + "-12-31" : offsetDay(from, 6);
    const period = mode;
    const token = ++request;
    byId("calendar-title").textContent = mode === "year" ? year : rangeLabel(from, to);
    const today = localDay();
    byId("calendar-next").disabled = mode === "year" ? year >= today.slice(0, 4) : to >= today;
    feedback.textContent = "Loading activity…";
    if (lastRange !== from + "/" + to) body.replaceChildren();
    try {
      const { sessions, notes = [] } = await send("report", { from, to });
      if (token !== request) return;
      body.replaceChildren(period === "year" ? yearGrid(from, to, sessions, notes, openDay)
        : weekGrid(from, sessions, notes, openDay, openEntry, openNote));
      lastRange = from + "/" + to;
      const { totals } = summarize(sessions);
      feedback.textContent = period === "year"
        ? `${duration(totals.work)} active · stronger color shows more active time`
        : `${duration(totals.work)} active · ${duration(totals.pause)} short idle · ${duration(totals.idle)} long idle`;
    } catch (error) {
      if (token === request) feedback.textContent = error.message;
    }
  }

  function step(amount) {
    day = mode === "week" ? offsetDay(day, amount * 7)
      : String(Number(day.slice(0, 4)) + amount).padStart(4, "0") + "-01-01";
    load();
  }

  byId("calendar-previous").addEventListener("click", () => step(-1));
  byId("calendar-next").addEventListener("click", () => step(1));
  byId("calendar-today").addEventListener("click", () => { day = localDay(); load(); });
  for (const button of document.querySelectorAll("[data-calendar-mode]")) {
    button.addEventListener("click", () => {
      mode = button.dataset.calendarMode;
      for (const option of document.querySelectorAll("[data-calendar-mode]")) {
        option.setAttribute("aria-pressed", String(option === button));
      }
      load();
    });
  }
  return {
    show(active) {
      if (visible === active) return;
      visible = active;
      if (visible) load();
      else request += 1;
    },
    load,
  };
}
