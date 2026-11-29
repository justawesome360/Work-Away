import { mergeAppearance } from "./appearance.js";
import { THEMES } from "./preferences.js";
import { isClockTime } from "./schedule.js";

export const appearanceVersion = 2;
const defaultId = "default";
const modes = ["manual", "device", "schedule"];
const assignments = ["manualId", "lightId", "darkId"];
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const validId = id => typeof id === "string" && /^[\w-]{1,80}$/.test(id);
const validName = name => typeof name === "string" && name.trim().length > 0 && name.length <= 80;

export function upgradeAppearance(saved, legacyTheme) {
  if (saved?.version === appearanceVersion) return saved;
  const theme = THEMES.includes(legacyTheme) ? legacyTheme : "system";
  return {
    version: appearanceVersion,
    presets: [{ id: defaultId, name: "Default", appearance: { ...saved, theme } }],
    mode: "manual",
    manualId: defaultId,
    lightId: defaultId,
    darkId: defaultId,
    schedule: [],
  };
}

export function validateAppearanceLibrary(library) {
  const invalid = new Error("The settings file contains invalid appearance presets or switch rules.");
  if (library?.version !== appearanceVersion || !modes.includes(library.mode)
    || !Array.isArray(library.presets) || !library.presets.length || !Array.isArray(library.schedule)) throw invalid;
  const ids = new Set();
  for (const preset of library.presets) {
    if (!validId(preset?.id) || ids.has(preset.id) || !validName(preset.name) || !isObject(preset.appearance)) throw invalid;
    ids.add(preset.id);
  }
  if (assignments.some(key => !ids.has(library[key]))) throw invalid;
  const times = new Set();
  for (const entry of library.schedule) {
    if (!isClockTime(entry?.time) || times.has(entry.time) || !ids.has(entry.presetId)) throw invalid;
    times.add(entry.time);
  }
  return { ...library, schedule: sortSwitches(library.schedule) };
}

function sortSwitches(schedule) {
  return [...schedule].sort((a, b) => a.time.localeCompare(b.time));
}

export function findAppearancePreset(library, id) {
  return library.presets.find(preset => preset.id === id);
}

export function activeAppearancePreset(library, deviceTheme, now = new Date()) {
  let id = library.manualId;
  if (library.mode === "device") id = deviceTheme === "dark" ? library.darkId : library.lightId;
  if (library.mode === "schedule" && library.schedule.length) {
    const time = [now.getHours(), now.getMinutes()].map(value => String(value).padStart(2, "0")).join(":");
    const entry = library.schedule.findLast(switchAt => switchAt.time <= time) ?? library.schedule.at(-1);
    id = entry.presetId;
  }
  return findAppearancePreset(library, id) ?? library.presets[0];
}

function requirePreset(library, id) {
  const preset = findAppearancePreset(library, id);
  if (!preset) throw new Error("That appearance preset is unavailable.");
  return preset;
}

function presetName(value) {
  if (!validName(value)) throw new Error("Enter a name between 1 and 80 characters.");
  return value.trim();
}

export function changeAppearanceLibrary(library, action) {
  const { presets, schedule } = library;
  switch (action.type) {
    case "create": {
      const { id, sourceId, name } = action;
      if (!validId(id) || findAppearancePreset(library, id)) throw new Error("Couldn’t create the preset. Try again.");
      const source = requirePreset(library, sourceId);
      const preset = { id, name: presetName(name), appearance: source.appearance };
      return { ...library, presets: [...presets, preset], manualId: library.mode === "manual" ? id : library.manualId };
    }
    case "import":
    case "add-bundled": {
      const { id, name, appearance } = action;
      const existing = findAppearancePreset(library, id);
      if (!validId(id) || (existing && action.type === "import") || !isObject(appearance)) {
        throw new Error("Couldn’t import this preset.");
      }
      const next = existing ? presets : [...presets, { id, name: presetName(name), appearance }];
      return { ...library, presets: next, manualId: library.mode === "manual" ? id : library.manualId };
    }
    case "rename": {
      const preset = requirePreset(library, action.id);
      const name = presetName(action.name);
      return { ...library, presets: presets.map(item => item === preset ? { ...item, name } : item) };
    }
    case "move": {
      const index = presets.indexOf(requirePreset(library, action.id));
      const { offset } = action;
      if (offset !== -1 && offset !== 1) throw new Error("Choose a direction to move the preset.");
      const next = index + offset;
      if (next < 0 || next >= presets.length) return library;
      const ordered = [...presets];
      [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
      return { ...library, presets: ordered };
    }
    case "update": {
      const preset = requirePreset(library, action.id);
      const appearance = mergeAppearance(preset.appearance, action.patch);
      return { ...library, presets: presets.map(item => item === preset ? { ...item, appearance } : item) };
    }
    case "delete": {
      requirePreset(library, action.id);
      if (presets.length === 1) throw new Error("Keep at least one appearance preset.");
      const remaining = presets.filter(item => item.id !== action.id);
      const replacement = { ...library, presets: remaining, schedule: schedule.filter(item => item.presetId !== action.id) };
      for (const key of assignments) if (replacement[key] === action.id) replacement[key] = remaining[0].id;
      return replacement;
    }
    case "mode":
      if (!modes.includes(action.mode)) throw new Error("Choose a preset switching mode.");
      return { ...library, mode: action.mode };
    case "assign":
      requirePreset(library, action.id);
      if (!assignments.includes(action.role)) throw new Error("Choose a preset assignment.");
      return { ...library, [action.role]: action.id };
    case "schedule": {
      const { time, presetId, previousTime } = action;
      requirePreset(library, presetId);
      if (!isClockTime(time)) throw new Error("Choose a start time.");
      if (previousTime && !schedule.some(item => item.time === previousTime)) throw new Error("That switch was edited in another window.");
      const others = schedule.filter(item => item.time !== previousTime);
      if (others.some(item => item.time === time)) throw new Error("A preset already starts at that time.");
      return { ...library, schedule: sortSwitches([...others, { time, presetId }]) };
    }
    case "remove-switch":
      return { ...library, schedule: schedule.filter(item => item.time !== action.time) };
    default:
      throw new Error("Choose a preset action.");
  }
}
