import { summarize } from "./analytics.js";
import { weekStart } from "./schedule.js";
import { isDay, localDay, offsetDay } from "./tracking.js";
import { byId, duration, rangeLabel, send } from "./view.js";

function periodStart(day, period) {
  return period === "week" ? weekStart(day) : `${day.slice(0, 7)}-01`;
}

function movePeriod(start, period, offset) {
  if (period === "week") return offsetDay(start, offset * 7);
  const date = new Date(`${start}T12:00:00`);
  date.setMonth(date.getMonth() + offset);
  return localDay(date);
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
  const status = byId("totals-status");
  const today = localDay();
  const selected = { week: today, month: today };
  let period = "week";
  let visible = false;
  let renderedOn;
  let range;
  let loadingRange;
  let totals;

  function showStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function renderHours() {
    const elapsed = totals ? totals.work + (shortBreaks.checked ? totals.pause : 0)
      + (longIdle.checked ? totals.idle : 0) : 0;
    byId("totals-duration").textContent = totals ? duration(elapsed, true) : "—";
    for (const kind of ["work", "pause", "idle"]) {
      byId(`totals-${kind}`).textContent = totals ? duration(totals[kind], true) : "—";
    }
    decimal.value = totals ? (elapsed / 3_600_000).toFixed(2) : "";
    copy.disabled = !totals;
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
      totals = undefined;
      feedback.textContent = "";
      renderHours();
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
    if (!totals) showStatus("Loading totals…");
    try {
      const { sessions } = await send("report", requested);
      if (!visible || range !== requested) return;
      ({ totals } = summarize(sessions));
      renderHours();
      showStatus(sessions.length ? "" : "No activity recorded for this period.");
    } catch (error) {
      if (!visible || range !== requested) return;
      totals = undefined;
      feedback.textContent = "";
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
      feedback.textContent = "";
      renderHours();
    });
  }
  copy.addEventListener("click", async () => {
    const value = decimal.value;
    const requested = range;
    try {
      await navigator.clipboard.writeText(value);
      if (range === requested && decimal.value === value) feedback.textContent = "Hours copied.";
    } catch {
      if (range !== requested || decimal.value !== value) return;
      decimal.focus();
      decimal.select();
      feedback.textContent = "Copy the selected hours using your keyboard.";
    }
  });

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
