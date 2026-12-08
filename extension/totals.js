import { weekStart } from "./schedule.js";
import { daysInRange, isDay, localDay, offsetDay, phaseOf } from "./tracking.js";
import { byId, duration, element, rangeLabel, send } from "./view.js";

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });
const groupLabels = { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" };
const firstDay = "0001-01-01";
const pageSize = 56;
const zeroTime = { work: 0, pause: 0, idle: 0 };
const decimalHours = elapsed => (elapsed / 3_600_000).toFixed(2);

function periodStart(day, period) {
  if (period === "day") return day;
  if (period === "week") return weekStart(day);
  if (period === "month") return `${day.slice(0, 7)}-01`;
  return `${day.slice(0, 4)}-01-01`;
}

function movePeriod(start, period, offset) {
  if (period === "day") return offsetDay(start, offset);
  if (period === "week") return offsetDay(start, offset * 7);
  const date = new Date(`${start}T12:00:00`);
  if (period === "year") date.setFullYear(date.getFullYear() + offset);
  else date.setMonth(date.getMonth() + offset);
  return localDay(date);
}

function groupCount(from, to, unit) {
  if (unit === "day") return daysInRange(from, to);
  if (unit === "week") return (daysInRange(from, to) - 1) / 7 + 1;
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  if (unit === "year") return years + 1;
  return years * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
}

function summarizePeriod(sessions, unit) {
  const totals = { ...zeroTime };
  const groups = new Map();
  const groupKeys = new Map();
  for (const row of sessions) {
    let key = groupKeys.get(row.day);
    if (!key) {
      key = periodStart(row.day, unit);
      groupKeys.set(row.day, key);
    }
    const phase = phaseOf(row);
    const elapsed = row.end - row.start;
    const group = groups.get(key) ?? { ...zeroTime };
    group[phase] += elapsed;
    totals[phase] += elapsed;
    groups.set(key, group);
  }
  return { totals, groups };
}

export function bindTotals() {
  const modes = document.querySelectorAll("[data-totals-period]");
  const week = byId("totals-week");
  const month = byId("totals-month");
  const year = byId("totals-year");
  const customFrom = byId("totals-from");
  const customTo = byId("totals-to");
  const group = byId("totals-group");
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
  const dailyFeedback = byId("totals-daily-feedback");
  const pager = byId("totals-pages");
  const less = byId("totals-less");
  const more = byId("totals-more");
  const status = byId("totals-status");
  const today = localDay();
  const selected = { week: today, month: today, year: today, custom: { from: weekStart(today), to: today } };
  let period = "week";
  let selectedGroup;
  let visible = false;
  let renderedOn;
  let range;
  let loadingRange;
  let sessions;
  let report;
  let grouping;
  let tilePage = 0;
  let tiles = [];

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

  function groupLabel(key) {
    const iso = groupIso(key);
    if (grouping.unit === "week") {
      const last = offsetDay(key, 6);
      return rangeLabel(iso, last > range.to ? range.to : last);
    }
    if (grouping.unit === "year") return iso;
    const date = new Date(`${key}T12:00:00`);
    return (grouping.unit === "month" ? monthFormat : dayFormat).format(date);
  }

  function renderTiles() {
    tiles = [];
    const { first, count, unit } = grouping;
    const start = tilePage * pageSize;
    const stop = Math.min(count, start + pageSize);
    const today = localDay();
    const currentKey = periodStart(today, unit);
    for (let i = start; i < stop; i += 1) {
      const key = movePeriod(first, unit, i);
      const tile = element("li", "totals-day");
      const date = element("time", "", groupLabel(key));
      date.dateTime = groupIso(key);
      if (key === currentKey && today >= range.from && today <= range.to) tile.setAttribute("aria-current", "date");
      const amount = element("strong", "totals-day-duration");
      const hours = element("span", "totals-day-hours");
      tile.append(date, amount, hours);
      tiles.push({ key, tile, amount, hours });
    }
    days.replaceChildren(...tiles.map(({ tile }) => tile));
    pager.hidden = count <= pageSize;
    less.disabled = start === 0;
    more.disabled = stop === count;
    byId("totals-page-count").textContent = `${start + 1}–${stop} of ${count.toLocaleString()}`;
  }

  function groupRows() {
    const { first, count, unit } = grouping;
    const rows = [];
    for (let i = 0; i < count; i += 1) {
      const key = movePeriod(first, unit, i);
      rows.push(`${groupIso(key)}\t${decimalHours(includedTime(report.groups.get(key)))}`);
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
    const unit = selectedGroup ?? (period === "year" ? "month" : "day");
    group.value = unit;
    const first = periodStart(range.from, unit);
    const last = periodStart(range.to, unit);
    grouping = { unit, first, count: groupCount(first, last, unit) };
    tilePage = 0;
    const name = `${groupLabels[unit]} hours`;
    byId("totals-daily-heading").textContent = name;
    copyDays.textContent = `Copy ${name.toLowerCase()}`;
    clearCopyFeedback();
    if (sessions) report = summarizePeriod(sessions, unit);
    renderTiles();
    renderHours();
  }

  function renderPeriod() {
    const date = localDay();
    renderedOn = date;
    const custom = period === "custom";
    const from = custom ? selected.custom.from : periodStart(selected[period], period);
    const to = custom ? selected.custom.to : offsetDay(movePeriod(from, period, 1), -1);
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
    week.value = periodStart(selected.week, "week");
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
      previous.disabled = movePeriod(from, period, -1) < firstDay;
      next.disabled = current.disabled = from === periodStart(date, period);
      current.textContent = `This ${period}`;
    }
    if (range?.from !== from || range?.to !== to) {
      range = { from, to };
      sessions = report = undefined;
      renderGrouping();
    } else if ((selectedGroup ?? (period === "year" ? "month" : "day")) !== grouping.unit) {
      renderGrouping();
    } else {
      const key = periodStart(date, grouping.unit);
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
      report = summarizePeriod(sessions, grouping.unit);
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
    if (isDay(day) && day >= firstDay && day <= localDay()) selected[period] = day;
    renderPeriod();
    load();
  }

  function selectCustom(edge, date) {
    if (isDay(date) && date >= firstDay && date <= localDay()) {
      selected.custom[edge] = date;
      if (selected.custom.to < selected.custom.from) {
        selected.custom[edge === "from" ? "to" : "from"] = date;
      }
    }
    renderPeriod();
    load();
  }

  async function copyHours(field, message, success) {
    const value = field.value;
    const requested = range;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (!visible || range !== requested || field.value !== value) return;
      if (field === dailyText) field.hidden = true;
      message.textContent = success;
    } catch {
      if (!visible || range !== requested || field.value !== value) return;
      field.hidden = false;
      field.focus();
      field.select();
      message.textContent = "Copy the selected hours using your keyboard.";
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
  group.addEventListener("change", () => {
    selectedGroup = group.value;
    renderGrouping();
  });
  previous.addEventListener("click", () => select(movePeriod(range.from, period, -1)));
  next.addEventListener("click", () => select(movePeriod(range.from, period, 1)));
  current.addEventListener("click", () => select(localDay()));
  for (const option of [shortBreaks, longIdle]) {
    option.addEventListener("change", () => {
      clearCopyFeedback();
      renderHours();
    });
  }
  copy.addEventListener("click", () => copyHours(decimal, feedback, "Hours copied."));
  copyDays.addEventListener("click", () => {
    if (!report) return;
    dailyText.value = groupRows();
    copyHours(dailyText, dailyFeedback, grouping.unit === "day" ? "Dates and hours copied." : "Periods and hours copied.");
  });
  for (const [button, step] of [[less, -1], [more, 1]]) {
    button.addEventListener("click", () => {
      tilePage += step;
      renderTiles();
      renderHours();
    });
  }

  return {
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
