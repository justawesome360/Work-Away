import { FIRST_DAY, shiftDate, totalsWeek } from "./totals-weeks.js";
import { daysInRange, isDay, localDay, monthEnd } from "./tracking.js";
import { byId } from "./view.js";

const periods = ["day", "week", "month", "year"];

function modeFor(preset) {
  if (preset === "today") return "day";
  if (preset === "week" || preset === "month") return "recent";
  return preset.replace(/^calendar-/, "");
}

function periodRange(mode, day, weeks) {
  if (mode === "week") return totalsWeek(day, weeks);
  if (mode === "month") return { from: `${day.slice(0, 7)}-01`, to: monthEnd(day) };
  if (mode === "year") {
    const year = day.slice(0, 4);
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
  return { from: day, to: day };
}

export function bindTimelineRange(currentRange, setRange) {
  const modes = byId("timeline-ranges");
  const buttons = Array.from(modes.querySelectorAll("[data-timeline-period]"));
  const picker = byId("timeline-period-picker");
  const previous = byId("timeline-range-previous");
  const next = byId("timeline-range-next");
  const current = byId("timeline-range-current");
  const date = byId("timeline-range-date");
  const month = byId("timeline-range-month");
  const year = byId("timeline-range-year");
  const recentForm = byId("timeline-recent-form");
  const days = byId("timeline-recent-days");
  const error = byId("timeline-recent-error");
  let lastDays = 7;

  function render(active) {
    const { from, to, preset } = currentRange();
    const mode = modeFor(preset);
    modes.hidden = !active;
    picker.hidden = !active || !periods.includes(mode);
    recentForm.hidden = !active || mode !== "recent";
    if (!active) return;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.timelinePeriod === mode));
    const today = localDay();
    if (!recentForm.hidden) {
      lastDays = daysInRange(from, to);
      days.value = String(lastDays);
      days.max = String(daysInRange(FIRST_DAY, today));
    }
    if (picker.hidden) return;
    date.hidden = mode === "month" || mode === "year";
    month.hidden = mode !== "month";
    year.hidden = mode !== "year";
    date.value = from;
    month.value = from.slice(0, 7);
    year.value = String(Number(from.slice(0, 4)));
    date.max = today;
    month.max = today.slice(0, 7);
    year.max = today.slice(0, 4);
    date.setAttribute("aria-label", mode === "week" ? "Week of" : "Date");
    previous.setAttribute("aria-label", `Previous ${mode}`);
    next.setAttribute("aria-label", `Next ${mode}`);
    previous.disabled = from <= FIRST_DAY;
    next.disabled = current.disabled = to >= today;
    current.textContent = mode === "day" ? "Today" : `This ${mode}`;
  }

  function selectPeriod(mode, day) {
    const today = localDay();
    if (!isDay(day) || day < FIRST_DAY || day > today) {
      render(true);
      return;
    }
    const { from, to } = periodRange(mode, day, currentRange().weeks);
    const preset = mode === "day" ? (day === today ? "today" : "day") : `calendar-${mode}`;
    setRange(from, to > today ? today : to, preset);
  }

  function selectRecent(count) {
    const today = localDay();
    const max = daysInRange(FIRST_DAY, today);
    if (!Number.isSafeInteger(count) || count < 1 || count > max) {
      error.textContent = `Enter a whole number from 1 to ${max.toLocaleString()}.`;
      error.hidden = false;
      return;
    }
    error.hidden = true;
    error.textContent = "";
    setRange(shiftDate(today, 1 - count), today, "recent");
  }

  function browse(offset) {
    const { from, to, preset } = currentRange();
    const edge = offset < 0 ? from : to;
    if (offset < 0 ? edge <= FIRST_DAY : edge >= localDay()) return;
    selectPeriod(modeFor(preset), shiftDate(edge, offset));
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const mode = button.dataset.timelinePeriod;
      if (mode === "recent") {
        selectRecent(lastDays);
        days.focus();
        days.select();
      } else {
        const { to } = currentRange();
        const today = localDay();
        selectPeriod(mode, to > today ? today : to);
      }
    });
  }
  previous.addEventListener("click", () => browse(-1));
  next.addEventListener("click", () => browse(1));
  current.addEventListener("click", () => selectPeriod(modeFor(currentRange().preset), localDay()));
  date.addEventListener("change", () => selectPeriod(modeFor(currentRange().preset), date.value));
  month.addEventListener("change", () => selectPeriod("month", `${month.value}-01`));
  year.addEventListener("change", () => selectPeriod("year", `${year.value.padStart(4, "0")}-01-01`));
  days.addEventListener("input", () => {
    error.hidden = true;
    error.textContent = "";
  });
  recentForm.addEventListener("submit", event => {
    event.preventDefault();
    selectRecent(days.valueAsNumber);
  });

  return {
    render,
    refresh(previousDay) {
      const { from, to, preset, weeks } = currentRange();
      const today = localDay();
      if (preset === "recent" && to !== today) {
        selectRecent(daysInRange(from, to));
        return true;
      }
      if (!preset.startsWith("calendar-")) return false;
      const range = periodRange(modeFor(preset), to === previousDay ? today : from, weeks);
      const end = range.to > today ? today : range.to;
      if (range.from === from && end === to) return false;
      setRange(range.from, end, preset);
      return true;
    },
  };
}
