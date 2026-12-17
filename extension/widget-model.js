import { localDay } from "./tracking.js";

export const widgetNames = {
  reef: "Goal aquarium", clock: "Analog clock", lcd: "Daily timer",
  spectrum: "Activity visualizer", week: "Week & earnings",
  date: "Pocket calendar", breathing: "Breathing bubble", dice: "Dice tray",
};

export const widgetPlacements = { overview: "overviewWidgets", popup: "popupWidgets" };
export const activityNames = { work: "Working", rest: "On a break", done: "Done for today" };
const ids = Object.keys(widgetNames);

export function widgetSettings(saved = {}) {
  const ordered = Array.isArray(saved?.order) ? saved.order.filter(id => ids.includes(id)) : [];
  const sizes = {};
  for (const id of ids) {
    const value = saved?.sizes?.[id];
    sizes[id] = ["standard", "wide", "full", "hidden"].includes(value) ? value : id === "reef" ? "wide" : "standard";
  }
  return {
    order: [...new Set([...ordered, ...ids])],
    sizes,
    wallpaper: ["coast", "ridge"].includes(saved?.wallpaper) ? saved.wallpaper : "",
    motion: saved?.motion !== false,
    presets: Object.fromEntries(Object.keys(activityNames).map(id =>
      [id, typeof saved?.presets?.[id] === "string" ? saved.presets[id] : ""])),
  };
}

export function activityMode({ status, live, preferences, personal, focus, nextStart, observedAt }) {
  if (preferences.dailyGoal && live.today >= preferences.dailyGoal * 60_000) return "done";
  if (status === "scheduled" && live.today > 0 && (!nextStart || localDay(nextStart) !== localDay(observedAt))) return "done";
  if (preferences.paused || personal || ["manual", "scheduled", "break", "idle", "unfocused", "locked"].includes(status)
    || focus?.phase === "break") return "rest";
  return "work";
}

export function aquariumProgress({ live, preferences }) {
  const target = preferences.dailyGoal * 60_000;
  // Start with a resident fish. Without a goal, grow the school by the hour.
  const fraction = target ? live.today / target : live.today / (8 * 3_600_000);
  return { target, count: 1 + Math.floor(8 * Math.min(1, fraction)) };
}
