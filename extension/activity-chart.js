import { PHASE_LABELS } from "./analytics.js";
import { daysInRange } from "./tracking.js";
import { dateLabel, duration, element, hourLabel } from "./view.js";

export function activityScale(from, to) {
  if (from === to) return "By hour";
  return daysInRange(from, to) <= 28 ? "By day" : "Grouped by date range";
}

export function bucketName(item) {
  if (item.hour !== undefined) return `${hourLabel(item.hour)} – ${hourLabel((item.hour + 1) % 24)}`;
  return item.from === item.to ? dateLabel(item.from) : `${dateLabel(item.from)} – ${dateLabel(item.to)}`;
}

function chartSegment(classes, color) {
  const segment = element("span", classes);
  if (color) segment.style.setProperty("--chart-color", color);
  return segment;
}

function addCurves(plot, buckets, phases, ceiling, colors) {
  const curves = element("div", "chart-curves");
  curves.ariaHidden = "true";
  for (const phase of phases) {
    const points = buckets.map((item, i) => ({
      x: 100 * (i + .5) / buckets.length,
      y: 100 * (1 - item[phase] / ceiling),
    }));
    const top = points.map(({ x, y }) => `${x}% calc(${y}% - var(--chart-half-stroke, 1.5px))`);
    const bottom = points.reverse().map(({ x, y }) => `${x}% calc(${y}% + var(--chart-half-stroke, 1.5px))`);
    const line = chartSegment(`chart-curve chart-segment ${phase}`, colors[phase]);
    line.style.clipPath = `polygon(${[...top, ...bottom].join(",")})`;
    curves.append(line);
  }
  plot.append(curves);
}

export function renderActivityChart(container, buckets, {
  phases,
  onSelect,
  onInspect,
  labels = PHASE_LABELS,
  colors = {},
  mode = "bars",
}) {
  if (!phases.length) {
    container.replaceChildren(element("p", "empty chart-empty", "Select an activity to show it on the chart."));
    return;
  }

  const isLine = mode === "line";
  const drawnPhases = isLine ? phases.filter(phase => buckets.some(item => item[phase])) : phases;
  const height = item => phases.reduce((sum, phase) => sum + item[phase], 0);
  const peak = Math.max(...buckets.map(item => isLine ? Math.max(...phases.map(phase => item[phase])) : height(item)));
  const step = [15_000, 60_000, 300_000, 900_000, 1_200_000, 1_800_000, 2_700_000, 3_600_000, 7_200_000, 10_800_000, 14_400_000, 43_200_000]
    .find(size => size * 3 >= peak) ?? Math.ceil(peak / 10_800_000) * 3_600_000;
  const ceiling = step * 3;

  const axis = element("div", "chart-axis");
  for (const value of [ceiling, step * 2, step, 0]) {
    axis.append(element("span", "", duration(value)));
  }
  axis.ariaHidden = "true";
  const grid = element("div", "chart-grid");
  grid.style.setProperty("--columns", buckets.length);
  const plot = element("div", "plot");
  const dates = element("div", "chart-dates");
  if (isLine) addCurves(plot, buckets, drawnPhases, ceiling, colors);

  // Distribute ticks across the full range, including both endpoints.
  const steps = Math.min(6, buckets.length - 1);
  const ticks = Array.from({ length: steps + 1 }, (_, i) =>
    Math.round(i * (buckets.length - 1) / (steps || 1)));
  buckets.forEach((item, index) => {
    const name = bucketName(item);
    const details = phases.filter(phase => item[phase]).map(phase => `${labels[phase]} ${duration(item[phase], true)}`);
    if (!details.length) details.push("No recorded time");
    const button = element("button", "chart-column");
    button.type = "button";
    button.title = [name, ...details].join("\n");
    button.setAttribute("aria-label", `Show sessions for ${[name, ...details].join(", ")}`);
    button.addEventListener("click", () => onSelect(item));
    if (onInspect) {
      button.addEventListener("pointerenter", () => onInspect(name, details));
      button.addEventListener("focus", () => onInspect(name, details));
    }
    if (isLine) {
      for (const phase of drawnPhases) {
        const point = chartSegment(`chart-point chart-segment ${phase}`, colors[phase]);
        point.style.bottom = `${100 * item[phase] / ceiling}%`;
        button.append(point);
      }
    } else {
      const stack = element("span", "chart-stack");
      stack.style.height = `${height(item) * 100 / ceiling}%`;
      for (const phase of phases) {
        if (!item[phase]) continue;
        const bar = chartSegment(`chart-segment ${phase}`, colors[phase]);
        bar.style.flexGrow = item[phase];
        stack.append(bar);
      }
      button.append(stack);
    }
    plot.append(button);

    if (ticks.includes(index)) {
      const label = item.hour !== undefined ? hourLabel(item.hour) : dateLabel(item.from);
      const tick = element("span", "", label);
      tick.style.gridColumnStart = index + 1;
      dates.append(tick);
    }
  });

  grid.append(plot, dates);
  container.replaceChildren(axis, grid);
}
