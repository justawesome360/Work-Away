import { activityScale, bucketName, renderActivityChart } from "./activity-chart.js";
import { activityBuckets, matchesBucket, summarize, workByCategory } from "./analytics.js";
import { bindChartGrouping, bindModes, createChartGroups } from "./chart-grouping.js";
import { activeHours, leadingGroups, matchesLength, rankTabTitles, sessionLengths, sessionsOnDay, weekdayOf } from "./graph-data.js";
import { sessionCategory } from "./preferences.js";
import { isDay, phaseOf } from "./tracking.js";
import { byId, dateLabel, duration, element, hourLabel, symbol, timeLabel } from "./view.js";

const phases = ["work", "pause", "idle"];
const phaseLabels = { work: "Active", pause: "Short idle", idle: "Long idle" };
const phaseColors = { work: "var(--active-color)", pause: "var(--pause-color)", idle: "var(--idle-color)" };
const groupColors = [phaseColors.work, "#479f8b", "#a77cdf", "#dea052", "#d47c9e", "#8592ad"];
const websiteColors = [phaseColors.work, "#248ba3", "#479f70", "#5374c9", "#ad823c", "#7b839a"];
const breakdownDescriptions = {
  sites: "Share of active time by website",
  categories: "Categories inside · Websites outside",
  titles: "Share of active time by tab title",
};
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const shortWeekday = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const fullWeekday = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });
const weekdays = [1, 2, 3, 4, 5, 6, 0];
const hourMs = 3_600_000;

function chartButton(className, description, select) {
  const button = element("button", className);
  button.type = "button";
  button.title = description;
  button.setAttribute("aria-label", description);
  button.addEventListener("click", select);
  return button;
}

function inspect(button, readout, text) {
  function show() {
    readout.textContent = text;
    readout.title = text;
  }
  button.addEventListener("pointerenter", show);
  button.addEventListener("focus", show);
}

function enableArrowKeys(container, buttons, columns, first = 0) {
  let current = buttons[first];
  for (const button of buttons) button.tabIndex = button === current ? 0 : -1;
  container.addEventListener("focusin", event => {
    if (!buttons.includes(event.target)) return;
    current.tabIndex = -1;
    current = event.target;
    current.tabIndex = 0;
  });
  container.addEventListener("keydown", event => {
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : index + offsets[event.key];
    if (buttons[next]) {
      event.preventDefault();
      buttons[next].focus();
    }
  });
}

function noWork(container) {
  container.replaceChildren(element("p", "empty", "No active work in this period."));
}

function ringSegments(groups, total, className) {
  const ring = element("div", className);
  ring.ariaHidden = "true";
  let sum = 0;
  const stops = groups.filter(group => group.elapsed > 0).map(group => {
    const start = sum / total * 100;
    sum += group.elapsed;
    return `${group.color} ${start}% ${sum / total * 100}%`;
  });
  ring.style.backgroundImage = `conic-gradient(${stops.join(", ")})`;
  return ring;
}

function ringLabel(total, label) {
  const center = element("div", "graph-ring-label");
  center.append(element("strong", "", duration(total)), element("span", "", label));
  center.title = `${duration(total, true)} ${label.toLowerCase()}`;
  return center;
}

function swatch(color) {
  const mark = element("span", "graph-swatch");
  mark.ariaHidden = "true";
  mark.style.backgroundColor = color;
  return mark;
}

function legendRow({ name, elapsed, color }, total, subtitle) {
  const line = element("span", "graph-legend-line");
  const label = element("span", "graph-legend-name");
  const text = element("span", "graph-legend-label");
  text.append(element("span", "", name));
  if (subtitle) text.append(element("small", "", subtitle));
  label.append(swatch(color), text);
  line.append(label, element("span", "graph-legend-value", duration(elapsed, true)),
    element("span", "graph-share", percent.format(elapsed / total)));
  return line;
}

function activitySeries(rows, mode) {
  const { totals, sites } = summarize(rows);
  const phaseGroups = phases.map(key => ({
    key, name: phaseLabels[key], elapsed: totals[key], color: phaseColors[key], timeline: { phase: key },
  }));
  if (mode !== "sites") return { groups: phaseGroups, seriesFor: phaseOf };

  const leaders = new Map(sites.slice(0, 5).map(({ site }, index) => [site, `website-${index}`]));
  const groups = leadingGroups(sites, 5, "Other websites").map(({ site, name, elapsed }, index) => ({
    key: site ? leaders.get(site) : "other-websites", name: site ?? name, elapsed, color: websiteColors[index],
    timeline: site ? { site, phase: "work" } : {
      phase: "work", selection: { label: name, matches: row => Boolean(row.site && !leaders.has(row.site)) },
    },
  }));
  const offline = totals.work - sites.reduce((sum, site) => sum + site.elapsed, 0);
  if (offline > 0) {
    const name = rows.some(row => row.web) ? "Work without a website name" : "Offline work";
    groups.push({
      key: "offline-work", name, elapsed: offline, color: "var(--muted)",
      timeline: { phase: "work", selection: { label: name, matches: row => !row.site } },
    });
  }
  groups.push(...phaseGroups.slice(1));
  function seriesFor(row) {
    const phase = phaseOf(row);
    if (phase !== "work") return phase;
    return row.site ? leaders.get(row.site) ?? "other-websites" : "offline-work";
  }
  return { groups, seriesFor };
}

function renderMix(groups, select) {
  const container = byId("graph-mix");
  const total = groups.reduce((sum, group) => sum + group.elapsed, 0);
  if (!total) {
    container.replaceChildren(element("p", "empty", "No sessions in this selection."));
    return;
  }
  const ring = element("div", "graph-ring");
  ring.append(ringSegments(groups, total, "graph-ring-outer"), ringLabel(total, "Total time"));
  const legend = element("ul", "graph-legend-list");
  for (const group of groups) {
    const { timeline, name, elapsed } = group;
    const item = element("li");
    const row = chartButton("graph-legend-button",
      `Show ${name} sessions, ${duration(elapsed, true)}, ${percent.format(elapsed / total)} of recorded time`,
      () => select(timeline));
    row.append(legendRow(group, total));
    item.append(row);
    legend.append(item);
  }
  const layout = element("div", "graph-ring-layout");
  layout.append(ring, legend);
  container.replaceChildren(layout);
}

function topOfHour(at) {
  const date = new Date(at);
  return at - date.getMinutes() * 60_000 - date.getSeconds() * 1000 - date.getMilliseconds();
}

function renderSessionMap({ sessions, preferences }, day, select) {
  const container = byId("graph-sessions");
  const { lanes, start, end } = sessionsOnDay(sessions, day);
  if (start === undefined) {
    container.replaceChildren(element("p", "empty", "No sessions on this day."));
    return;
  }
  const left = topOfHour(start);
  const right = topOfHour(end - 1) + hourMs;
  const position = at => (at - left) / (right - left) * 100;
  const tickStep = Math.ceil((right - left) / (hourMs * 5)) * hourMs;
  const ticks = [];
  for (let at = left; at < right; at += tickStep) ticks.push(at);
  // Keep nearby axis labels from colliding when the last interval is partial.
  if (right - ticks.at(-1) < tickStep / 2) ticks.pop();
  ticks.push(right);

  const map = element("div", "graph-map");
  const axis = element("div", "graph-map-axis");
  axis.ariaHidden = "true";
  for (const at of ticks) {
    const tick = element("span", "graph-map-tick", hourLabel(new Date(at).getHours()));
    tick.style.left = `${position(at)}%`;
    axis.append(tick);
  }
  map.append(axis);
  const readout = element("p", "graph-inspector", "Select a time block to open its Timeline entry.");
  readout.ariaHidden = "true";
  const buttons = [];
  for (const phase of phases) {
    const lane = element("div", "graph-map-lane");
    const name = phaseLabels[phase];
    const track = element("div", "graph-track");
    for (const at of ticks.slice(1, -1)) {
      const line = element("span", "graph-map-gridline");
      line.style.left = `${position(at)}%`;
      track.append(line);
    }
    for (const row of lanes[phase]) {
      const label = row.label || row.site || (phase === "work" ? (row.web ? "Unnamed website activity" : "Offline work") : name);
      const when = `${timeLabel(row.start)} – ${timeLabel(row.end)}`;
      const title = preferences.showTabTitles && row.tabTitle;
      const category = phase === "work" && sessionCategory(row, preferences.categories);
      const details = [name, label === name ? "" : label, title, category, when, duration(row.end - row.start, true)]
        .filter(Boolean).join(" · ");
      const button = chartButton(`graph-block ${phase}`, `Show session, ${details}`, () => select({
        selection: {
          label: `${dateLabel(row.day)} · ${timeLabel(row.start)}`,
          matches: entry => entry.id === row.id && entry.day === row.day && entry.start === row.start,
        },
      }));
      button.style.left = `${position(row.start)}%`;
      button.style.width = `${position(row.end) - position(row.start)}%`;
      inspect(button, readout, details);
      buttons.push({ button, start: row.start });
      track.append(button);
    }
    const marker = element("span", "graph-lane-label");
    marker.append(swatch(phaseColors[phase]), element("span", "", name));
    lane.append(marker, track);
    map.append(lane);
  }
  enableArrowKeys(map, buttons.sort((a, b) => a.start - b.start).map(entry => entry.button), 1);
  container.replaceChildren(map, readout);
}

function heatColor(fraction) {
  return `color-mix(in srgb, var(--heat-peak) ${fraction ? 12 + fraction * 88 : 0}%, var(--soft))`;
}

function renderHeatmap(active, select) {
  const container = byId("graph-heatmap");
  if (!active.length) return noWork(container);
  const heat = activeHours(active);
  const peak = Math.max(...heat.flat());
  const readout = element("p", "graph-inspector");
  readout.ariaHidden = "true";
  const table = element("table", "graph-heatmap");
  table.setAttribute("aria-label", "Active time by weekday and local hour");
  const heading = element("tr");
  const emptyHead = element("th", "graph-heatmap-day");
  emptyHead.scope = "col";
  emptyHead.append(element("span", "sr-only", "Weekday"));
  heading.append(emptyHead);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  for (const hour of hours) {
    const head = element("th");
    head.scope = "col";
    head.append(element("span", hour % 6 ? "sr-only" : "", hourLabel(hour)));
    heading.append(head);
  }
  const head = element("thead");
  head.append(heading);
  table.append(head);

  const tableBody = element("tbody");
  const buttons = [];
  let peakIndex = -1;
  for (const weekday of weekdays) {
    const date = Date.UTC(2024, 0, weekday || 7);
    const name = fullWeekday.format(date);
    const line = element("tr");
    const axis = element("th", "graph-heatmap-day", shortWeekday.format(date));
    axis.scope = "row";
    line.append(axis);
    for (const hour of hours) {
      const elapsed = heat[weekday][hour];
      const label = `${name} · ${bucketName({ hour })}`;
      const details = `${label} · ${duration(elapsed, true)} active`;
      const tile = chartButton("graph-heat-tile", `Show sessions, ${details}`, () => select({
        phase: "work",
        selection: { label, matches: row => weekdayOf(row.day) === weekday && matchesBucket(row, { hour }) },
      }));
      tile.style.backgroundColor = heatColor(elapsed / peak);
      if (elapsed === peak && peakIndex < 0) {
        peakIndex = buttons.length;
        readout.textContent = `Peak · ${details}`;
      }
      inspect(tile, readout, details);
      const cell = element("td");
      cell.append(tile);
      line.append(cell);
      buttons.push(tile);
    }
    tableBody.append(line);
  }
  table.append(tableBody);
  enableArrowKeys(table, buttons, 24, peakIndex);
  const scroll = element("div", "graph-overflow");
  scroll.append(table);
  const scale = element("div", "graph-heat-scale");
  scale.setAttribute("aria-label", `Heatmap scale from 0 seconds to ${duration(peak, true)}`);
  scale.append(element("span", "", "0"));
  for (const degree of [0, .25, .5, .75, 1]) scale.append(swatch(heatColor(degree)));
  scale.append(element("span", "", duration(peak, true)));
  const footer = element("div", "graph-heat-footer");
  footer.append(readout, scale);
  container.replaceChildren(scroll, footer);
}

function renderLengths(active, select) {
  const container = byId("graph-lengths");
  if (!active.length) return noWork(container);
  const bins = sessionLengths(active);
  const peak = Math.max(...bins.map(bin => bin.count));
  if (!peak) {
    container.replaceChildren(element("p", "empty", "No sessions with a recorded start and end time."));
    return;
  }
  const plot = element("ul", "graph-histogram");
  for (const bin of bins) {
    const { label, count } = bin;
    const item = element("li");
    const button = chartButton("graph-histogram-column",
      `Show active entries lasting ${label}, ${count.toLocaleString()} ${count === 1 ? "entry" : "entries"}`,
      () => select({ phase: "work", selection: { label: `Duration ${label}`, matches: row => matchesLength(row, bin) } }));
    const bar = element("span", "graph-histogram-bar");
    bar.style.setProperty("--height", `${count / peak * 100}%`);
    bar.append(element("span", "graph-histogram-count", count.toLocaleString()));
    const field = element("span", "graph-histogram-track");
    field.append(bar);
    button.append(field, element("span", "graph-histogram-label", label));
    item.append(button);
    plot.append(item);
  }
  container.replaceChildren(plot);
}

function activityGroups(mode, report) {
  const { sites, categories, active, preferences } = report;
  if (mode === "titles" && !preferences.showTabTitles) {
    return { message: "Turn on Tab titles under Privacy → Default logging to see this report." };
  }
  if (!active.length) return { message: "No active work in this period." };
  const groups = mode === "sites" ? sites.map(site => ({ ...site, name: site.site }))
    : mode === "categories" ? categories : (report.titles ??= rankTabTitles(active));
  if (groups.length) return { groups };
  const message = mode === "titles" ? "No tab titles recorded in this period." : "No website activity in this period.";
  return { message };
}

function activitySelection(mode, { site, key, name }) {
  const selection = mode === "titles"
    ? { label: name, needsTabTitles: true, matches: row => row.site === site && row.tabTitle === name }
    : undefined;
  return { site, category: key, phase: "work", selection };
}

function describeActivity({ name, site, elapsed }, mode, total) {
  const label = mode === "titles" && site ? `${name} on ${site}` : name;
  return `Show sessions for ${label}, ${duration(elapsed, true)}, ${percent.format(elapsed / total)} of active time`;
}

function renderRankings(mode, report, select) {
  const container = byId("graph-rankings");
  const description = byId("graph-rank-description");
  description.textContent = "Share of active time";
  const { groups, message } = activityGroups(mode, report);
  if (message) {
    container.replaceChildren(element("p", "empty", message));
    return;
  }

  const total = report.totals.work;
  const limit = 6;
  if (groups.length > limit) description.textContent = `Top ${limit} of ${groups.length.toLocaleString()} · Share of active time`;
  const list = element("ul", "graph-rank-list");
  for (const group of groups.slice(0, limit)) {
    const { name, site, elapsed } = group;
    const share = percent.format(elapsed / total);
    const button = chartButton("graph-rank-button", describeActivity(group, mode, total),
      () => select(activitySelection(mode, group)));
    const title = element("span", "graph-rank-name");
    title.append(element("span", "", name));
    if (mode === "titles") title.append(element("small", "", site));
    const text = element("span", "graph-rank-line");
    text.append(title, element("span", "graph-legend-value", duration(elapsed, true)),
      element("span", "graph-share", share));
    const track = element("span", "graph-rank-track");
    const fill = element("span", "graph-rank-fill");
    fill.style.width = `${elapsed / total * 100}%`;
    track.append(fill);
    button.append(text, track);
    const item = element("li");
    item.append(button);
    list.append(item);
  }
  container.replaceChildren(list);
}

function categoryBreakdown(groups) {
  return leadingGroups(groups, 5, "Other categories").map((group, index) => {
    const color = groupColors[index];
    const sites = group.sites ? [...group.sites].map(([site, elapsed]) => ({
      site, name: site || "Work without a website name", elapsed,
    })).sort((a, b) => b.elapsed - a.elapsed || a.name.localeCompare(b.name)) : [];
    const children = sites.length ? leadingGroups(sites, 3, "Other websites") : [group];
    return {
      ...group,
      color,
      children: children.map((site, i) => ({
        ...site, color: `color-mix(in srgb, ${color} ${86 - i * 19}%, var(--surface))`,
      })),
    };
  });
}

function renderCategories(container, categories, total, select) {
  const groups = categoryBreakdown(categories);
  const ring = element("div", "graph-ring category-ring");
  ring.append(ringSegments(groups, total, "graph-ring-inner"),
    ringSegments(groups.flatMap(group => group.children), total, "graph-ring-outer"),
    ringLabel(total, "Active time"));
  const legend = element("ul", "graph-legend-list");
  for (const group of groups) {
    const { key, name } = group;
    const item = element("li");
    if (!key) {
      const row = element("div", "graph-legend-static");
      row.append(legendRow(group, total));
      item.append(row);
      legend.append(item);
      continue;
    }
    const detail = element("details", "graph-category-detail");
    const summary = element("summary");
    summary.title = name;
    summary.append(symbol("chevron_right"), legendRow(group, total));
    const list = element("ul", "graph-category-sites");
    const showCategory = chartButton("graph-legend-button",
      `Show all active sessions in ${name}`, () => select({ category: key, phase: "work" }));
    showCategory.textContent = "Open in Timeline";
    const all = element("li");
    all.append(showCategory);
    list.append(all);
    for (const site of group.children) {
      const child = element("li");
      const data = legendRow(site, total);
      if (site.site === undefined) {
        const row = element("div", "graph-legend-static");
        row.append(data);
        child.append(row);
      } else {
        const button = chartButton("graph-legend-button",
          `Show ${site.name} in ${name}, ${duration(site.elapsed, true)}, ${percent.format(site.elapsed / total)} of active time`,
          () => select({
            site: site.site, category: key, phase: "work",
            selection: site.site ? undefined : { label: site.name, matches: row => !row.site },
          }));
        button.append(data);
        child.append(button);
      }
      list.append(child);
    }
    detail.append(summary, list);
    item.append(detail);
    legend.append(item);
  }
  const layout = element("div", "graph-ring-layout");
  layout.append(ring, legend);
  container.replaceChildren(layout);
}

function renderBreakdown(mode, report, select) {
  const container = byId("graph-categories");
  byId("graph-breakdown-description").textContent = breakdownDescriptions[mode];
  const { groups, message } = activityGroups(mode, report);
  if (message) {
    container.replaceChildren(element("p", "empty", message));
    return;
  }

  const total = report.totals.work;
  if (mode === "categories") {
    renderCategories(container, groups, total, select);
    return;
  }

  const byTitle = mode === "titles";
  const slices = leadingGroups(groups, 5, byTitle ? "Other tab titles" : "Other websites").map((group, index) => ({
    ...group,
    color: groupColors[index],
    timeline: group.site !== undefined ? activitySelection(mode, group) : null,
  }));
  const missing = total - groups.reduce((sum, group) => sum + group.elapsed, 0);
  if (missing > 0) {
    const name = byTitle ? "No recorded tab title" : "Work without a website name";
    slices.push({
      name, elapsed: missing, color: "var(--muted)",
      timeline: {
        phase: "work",
        selection: { label: name, needsTabTitles: byTitle, matches: byTitle ? row => !row.tabTitle : row => !row.site },
      },
    });
  }

  const ring = element("div", "graph-ring");
  ring.append(ringSegments(slices, total, "graph-ring-outer"), ringLabel(total, "Active time"));
  const legend = element("ul", "graph-legend-list");
  for (const slice of slices) {
    const item = element("li");
    const row = slice.timeline
      ? chartButton("graph-legend-button", describeActivity(slice, mode, total), () => select(slice.timeline))
      : element("div", "graph-legend-static");
    row.append(legendRow(slice, total, byTitle ? slice.site : undefined));
    item.append(row);
    legend.append(item);
  }
  const layout = element("div", "graph-ring-layout");
  layout.append(ring, legend);
  container.replaceChildren(layout);
}

export function bindGraphs(select) {
  const date = byId("graph-day");
  const status = byId("graphs-status");
  const chartPanels = byId("graphs-content").querySelectorAll(".graph-card");
  let report;
  let day;
  let range;
  let trendMode = "bars";
  let rankMode = "sites";
  let breakdownMode = "categories";

  function renderTrend(rows, drillDown, mode) {
    const { from, to } = report;
    byId("graph-scale").textContent = activityScale(from, to);
    const readout = byId("trend-inspector");
    readout.textContent = "Select a time period to open its sessions in Timeline.";
    const { groups, seriesFor } = activitySeries(rows, mode);
    const keys = groups.map(group => group.key);
    byId("trend-key").replaceChildren(...groups.map(({ name, color }) => {
      const item = element("span");
      item.title = name;
      item.append(swatch(color), element("span", "graph-key-name", name));
      return item;
    }));
    renderActivityChart(byId("graph-trend"), activityBuckets(rows, from, to, keys, seriesFor), {
      phases: keys,
      mode: trendMode,
      labels: Object.fromEntries(groups.map(({ key, name }) => [key, name])),
      colors: Object.fromEntries(groups.map(({ key, color }) => [key, color])),
      onSelect: bucket => drillDown({ bucket, phases }),
      onInspect: (name, details) => { readout.textContent = [name, ...details].join(" · "); },
    });
  }

  const trend = bindChartGrouping("trend-card", renderTrend, select, { initialMode: "sites" });
  const mix = bindChartGrouping("mix-card", (rows, drillDown, mode) =>
    renderMix(activitySeries(rows, mode).groups, drillDown), select, { initialMode: "sites" });
  const sessionMap = bindChartGrouping("session-map-card",
    (rows, drillDown) => renderSessionMap({ sessions: rows, preferences: report.preferences }, day, drillDown),
    options => select({ ...options, bucket: options.selection ? undefined : { from: day, to: day } }));
  const heatmap = bindChartGrouping("heatmap-card", renderHeatmap, select, { activeOnly: true });
  const lengths = bindChartGrouping("lengths-card", renderLengths, select, { activeOnly: true });
  const groupedCharts = [trend, mix, sessionMap, heatmap, lengths];

  bindModes(byId("graph-trend-modes"), mode => {
    trendMode = mode;
    trend.render();
  });
  bindModes(byId("graph-rank-modes"), mode => {
    rankMode = mode;
    renderRankings(rankMode, report, select);
  });
  bindModes(byId("graph-breakdown-modes"), mode => {
    breakdownMode = mode;
    renderBreakdown(breakdownMode, report, select);
  });
  date.addEventListener("change", () => {
    if (isDay(date.value) && date.value >= report.from && date.value <= report.to) day = date.value;
    else date.value = day;
    sessionMap.render();
  });

  return (data, failed) => {
    const hasData = Boolean(data?.sessions.length);
    for (const panel of chartPanels) panel.hidden = !hasData;
    status.hidden = hasData || failed;
    status.textContent = data ? "No sessions in this period." : "Loading graphs…";
    if (!hasData) {
      report = undefined;
      for (const chart of groupedCharts) chart.update();
      return;
    }

    const { sessions, from, to, preferences } = data;
    const key = from + "/" + to;
    if (key !== range) {
      range = key;
      day = sessions.at(-1).day;
    }
    date.min = from;
    date.max = to;
    date.value = day;
    byId("graph-day-field").hidden = from === to;
    const { totals, sites } = summarize(sessions);
    const grouping = createChartGroups(sessions, preferences);
    const { active } = grouping;
    const categories = workByCategory(active, preferences.categories, { includeSites: true });
    report = { ...data, totals, sites, categories, active };
    for (const chart of groupedCharts) chart.update(grouping);
    renderRankings(rankMode, report, select);
    renderBreakdown(breakdownMode, report, select);
  };
}
