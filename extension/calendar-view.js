import { PHASE_LABELS, summarize } from "./analytics.js";
import { weekStart } from "./schedule.js";
import { daysInRange, isDay, localDay, monthEnd, offsetDay, phaseOf } from "./tracking.js";
import { byId, dateLabel, duration, element, rangeLabel, send, timeLabel } from "./view.js";

const shortMonth = new Intl.DateTimeFormat(undefined, { month: "short" });
const monthName = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const monthDayName = new Intl.DateTimeFormat(undefined, {
  weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
});
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const firstDay = "0001-01-01";

function calendarRange(day, mode) {
  if (mode === "month") {
    const from = `${day.slice(0, 7)}-01`;
    return { from, to: monthEnd(day), title: monthName.format(new Date(from)) };
  }
  if (mode === "year") {
    const year = day.slice(0, 4);
    return { from: `${year}-01-01`, to: `${year}-12-31`, title: year };
  }
  const from = weekStart(day);
  const to = offsetDay(from, 6);
  return { from, to, title: rangeLabel(from, to) };
}

function activitySummary(totals, exact = false) {
  return `${duration(totals.work, exact)} active · ${duration(totals.pause, exact)} short idle · ${duration(totals.idle, exact)} long idle`;
}

function dailyActivity(sessions) {
  const totals = new Map();
  for (const row of sessions) {
    const day = totals.get(row.day) ?? { work: 0, pause: 0, idle: 0 };
    day[phaseOf(row)] += row.end - row.start;
    totals.set(row.day, day);
  }
  return totals;
}

const notedDays = notes => new Set(notes.filter(note => note.text).map(note => note.day));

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

function monthGrid(from, to, sessions, notes, openDay) {
  const grid = element("div", "calendar-month");
  const totals = dailyActivity(sessions);
  const noted = notedDays(notes);
  const today = localDay();
  const leadingDays = (new Date(from).getUTCDay() + 6) % 7;
  grid.append(...weekdays.map(weekday => element("span", "calendar-month-weekday", weekday)));
  for (let number = 1; number <= Number(to.slice(8)); number += 1) {
    const day = from.slice(0, 8) + String(number).padStart(2, "0");
    const recorded = totals.get(day);
    const button = dayButton(day, "", openDay);
    if (number === 1) button.style.gridColumnStart = String(leadingDays + 1);
    if (day === today) button.setAttribute("aria-current", "date");
    button.toggleAttribute("data-note", noted.has(day));
    const summary = recorded ? activitySummary(recorded, true) : "No recorded activity";
    button.title = `${monthDayName.format(new Date(day))} · ${summary}${noted.has(day) ? " · Day note" : ""}`;
    button.setAttribute("aria-label", `${button.title}. Open Timeline`);

    const caption = element("time", "", String(number));
    caption.dateTime = day;
    button.append(caption);
    if (recorded) {
      const bar = element("span", "calendar-month-activity");
      bar.setAttribute("aria-hidden", "true");
      for (const [phase, elapsed] of Object.entries(recorded)) {
        if (elapsed <= 0) continue;
        const segment = element("span", phase);
        segment.style.flexGrow = String(elapsed);
        bar.append(segment);
      }
      button.append(element("span", "calendar-month-time", `${duration(recorded.work)} active`), bar);
    }
    grid.append(button);
  }
  return grid;
}

function yearGrid(from, to, sessions, notes, openDay) {
  const grid = element("div", "calendar-year");
  const totals = dailyActivity(sessions);
  const noted = notedDays(notes);
  const first = weekStart(from);
  const colors = [0, 1, 2, 4, 6];
  for (let day = first; day <= to; day = offsetDay(day, 1)) {
    if (day < from) {
      grid.append(element("span"));
      continue;
    }
    const minutes = (totals.get(day)?.work ?? 0) / 60_000;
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
  const previous = byId("calendar-previous");
  const next = byId("calendar-next");

  async function load() {
    if (!visible) return;
    const period = mode;
    const { from, to, title } = calendarRange(day, period);
    const token = ++request;
    byId("calendar-title").textContent = title;
    previous.disabled = from <= firstDay;
    next.disabled = to >= localDay();
    previous.setAttribute("aria-label", `Previous ${period}`);
    next.setAttribute("aria-label", `Next ${period}`);
    feedback.textContent = "Loading activity…";
    if (lastRange !== from + "/" + to) body.replaceChildren();
    try {
      const { sessions, notes = [] } = await send("report", { from, to });
      if (token !== request) return;
      let grid;
      if (period === "month") grid = monthGrid(from, to, sessions, notes, openDay);
      else if (period === "year") grid = yearGrid(from, to, sessions, notes, openDay);
      else grid = weekGrid(from, sessions, notes, openDay, openEntry, openNote);
      body.replaceChildren(grid);
      lastRange = from + "/" + to;
      const { totals } = summarize(sessions);
      feedback.textContent = period === "year"
        ? `${duration(totals.work)} active · stronger color shows more active time`
        : activitySummary(totals);
    } catch (error) {
      if (token === request) feedback.textContent = error.message;
    }
  }

  function step(amount) {
    let target;
    if (mode === "week") target = offsetDay(day, amount * 7);
    else if (mode === "month") {
      const last = monthEnd(day, amount);
      const date = Math.min(Number(day.slice(8)), Number(last.slice(8)));
      target = last.slice(0, 8) + String(date).padStart(2, "0");
    } else target = String(Number(day.slice(0, 4)) + amount).padStart(4, "0") + "-01-01";
    if (!isDay(target) || target < firstDay) return;
    const today = localDay();
    day = target > today ? today : target;
    load();
  }

  previous.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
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
