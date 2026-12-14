import { changedDays, historicalPay, payPeriod, readPay } from "./pay.js";
import { isDay, localDay } from "./tracking.js";
import { readTotalsWeeks, shiftDate, totalsWeek } from "./totals-weeks.js";
import { dateLabel, decimalHours, duration, element, rangeLabel, send } from "./view.js";

const storageKey = "submittedTimesheets";
const label = period => rangeLabel(period.from, period.to);
const money = pay => new Intl.NumberFormat(undefined, { style: "currency", currency: pay.currency }).format;

function rateLabel(pay) {
  const base = pay.rate.toLocaleString(undefined, { maximumFractionDigits: 4 });
  const breaks = pay.shortIdle ? "Active + short idle" : "Active only";
  const overtime = pay.overtime ? `${pay.multiplier}× after ${pay.threshold}h each week` : "No overtime";
  return [`${base} ${pay.currency}/hour`, breaks, overtime].join(" · ");
}

function updateRow(row, title, { ms, otMs, amount }, format) {
  const cells = [title, decimalHours(ms - otMs), decimalHours(otMs), decimalHours(ms), format(amount)];
  cells.forEach((text, i) => {
    const cell = row.cells[i] || row.insertCell();
    if (cell.textContent !== text) cell.textContent = text;
  });
}

async function readPeriod(range, pay, weeks) {
  const from = pay.overtime ? totalsWeek(range.from, weeks).from : range.from;
  const { sessions } = await send("report", { from, to: range.to });
  return historicalPay(sessions, { from: range.from, to: range.to }, pay, weeks);
}

async function updateHistory(change) {
  // Serialize updates from multiple open dashboards without locking the tracker.
  await navigator.locks.request(storageKey, async () => {
    const saved = await chrome.storage.local.get(storageKey);
    await chrome.storage.local.set({ [storageKey]: change(saved[storageKey] ?? []) });
  });
}

function showHistory(root, sheets) {
  const list = root.querySelector("#pay-history");
  list.replaceChildren();
  if (!sheets.length) list.append(element("p", "", "No timesheets marked as submitted yet."));
  for (const sheet of sheets) {
    const { period, pay, weeks } = sheet;
    const row = element("li");
    const details = element("div");
    details.append(element("strong", "", `${label(period)} · ${decimalHours(period.ms)}h · ${money(pay)(period.amount)}`),
      element("p", "", `Saved ${new Date(sheet.at).toLocaleString()} · ${rateLabel(pay)}`));
    const result = element("div", "pay-comparison");
    result.setAttribute("role", "status");
    const compare = element("button", "button secondary small", "Compare hours");
    const remove = element("button", "button subtle small", "Remove");
    compare.addEventListener("click", async () => {
      compare.disabled = true;
      try {
        const current = await readPeriod(period, pay, weeks);
        const changes = changedDays(sheet.days, current.days);
        result.replaceChildren();
        if (!changes.length) result.textContent = "Paid hours still match the saved timesheet.";
        else {
          result.append(element("strong", "", `Now ${decimalHours(current.period.ms)}h · ${money(pay)(current.period.amount)} at the saved rate`));
          const signed = ms => (ms > 0 ? "+" : "−") + duration(Math.abs(ms), true);
          for (const { day, ms, otMs } of changes) {
            const fields = [dateLabel(day, true)];
            if (ms) fields.push(signed(ms) + " paid");
            if (otMs) fields.push(signed(otMs) + " overtime");
            result.append(element("p", "", fields.join(" · ")));
          }
        }
      } catch (error) {
        result.textContent = error.message;
      } finally {
        compare.disabled = false;
      }
    });
    remove.addEventListener("click", async () => {
      if (!confirm(`Remove the saved timesheet for ${label(period)}? Tracked sessions will stay in your history.`)) return;
      try {
        await updateHistory(records => records.filter(record => record.id !== sheet.id));
      } catch (error) {
        result.textContent = error.message;
      }
    });
    row.append(details, compare, remove, result);
    list.append(row);
  }
}

function bindForm(root, reload) {
  const form = root.querySelector("#pay-form");
  const fields = form.elements;
  const feedback = root.querySelector("#pay-feedback");
  for (const currency of Intl.supportedValuesOf("currency")) fields.currency.add(new Option(currency, currency));
  function reveal() {
    fields.options.disabled = fields.options.hidden = !fields.enabled.checked;
    fields.anchor.disabled = fields.anchor.parentElement.hidden = !["biweekly", "custom"].includes(fields.period.value);
    fields.lengthDays.disabled = fields.lengthDays.parentElement.hidden = fields.period.value !== "custom";
    fields.threshold.disabled = fields.threshold.parentElement.hidden = !fields.overtime.checked;
    fields.multiplier.disabled = fields.multiplier.parentElement.hidden = !fields.overtime.checked;
  }
  form.addEventListener("change", reveal);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    fields.save.disabled = true;
    try {
      const pay = readPay({
        enabled: fields.enabled.checked, currency: fields.currency.value, rate: fields.rate.valueAsNumber,
        shortIdle: fields.shortIdle.checked, overtime: fields.overtime.checked,
        threshold: fields.threshold.valueAsNumber, multiplier: fields.multiplier.valueAsNumber,
        period: fields.period.value, anchor: fields.anchor.value, length: fields.lengthDays.valueAsNumber,
      });
      await send("preferences", { patch: { pay } });
      await reload();
      feedback.textContent = pay.enabled ? "Pay settings saved." : "Earnings estimates are off.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      fields.save.disabled = false;
    }
  });
  return pay => {
    for (const key of ["enabled", "shortIdle", "overtime"]) fields[key].checked = pay[key];
    for (const key of ["currency", "threshold", "multiplier", "period"]) fields[key].value = pay[key];
    fields.rate.value = pay.rate || "";
    fields.lengthDays.value = pay.length;
    fields.anchor.value = pay.rate ? pay.anchor : localDay();
    reveal();
    form.closest("details").open = !pay.enabled;
  };
}

export function bindPay({ root, reload }) {
  // This template contains only packaged markup. All report data uses textContent.
  root.innerHTML = `
    <section id="pay-metrics" hidden>
      <div class="metric metric-work"><h2>Today</h2><strong class="metric-number"></strong><p></p></div>
      <div class="metric"><h2>This week</h2><strong class="metric-number"></strong><p></p></div>
      <div class="metric"><h2>This pay period</h2><strong class="metric-number"></strong><p></p></div>
    </section>
    <section class="card settings-card">
    <details open>
      <summary>Pay settings</summary>
      <form id="pay-form">
        <label><input type="checkbox" name="enabled"> Show estimated earnings</label>
        <p>Estimate gross pay from recorded work. Open breaks and offline sessions count once they close.
          Settings backups include the hourly rate.</p>
        <fieldset name="options" hidden>
          <div class="pay-fields">
            <label>Hourly rate<input name="rate" type="number" min="0.0001" max="1000000000" step="0.0001" required></label>
            <label>Currency<select name="currency"></select></label>
            <label>Pay period<select name="period">
              <option value="weekly">Weekly</option><option value="biweekly">Every two weeks</option>
              <option value="semimonthly">1st–15th and 16th–end</option>
              <option value="monthly">Monthly</option><option value="custom">Custom cycle</option>
            </select></label>
            <label>Known period start<input type="date" name="anchor" min="0001-01-01" max="9999-12-31" required></label>
            <label>Days per cycle<input name="lengthDays" type="number" min="1" max="366" required></label>
          </div>
          <label><input type="checkbox" name="shortIdle"> Include short idle as paid time</label>
          <label><input type="checkbox" name="overtime"> Apply weekly overtime</label>
          <div class="pay-fields">
            <label>Hours before overtime<input name="threshold" type="number" min="0.01" max="168" step="0.01" required></label>
            <label>Rate multiplier<input name="multiplier" type="number" min="1" max="10" step="0.01" required></label>
          </div>
          <p>Weekly pay and overtime follow <a class="text-link" href="#totals">Totals → Week starts</a>. Long idle and personal time are excluded.</p>
        </fieldset>
        <div class="input-actions"><button class="button primary" name="save" disabled>Save pay settings</button></div>
      </form>
    </details>
    <p id="pay-feedback" role="status"></p>
    </section>
    <section id="pay-sheet" class="card settings-card" hidden>
      <header class="card-header">
        <div><h2 id="pay-range"></h2><p id="pay-rules"></p></div>
        <div class="input-actions">
          <button id="pay-prev" class="button secondary small">Previous</button>
          <button id="pay-current" class="button secondary small">Current period</button>
          <button id="pay-next" class="button secondary small">Next</button>
        </div>
      </header>
      <div class="table-scroll">
        <table aria-label="Estimated gross pay">
          <thead><tr><th>Date</th><th>Regular hours</th><th>Overtime hours</th><th>Paid hours</th><th>Gross pay</th></tr></thead>
          <tbody></tbody><tfoot><tr></tr></tfoot>
        </table>
      </div>
      <p id="pay-empty" class="empty">No paid sessions recorded for this period.</p>
      <div class="input-actions">
        <button class="button secondary" id="pay-copy">Copy timesheet</button>
        <button class="button primary" id="pay-submit">Mark as submitted</button>
      </div>
      <p id="pay-status" role="status"></p>
    </section>
    <section class="card settings-card">
      <header class="card-header"><div><h2>Submitted timesheets</h2>
        <p>Saved in this browser profile only. Marking a timesheet saves a local copy of the daily totals without sending it anywhere.</p>
      </div></header>
      <ul id="pay-history"></ul>
    </section>`;
  const get = id => root.querySelector("#pay-" + id);
  const status = get("status");
  const paintForm = bindForm(root, reload);
  const submit = get("submit");
  const metrics = get("metrics");
  const sheet = get("sheet");
  let pay, weeks, latest, displayed, format, key;
  let historical = false;
  let request = 0;

  function renderSheet({ period, days }) {
    const previous = displayed?.days;
    displayed = { period, days };
    const active = period.from === latest.period.from;
    get("range").textContent = label(period);
    get("rules").textContent = rateLabel(pay);
    get("current").disabled = get("next").disabled = active;
    get("prev").disabled = period.from <= "0001-01-01";
    get("empty").hidden = Boolean(days.length);
    get("copy").disabled = submit.disabled = !days.length;
    const body = sheet.querySelector("tbody");
    // Most updates only affect today. Keep earlier rows and text selections intact.
    while (body.rows.length > days.length) body.deleteRow(-1);
    days.forEach((day, i) => {
      const old = previous?.[i];
      if (old?.day === day.day && old.ms === day.ms && old.otMs === day.otMs && old.amount === day.amount) return;
      updateRow(body.rows[i] || body.insertRow(), dateLabel(day.day), day, format);
    });
    updateRow(sheet.querySelector("tfoot tr"), "Total", period, format);
  }

  async function navigate(day) {
    const token = ++request;
    status.textContent = "";
    historical = day < latest.period.from;
    if (!historical) return renderSheet(latest);
    const period = payPeriod(day, pay, weeks);
    status.textContent = "Loading…";
    get("copy").disabled = submit.disabled = true;
    try {
      const data = await readPeriod(period, pay, weeks);
      if (token !== request) return;
      status.textContent = "";
      renderSheet(data);
    } catch (error) {
      if (token !== request) return;
      historical = false;
      renderSheet(latest);
      status.textContent = error.message;
    }
  }
  get("prev").addEventListener("click", () => navigate(shiftDate(displayed.period.from, -1)));
  get("next").addEventListener("click", () => navigate(shiftDate(displayed.period.to, 1)));
  get("current").addEventListener("click", () => navigate(latest.period.from));
  get("copy").addEventListener("click", async () => {
    const rows = [["Date", "Regular hours", "Overtime hours", "Paid hours", "Gross " + pay.currency]];
    const digits = formatDigits(pay);
    for (const { day, ms, otMs, amount } of displayed.days) {
      rows.push([day, decimalHours(ms - otMs), decimalHours(otMs), decimalHours(ms), amount.toFixed(digits)]);
    }
    try {
      await navigator.clipboard.writeText(rows.map(row => row.join("\t")).join("\n"));
      status.textContent = "Daily hours and pay copied.";
    } catch {
      status.textContent = "Couldn’t copy. Select the table to copy it manually.";
    }
  });
  submit.addEventListener("click", async () => {
    const snapshot = { ...displayed, pay, weeks, at: Date.now(), id: crypto.randomUUID() };
    try {
      await updateHistory(records => [snapshot, ...records]);
      status.textContent = "Saved in submitted timesheets.";
    } catch (error) {
      status.textContent = error.message;
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[storageKey]) showHistory(root, changes[storageKey].newValue ?? []);
  });
  chrome.storage.local.get(storageKey).then(saved => showHistory(root, saved[storageKey] ?? []))
    .catch(error => get("history").textContent = error.message);

  return data => {
    if (!data?.live?.pay) return;
    latest = data.live.pay;
    const next = JSON.stringify([data.preferences.pay, data.preferences.totalsWeeks, latest.period?.from]);
    if (next !== key) {
      key = next;
      request++;
      historical = false;
      displayed = undefined;
      status.textContent = "";
      get("feedback").textContent = "";
      pay = readPay(data.preferences.pay);
      weeks = readTotalsWeeks(data.preferences.totalsWeeks);
      format = money(pay);
      paintForm(pay);
      get("form").elements.save.disabled = false;
    }
    metrics.hidden = sheet.hidden = !latest.enabled;
    if (!latest.enabled) return;
    [latest.today, latest.week, latest.period].forEach((summary, i) => {
      const metric = metrics.children[i];
      metric.querySelector("strong").textContent = format(summary.amount);
      metric.querySelector("p").textContent = duration(summary.ms, true) + " paid";
      metric.title = label(summary);
    });
    if (!historical) renderSheet(latest);
  };
}

function formatDigits(pay) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: pay.currency })
    .resolvedOptions().maximumFractionDigits;
}
