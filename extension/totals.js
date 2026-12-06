import { weekStart } from "./schedule.js";
import { isDay, localDay, offsetDay, phaseOf } from "./tracking.js";
import { byId, duration, element, rangeLabel, send } from "./view.js";

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const zeroTime = { work: 0, pause: 0, idle: 0 };
const decimalHours = elapsed => (elapsed / 3_600_000).toFixed(2);

function periodStart(day, period) {
  return period === "week" ? weekStart(day) : `${day.slice(0, 7)}-01`;
}

function movePeriod(start, period, offset) {
  if (period === "week") return offsetDay(start, offset * 7);
  const date = new Date(`${start}T12:00:00`);
  date.setMonth(date.getMonth() + offset);
  return localDay(date);
}

function summarizePeriod(sessions) {
  const totals = { ...zeroTime };
  const byDay = new Map();
  for (const row of sessions) {
    const phase = phaseOf(row);
    const elapsed = row.end - row.start;
    const day = byDay.get(row.day) ?? { ...zeroTime };
    day[phase] += elapsed;
    totals[phase] += elapsed;
    byDay.set(row.day, day);
  }
  return { totals, byDay };
}

export function bindTotals() {
  const modes = document.querySelectorAll("[data-totals-period]");
  const week = byId("totals-week");
  const month = byId("totals-month");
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
  const status = byId("totals-status");
  const today = localDay();
  const selected = { week: today, month: today };
  let period = "week";
  let visible = false;
  let renderedOn;
  let range;
  let loadingRange;
  let report;
  let tiles = [];

  function showStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function clearCopyFeedback() {
    feedback.textContent = "";
    dailyFeedback.textContent = "";
    dailyText.hidden = true;
  }

  function includedTime({ work, pause, idle } = zeroTime) {
    return work + (shortBreaks.checked ? pause : 0) + (longIdle.checked ? idle : 0);
  }

  function renderTiles() {
    tiles = [];
    for (let day = range.from; day <= range.to; day = offsetDay(day, 1)) {
      const tile = element("li", "totals-day");
      const date = element("time", "", dayFormat.format(new Date(`${day}T12:00:00`)));
      date.dateTime = day;
      const amount = element("strong", "totals-day-duration");
      const hours = element("span", "totals-day-hours");
      tile.append(date, amount, hours);
      tiles.push({ day, tile, amount, hours });
    }
    days.replaceChildren(...tiles.map(({ tile }) => tile));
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

    const rows = [];
    for (const { day, amount, hours } of tiles) {
      const elapsed = includedTime(report?.byDay.get(day));
      const value = report ? decimalHours(elapsed) : "";
      const display = report ? duration(elapsed, true) : "—";
      const decimalLabel = report ? `${value} hours` : "";
      if (amount.textContent !== display) amount.textContent = display;
      if (hours.textContent !== decimalLabel) hours.textContent = decimalLabel;
      if (report) rows.push(`${day}\t${value}`);
    }
    const text = rows.join("\n");
    if (dailyText.value !== text) dailyText.value = text;
    copyDays.disabled = !report;
  }

  function renderPeriod() {
    const date = localDay();
    renderedOn = date;
    const from = periodStart(selected[period], period);
    const to = offsetDay(movePeriod(from, period, 1), -1);
    const label = rangeLabel(from, to);
    const rangeText = byId("totals-range");
    if (rangeText.textContent !== label) rangeText.textContent = label;
    for (const button of modes) {
      button.setAttribute("aria-pressed", String(button.dataset.totalsPeriod === period));
    }
    week.hidden = period !== "week";
    month.hidden = period !== "month";
    week.value = periodStart(selected.week, "week");
    week.max = date;
    month.value = selected.month.slice(0, 7);
    month.max = date.slice(0, 7);
    previous.setAttribute("aria-label", `Previous ${period}`);
    next.setAttribute("aria-label", `Next ${period}`);
    previous.disabled = movePeriod(from, period, -1) < "0001-01-01";
    next.disabled = current.disabled = from === periodStart(date, period);
    current.textContent = `This ${period}`;
    if (range?.from !== from || range?.to !== to) {
      range = { from, to };
      report = undefined;
      clearCopyFeedback();
      renderTiles();
      renderHours();
    }
    for (const { day, tile } of tiles) {
      if (day === date) tile.setAttribute("aria-current", "date");
      else tile.removeAttribute("aria-current");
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
      const { sessions } = await send("report", requested);
      if (!visible || range !== requested) return;
      report = summarizePeriod(sessions);
      renderHours();
      showStatus(sessions.length ? "" : "No activity recorded for this period.");
    } catch (error) {
      if (!visible || range !== requested) return;
      report = undefined;
      clearCopyFeedback();
      renderHours();
      showStatus(error.message);
    } finally {
      if (loadingRange === requested) loadingRange = undefined;
    }
  }

  function select(day) {
    if (isDay(day) && day >= "0001-01-01" && day <= localDay()) selected[period] = day;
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
  copyDays.addEventListener("click", () => copyHours(dailyText, dailyFeedback, "Dates and hours copied."));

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
