import { PHASE_LABELS } from "./analytics.js";
import { sessionCategory } from "./preferences.js";
import { shiftDate } from "./totals-weeks.js";
import { phaseOf } from "./tracking.js";

const phases = ["work", "pause", "idle"];
const emptyTime = () => ({ work: 0, pause: 0, idle: 0 });
const elapsed = row => row.end - row.start;
const seconds = time => Number((time / 1000).toFixed(3));
const hours = time => Number((time / 3_600_000).toFixed(2));
const utc = time => new Date(time).toISOString();
const utcMinute = time => utc(time).slice(0, 16) + "Z";

function csvCell(value) {
  if (typeof value === "number") return String(value);
  const text = /^[\t\r\n]/.test(value) || /^[=+\-@＝＋－＠]/.test(value.trimStart()) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

function writeCsv(columns, rows) {
  return [columns.join(","), ...rows.map(row => row.map(csvCell).join(",")), ""].join("\r\n");
}

function dailyRows(sessions, from, to) {
  const byDay = new Map();
  for (const row of sessions) {
    const time = byDay.get(row.day) ?? emptyTime();
    time[phaseOf(row)] += elapsed(row);
    byDay.set(row.day, time);
  }
  const rows = [];
  for (let day = from; day <= to; day = shiftDate(day, 1)) {
    const { work, pause, idle } = byDay.get(day) ?? emptyTime();
    rows.push([day, hours(work), hours(pause), hours(idle), hours(work + pause)]);
    if (day === to) break;
  }
  return rows;
}

function byWebsite(sessions) {
  const groups = new Map();
  for (const row of sessions) {
    const { day, site = "", tabTitle = "", app = "" } = row;
    const key = JSON.stringify([day, site, tabTitle, app]);
    const group = groups.get(key) ?? { day, site, tabTitle, app, time: emptyTime() };
    group.time[phaseOf(row)] += elapsed(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.day.localeCompare(b.day) ||
    a.site.localeCompare(b.site) || a.tabTitle.localeCompare(b.tabTitle));
}

function activityBlocks(ordered) {
  const blocks = [];
  for (const row of ordered) {
    const phase = phaseOf(row);
    const activity = phase === "work" ? "Active" : "Idle";
    let block = blocks.at(-1);
    if (block?.day === row.day && block.activity === activity && block.end === row.start) {
      block.end = row.end;
    } else {
      block = { day: row.day, activity, start: row.start, end: row.end, time: emptyTime() };
      blocks.push(block);
    }
    block.time[phase] += elapsed(row);
  }
  return blocks;
}

function durationCells(time) {
  return [seconds(time.work + time.pause + time.idle), ...phases.map(phase => seconds(time[phase]))];
}

export function activityCsv(sessions, { from, to, detail, categories = [] }) {
  const selected = sessions.filter(row => !row.personal && row.day >= from && row.day <= to);
  if (detail === "simple") {
    return writeCsv(["date", "active_hours", "short_idle_hours", "long_idle_hours", "total_hours"],
      dailyRows(selected, from, to));
  }

  const columns = ["row_type", "date", "activity", "website", "tab_title", "application", "start_utc", "end_utc",
    "duration_seconds", "active_seconds", "short_idle_seconds", "long_idle_seconds"];
  const full = detail === "full";
  const blanks = full ? ["", "", "", "", "", ""] : [];
  const ordered = [...selected].sort((a, b) => a.start - b.start || a.end - b.end);
  const rows = byWebsite(selected).map(({ day, site, tabTitle, app, time }) =>
    ["activity_total", day, "", site, tabTitle, app, "", "", ...durationCells(time), ...blanks]);
  for (const block of activityBlocks(ordered)) {
    rows.push(["activity_block", block.day, block.activity, "", "", "", utcMinute(block.start), utcMinute(block.end),
      ...durationCells(block.time), ...blanks]);
  }
  if (full) {
    columns.push("label", "category", "notes", "project", "tags", "break_type");
    for (const row of ordered) {
      const phase = phaseOf(row);
      const time = { ...emptyTime(), [phase]: elapsed(row) };
      rows.push(["session", row.day, PHASE_LABELS[phase], row.site ?? "", row.tabTitle ?? "", row.app ?? "",
        utc(row.start), utc(row.end), ...durationCells(time), row.label ?? "", sessionCategory(row, categories),
        row.note ?? "", row.project ?? "", (row.tags ?? []).join(", "), row.breakType ?? ""]);
    }
  }
  return writeCsv(columns, rows);
}
