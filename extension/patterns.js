import { productivityPatterns, idlePreview, previewRange } from "./patterns-data.js";
import { changePreferences, MAX_PAUSE_MINUTES } from "./preferences.js";
import { isDay, localDay, offsetDay } from "./tracking.js";
import { duration, element, hourLabel, rangeLabel, send } from "./view.js";

function field(name, control) {
  const label = element("label", "", name);
  label.append(control);
  return label;
}

function heading(title, description) {
  const header = element("header", "card-header");
  const copy = element("div");
  copy.append(element("h2", "", title), element("p", "", description));
  header.append(copy);
  return header;
}

function metric(title, value, detail) {
  const box = element("div", "pattern-metric");
  box.append(element("h3", "", title), element("strong", "", value), element("p", "field-help", detail));
  return box;
}

function renderPatterns(target, rows) {
  const { hours, active, web, blocks, longest, average, switches, perHour } = productivityPatterns(rows);
  if (!active) {
    target.replaceChildren(element("p", "empty", "No active work recorded for this period."));
    return;
  }

  const summary = element("div", "pattern-metrics");
  const rate = perHour.toLocaleString(undefined, { maximumFractionDigits: 1 });
  summary.append(
    metric("Active work", duration(active), `${blocks} uninterrupted ${blocks === 1 ? "stretch" : "stretches"}`),
    metric("Average stretch", duration(average, true), "Longest " + duration(longest, true)),
    metric("Website switches", web ? `${rate} / hr` : "—",
      web ? `${switches} in ${duration(web, true)} on websites` : "No website activity"),
  );
  const ranked = hours.map((elapsed, hour) => ({ elapsed, hour }))
    .filter(row => row.elapsed).sort((a, b) => b.elapsed - a.elapsed).slice(0, 3);
  const bars = element("ol", "pattern-bars");
  for (const { hour, elapsed } of ranked) {
    const row = element("li");
    const bar = element("progress");
    bar.setAttribute("aria-hidden", "true");
    bar.max = ranked[0].elapsed;
    bar.value = elapsed;
    row.append(element("span", "", `${hourLabel(hour)} – ${hourLabel((hour + 1) % 24)}`),
      bar, element("strong", "duration", duration(elapsed, true)));
    bars.append(row);
  }
  target.replaceChildren(summary, element("h3", "", "Most active hours · local time"), bars,
    element("p", "field-help", "A stretch ends at a break or gap in tracking. Switches count direct moves between different websites per hour of website activity."));
}

function difference(delta) {
  return delta ? (delta > 0 ? "+" : "−") + duration(Math.abs(delta), true) : "—";
}

function renderComparison(target, result) {
  const { recorded, simulated, reviewed, changed, incomplete } = result;
  const summary = element("p", "pattern-summary",
    reviewed ? `Reviewed ${reviewed} automatic ${reviewed === 1 ? "break" : "breaks"}. ${changed || "None"} would change category.`
      : "No complete automatic breaks to replay in this period.");
  if (incomplete) summary.append(` Kept ${incomplete} incomplete ${incomplete === 1 ? "break" : "breaks"} as recorded.`);
  const wrap = element("div", "table-scroll");
  const table = element("table");
  table.append(element("caption", "sr-only", "Recorded and estimated time by activity"));
  const head = table.createTHead().insertRow();
  for (const title of ["Activity", "Recorded", "Preview", "Change"]) {
    head.append(element("th", "", title));
  }
  const body = table.createTBody();
  for (const [key, title] of [
    ["work", "Active work"], ["pause", "Short idle"], ["idle", "Long idle"],
    ["skipped", "Newly skipped"], ["total", "Active + short idle"],
  ]) {
    const row = body.insertRow();
    const label = element("th", "", title);
    label.scope = "row";
    row.append(label, element("td", "", duration(recorded[key], true)),
      element("td", "", duration(simulated[key], true)), element("td", "", difference(simulated[key] - recorded[key])));
  }
  wrap.append(table);
  target.replaceChildren(summary, wrap);
}

function bindPreview(card) {
  const reset = element("button", "button secondary small", "Use saved limits");
  reset.type = "button";
  const header = heading("Time machine", "Try different idle limits without changing your settings or history.");
  header.append(reset);
  const fields = element("div", "form-fields");
  const controls = {};
  for (const [key, title] of [
    ["idleGraceMinutes", "Active idle"], ["idleMinutes", "Short idle"], ["idleMaxMinutes", "Long idle"],
  ]) {
    const input = element("input");
    input.type = "number";
    input.min = "0";
    input.required = true;
    input.setAttribute("aria-describedby", "patterns-limit-help");
    if (key === "idleMinutes") input.max = String(MAX_PAUSE_MINUTES);
    controls[key] = input;
    fields.append(field(title + " max (minutes)", input));
  }
  const hint = element("p", "field-help",
    "Zero disables Active or Short idle. For Long idle, zero keeps breaks of any length.");
  hint.id = "patterns-limit-help";
  const results = element("div", "pattern-results");
  results.setAttribute("aria-live", "polite");
  card.append(header, fields, hint, results,
    element("p", "field-help", "Estimates use saved automatic breaks only. Skipped gaps and idle time merged into active work cannot be recovered. Manual entries stay as recorded. Older limits, edits or overlapping devices can leave partial breaks."));

  let report;
  let edited = false;
  function preview() {
    if (!report) return;
    const { preferences, sessions, from, to } = report;
    try {
      const patch = Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.valueAsNumber]));
      const limits = changePreferences(preferences, patch);
      renderComparison(results, idlePreview(sessions, limits, from, to));
    } catch (error) {
      results.replaceChildren(element("p", "alert", error.message));
    }
  }
  fields.addEventListener("input", () => {
    edited = true;
    preview();
  });
  function refresh(data) {
    report = data;
    if (!edited) {
      for (const [key, input] of Object.entries(controls)) input.value = report.preferences[key];
    }
    preview();
  }
  reset.addEventListener("click", () => {
    edited = false;
    refresh(report);
  });
  return refresh;
}

export function bindPatterns({ root }) {
  const activity = element("section", "card settings-card");
  const period = element("select");
  for (const [days, name] of [[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [0, "Custom dates"]]) {
    period.add(new Option(name, String(days)));
  }
  period.value = "7";
  const today = localDay();
  const start = element("input");
  const stop = element("input");
  for (const input of [start, stop]) {
    input.type = "date";
    input.min = "0001-01-01";
    input.required = true;
  }
  start.value = offsetDay(today, -6);
  stop.value = today;
  const dates = element("div", "pattern-dates");
  dates.append(field("From", start), field("Through", stop));
  dates.hidden = true;
  const button = element("button", "button secondary small", "Refresh");
  button.type = "button";
  const header = heading("Work patterns", "Compare stretches of active work across your selected dates.");
  const controls = element("div", "pattern-dates");
  controls.append(field("Period", period), dates, button);
  header.append(controls);
  const status = element("p", "field-help");
  status.setAttribute("role", "status");
  const stats = element("div");
  const preview = element("section", "card settings-card pattern-preview");
  const updatePreview = bindPreview(preview);
  preview.hidden = true;
  activity.append(header, status, stats);
  root.append(activity, preview);

  let version = 0;
  async function refresh() {
    const request = ++version;
    const days = Number(period.value);
    dates.hidden = days > 0;
    const today = localDay();
    start.max = stop.max = today;
    const from = days ? offsetDay(today, 1 - days) : start.value;
    const to = days ? today : stop.value;
    status.classList.remove("is-error");
    try {
      if (!isDay(from) || !isDay(to) || from < start.min || from > to || to > today) {
        throw new Error("Choose dates in order, through today.");
      }
      status.textContent = "Loading activity…";
      const { sessions, preferences } = await send("report", previewRange(from, to));
      if (request !== version) return;
      status.textContent = rangeLabel(from, to);
      renderPatterns(stats, sessions.filter(row => row.day >= from && row.day <= to));
      updatePreview({ sessions, preferences, from, to });
      preview.hidden = false;
    } catch (error) {
      if (request !== version) return;
      stats.replaceChildren();
      preview.hidden = true;
      status.classList.add("is-error");
      status.textContent = error.message;
    }
  }
  controls.addEventListener("change", refresh);
  button.addEventListener("click", refresh);
  return refresh;
}
