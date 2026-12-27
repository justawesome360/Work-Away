import { FIRST_DAY, readTotalsWeeks, shiftDate, totalsWeek } from "./totals-weeks.js";
import { daysInRange, elapsedOf, isDay, localDay, offsetDay, phaseOf } from "./tracking.js";
import { byId, copyHoursField, decimalHours, duration, element, rangeLabel, send } from "./view.js";

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });
const groupLabels = { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" };
const pageSize = 56;
const zeroTime = { work: 0, pause: 0, idle: 0 };
function periodStart(day, period, weeks) {
  if (period === "day") return day;
  if (period === "week") return totalsWeek(day, weeks).from;
  if (period === "month") return `${day.slice(0, 7)}-01`;
  return `${day.slice(0, 4)}-01-01`;
}

function movePeriod(start, period, offset) {
  if (period === "day") return offsetDay(start, offset);
  const date = new Date(`${start}T12:00:00`);
  if (period === "year") date.setFullYear(date.getFullYear() + offset);
  else date.setMonth(date.getMonth() + offset);
  return localDay(date);
}

function groupCount(from, to, unit) {
  if (unit === "day") return daysInRange(from, to);
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  if (unit === "year") return years + 1;
  return years * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
}

function summarizePeriod(sessions, unit, weeks) {
  const totals = { ...zeroTime };
  const groups = new Map();
  const groupKeys = new Map();
  for (const row of sessions) {
    let key = groupKeys.get(row.day);
    if (!key) {
      key = periodStart(row.day, unit, weeks);
      groupKeys.set(row.day, key);
    }
    const phase = phaseOf(row);
    const elapsed = elapsedOf(row);
    totals[phase] += elapsed;
    if (row.through && periodStart(row.through, unit, weeks) !== key) continue;
    const group = groups.get(key) ?? { ...zeroTime };
    group[phase] += elapsed;
    groups.set(key, group);
  }
  return { totals, groups };
}

export function bindTotals(saveWeeks, openRange) {
  const modes = document.querySelectorAll("[data-totals-period]");
  const week = byId("totals-week");
  const month = byId("totals-month");
  const year = byId("totals-year");
  const customFrom = byId("totals-from");
  const customTo = byId("totals-to");
  const groupButtons = document.querySelectorAll("[data-totals-group]");
  const weekOptions = byId("totals-week-options");
  const weekMode = byId("totals-week-mode");
  const weekday = byId("totals-weekday");
  const monthDay = byId("totals-month-day");
  const weekFeedback = byId("totals-week-feedback");
  const previous = byId("totals-previous");
  const next = byId("totals-next");
  const current = byId("totals-current");
  const shortBreaks = byId("totals-include-short");
  const longIdle = byId("totals-include-long");
  const decimal = byId("totals-decimal");
  const copy = byId("totals-copy");
  const feedback = byId("totals-copy-feedback");
  const days = byId("totals-days");
  const dailyText = byId("totals-daily-text");
  const copyDays = byId("totals-copy-days");
  const hoursOnly = byId("totals-hours-only");
  const dailyFeedback = byId("totals-daily-feedback");
  const pager = byId("totals-pages");
  const less = byId("totals-less");
  const more = byId("totals-more");
  const status = byId("totals-status");
  const today = localDay();
  let weeks = readTotalsWeeks();
  const selected = { week: today, month: today, year: today, custom: { from: totalsWeek(today, weeks).from, to: today } };
  let period = "week";
  let selectedGroup;
  let visible = false;
  let renderedOn = today;
  let range;
  let loadingRange;
  let sessions;
  let report;
  let grouping;
  let tilePage = 0;
  let tiles = [];

  const groupUnit = () => selectedGroup ?? (period === "year" ? "month" : "day");

  function renderWeekOptions() {
    weekOptions.hidden = period !== "week" && groupUnit() !== "week";
    weekMode.value = weeks.mode;
    weekday.value = String(weeks.weekday);
    monthDay.value = String(weeks.monthDay);
    const monthly = weeks.mode === "month";
    weekday.hidden = monthly;
    byId("totals-month-day-field").hidden = !monthly;
    byId("totals-month-anchor-help").hidden = !monthly;
  }

  function showStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function clearCopyFeedback() {
    feedback.textContent = "";
    dailyFeedback.textContent = "";
    dailyText.hidden = true;
    dailyText.value = "";
  }

  function includedTime({ work, pause, idle } = zeroTime) {
    return work + (shortBreaks.checked ? pause : 0) + (longIdle.checked ? idle : 0);
  }

  function groupIso(key) {
    if (grouping.unit === "month") return key.slice(0, 7);
    if (grouping.unit === "year") return key.slice(0, 4);
    return key < range.from ? range.from : key;
  }

  function groupLabel(key, end) {
    const iso = groupIso(key);
    if (grouping.unit === "week") {
      return rangeLabel(iso, end > range.to ? range.to : end);
    }
    if (grouping.unit === "year") return iso;
    const date = new Date(`${key}T12:00:00`);
    return (grouping.unit === "month" ? monthFormat : dayFormat).format(date);
  }

  function renderTiles() {
    tiles = [];
    const { first, count, unit, weekly } = grouping;
    const start = tilePage * pageSize;
    const stop = Math.min(count, start + pageSize);
    const today = localDay();
    const last = range.to > today ? today : range.to;
    const currentKey = periodStart(today, unit, weeks);
    for (let i = start; i < stop; i += 1) {
      const key = weekly ? weekly[i].from : movePeriod(first, unit, i);
      const tile = element("li");
      const button = element("button", "totals-day");
      button.type = "button";
      const from = key < range.from ? range.from : key;
      const end = weekly ? weekly[i].to : shiftDate(movePeriod(key, unit, 1), -1);
      const to = end > last ? last : end;
      button.disabled = from > today;
      if (!button.disabled) {
        button.title = "Open in Timeline · " + rangeLabel(from, to);
        button.addEventListener("click", () => openRange(from, to));
      }
      const date = element("time", "", groupLabel(key, weekly?.[i].to));
      date.dateTime = groupIso(key);
      if (key === currentKey && today >= range.from && today <= range.to) tile.setAttribute("aria-current", "date");
      const amount = element("strong", "totals-day-duration");
      const hours = element("span", "totals-day-hours");
      button.append(date, amount, hours);
      tile.append(button);
      tiles.push({ key, tile, amount, hours });
    }
    days.replaceChildren(...tiles.map(({ tile }) => tile));
    pager.hidden = count <= pageSize;
    less.disabled = start === 0;
    more.disabled = stop === count;
    byId("totals-page-count").textContent = `${start + 1}–${stop} of ${count.toLocaleString()}`;
  }

  function groupRows() {
    const { first, count, unit, weekly } = grouping;
    const rows = [];
    for (let i = 0; i < count; i += 1) {
      const key = weekly ? weekly[i].from : movePeriod(first, unit, i);
      const value = decimalHours(includedTime(report.groups.get(key)));
      rows.push(hoursOnly.checked ? value : `${groupIso(key)}\t${value}`);
    }
    return rows.join("\n");
  }

  function renderHours() {
    const totals = report?.totals;
    const elapsed = includedTime(totals);
    byId("totals-duration").textContent = totals ? duration(elapsed, true) : "—";
    for (const kind of ["work", "pause", "idle"]) {
      byId(`totals-${kind}`).textContent = totals ? duration(totals[kind], true) : "—";
    }
    const totalHours = totals ? decimalHours(elapsed) : "";
    if (decimal.value !== totalHours) decimal.value = totalHours;
    copy.disabled = !totals;

    for (const { key, amount, hours } of tiles) {
      const elapsed = includedTime(report?.groups.get(key));
      const value = report ? decimalHours(elapsed) : "";
      const display = report ? duration(elapsed, true) : "—";
      const decimalLabel = report ? `${value} hours` : "";
      if (amount.textContent !== display) amount.textContent = display;
      if (hours.textContent !== decimalLabel) hours.textContent = decimalLabel;
    }
    if (report && (grouping.count <= pageSize || !dailyText.hidden)) {
      const text = groupRows();
      if (dailyText.value !== text) dailyText.value = text;
    }
    copyDays.disabled = !report;
  }

  function renderGrouping() {
    const unit = groupUnit();
    for (const button of groupButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.totalsGroup === unit));
    }
    renderWeekOptions();
    const first = periodStart(range.from, unit, weeks);
    const last = periodStart(range.to, unit, weeks);
    if (unit === "week") {
      const weekly = [];
      for (let day = range.from; day <= range.to;) {
        const span = totalsWeek(day, weeks);
        weekly.push(span);
        day = shiftDate(span.to, 1);
      }
      grouping = { unit, first, weekly, count: weekly.length };
    } else {
      grouping = { unit, first, count: groupCount(first, last, unit) };
    }
    tilePage = 0;
    const name = `${groupLabels[unit]} hours`;
    byId("totals-daily-heading").textContent = name;
    copyDays.textContent = `Copy ${name.toLowerCase()}`;
    clearCopyFeedback();
    if (sessions) report = summarizePeriod(sessions, unit, weeks);
    renderTiles();
    renderHours();
  }

  function renderPeriod(regroup = false) {
    const date = localDay();
    if (renderedOn !== date) {
      for (const unit of ["week", "month", "year"]) {
        if (periodStart(selected[unit], unit, weeks) === periodStart(renderedOn, unit, weeks)) selected[unit] = date;
      }
      regroup = true;
    }
    renderedOn = date;
    const custom = period === "custom";
    const weekRange = period === "week" ? totalsWeek(selected.week, weeks) : undefined;
    const from = custom ? selected.custom.from : weekRange?.from ?? periodStart(selected[period], period, weeks);
    const to = custom ? selected.custom.to : weekRange?.to ?? offsetDay(movePeriod(from, period, 1), -1);
    const label = rangeLabel(from, to);
    const rangeText = byId("totals-range");
    if (rangeText.textContent !== label) rangeText.textContent = label;
    for (const button of modes) {
      button.setAttribute("aria-pressed", String(button.dataset.totalsPeriod === period));
    }
    week.hidden = period !== "week";
    month.hidden = period !== "month";
    year.hidden = period !== "year";
    byId("totals-fixed-range").hidden = custom;
    byId("totals-custom-range").hidden = !custom;
    week.value = totalsWeek(selected.week, weeks).from;
    week.max = date;
    month.value = selected.month.slice(0, 7);
    month.max = date.slice(0, 7);
    year.value = selected.year.slice(0, 4);
    year.max = date.slice(0, 4);
    customFrom.value = selected.custom.from;
    customTo.value = selected.custom.to;
    customFrom.max = customTo.max = date;
    if (!custom) {
      previous.setAttribute("aria-label", `Previous ${period}`);
      next.setAttribute("aria-label", `Next ${period}`);
      previous.disabled = from === FIRST_DAY;
      next.disabled = current.disabled = to >= date;
      current.textContent = `This ${period}`;
    }
    if (range?.from !== from || range?.to !== to) {
      range = { from, to };
      sessions = report = undefined;
      renderGrouping();
    } else if (regroup || groupUnit() !== grouping?.unit) {
      renderGrouping();
    } else {
      renderWeekOptions();
      const key = periodStart(date, grouping.unit, weeks);
      for (const tile of tiles) {
        if (tile.key === key && date >= from && date <= to) tile.tile.setAttribute("aria-current", "date");
        else tile.tile.removeAttribute("aria-current");
      }
    }
  }

  async function load(currentOnly = false) {
    if (!visible) return;
    const date = localDay();
    if (renderedOn !== date) renderPeriod();
    if (loadingRange === range) return;
    const requested = range;
    if (currentOnly && (date < requested.from || date > requested.to)) return;
    loadingRange = requested;
    if (!report) showStatus("Loading totals…");
    try {
      const data = await send("report", requested);
      if (!visible || range !== requested) return;
      sessions = data.sessions;
      report = summarizePeriod(sessions, grouping.unit, weeks);
      renderHours();
      showStatus(sessions.length ? "" : "No activity recorded for this period.");
    } catch (error) {
      if (!visible || range !== requested) return;
      sessions = report = undefined;
      clearCopyFeedback();
      renderHours();
      showStatus(error.message);
    } finally {
      if (loadingRange === requested) loadingRange = undefined;
    }
  }

  function select(day) {
    if (isDay(day) && day >= FIRST_DAY && day <= localDay()) selected[period] = day;
    renderPeriod();
    load();
  }

  function selectCustom(edge, date) {
    if (isDay(date) && date >= FIRST_DAY && date <= localDay()) {
      selected.custom[edge] = date;
      if (selected.custom.to < selected.custom.from) {
        selected.custom[edge === "from" ? "to" : "from"] = date;
      }
    }
    renderPeriod();
    load();
  }

  async function changeWeeks() {
    const anchor = monthDay.valueAsNumber;
    if (weekMode.value === "month" && (!Number.isInteger(anchor) || anchor < 1 || anchor > 31)) {
      weekFeedback.textContent = "Enter a day from 1 to 31.";
      renderWeekOptions();
      return;
    }
    const next = readTotalsWeeks({ mode: weekMode.value, weekday: Number(weekday.value), monthDay: anchor });
    weekOptions.disabled = true;
    weekFeedback.textContent = "";
    try {
      const saved = await saveWeeks(next, message => { weekFeedback.textContent = message; });
      if (saved) weekFeedback.textContent = "Week settings saved.";
    } finally {
      weekOptions.disabled = false;
      renderWeekOptions();
    }
  }

  for (const button of modes) {
    button.addEventListener("click", () => {
      if (period === button.dataset.totalsPeriod) return;
      period = button.dataset.totalsPeriod;
      renderPeriod();
      load();
    });
  }
  week.addEventListener("change", () => select(week.value));
  month.addEventListener("change", () => select(`${month.value}-01`));
  year.addEventListener("change", () => select(`${year.value.padStart(4, "0")}-01-01`));
  customFrom.addEventListener("change", () => selectCustom("from", customFrom.value));
  customTo.addEventListener("change", () => selectCustom("to", customTo.value));
  for (const button of groupButtons) {
    button.addEventListener("click", () => {
      selectedGroup = button.dataset.totalsGroup;
      if (selectedGroup !== grouping?.unit) renderGrouping();
    });
  }
  for (const field of [weekMode, weekday, monthDay]) field.addEventListener("change", changeWeeks);
  previous.addEventListener("click", () => select(period === "week" ? shiftDate(range.from, -1) : movePeriod(range.from, period, -1)));
  next.addEventListener("click", () => select(period === "week" ? shiftDate(range.to, 1) : movePeriod(range.from, period, 1)));
  current.addEventListener("click", () => select(localDay()));
  for (const option of [shortBreaks, longIdle, hoursOnly]) {
    option.addEventListener("change", () => {
      clearCopyFeedback();
      renderHours();
    });
  }
  copy.addEventListener("click", () => {
    const requested = range;
    copyHoursField(decimal, feedback, { current: () => visible && range === requested });
  });
  copyDays.addEventListener("click", () => {
    if (!report) return;
    dailyText.value = groupRows();
    const requested = grouping;
    copyHoursField(dailyText, dailyFeedback, {
      current: () => visible && grouping === requested,
      success: hoursOnly.checked ? "Hours copied." : grouping.unit === "day" ? "Dates and hours copied." : "Periods and hours copied.",
      hide: true,
    });
  });
  for (const [button, step] of [[less, -1], [more, 1]]) {
    button.addEventListener("click", () => {
      tilePage += step;
      renderTiles();
      renderHours();
    });
  }

  return {
    setWeeks(updated) {
      if (updated.mode === weeks.mode && updated.weekday === weeks.weekday && updated.monthDay === weeks.monthDay) return;
      weeks = updated;
      if (!visible) {
        if (grouping?.unit === "week") grouping = undefined;
        return;
      }
      renderPeriod(true);
      load();
    },
    show(open) {
      if (visible === open) return;
      visible = open;
      if (!visible) return;
      renderPeriod();
      load();
    },
    load,
  };
}
