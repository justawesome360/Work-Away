import { activeAppearancePreset } from "./appearance-presets.js";
import { readLayout } from "./customization.js";
import { widgetNames, widgetPlacements } from "./widget-model.js";

const version = 1;
const defaultId = "default";
const defaults = readLayout();
const keys = Object.keys(defaults);
const validId = id => typeof id === "string" && /^[\w-]{1,80}$/.test(id);
const validName = name => typeof name === "string" && name.trim().length > 0 && name.length <= 80;

export function migrateLayouts(appearance, scheme, at) {
  const active = activeAppearancePreset(appearance, scheme, at);
  const presets = [{ id: defaultId, name: "Default layout", layout: defaults }];
  const known = new Map([[JSON.stringify(defaults), defaultId]]);
  let activeId = defaultId;
  for (const preset of [active, ...appearance.presets]) {
    const layout = readLayout(preset.appearance);
    const key = JSON.stringify(layout);
    let id = known.get(key);
    if (!id) {
      id = crypto.randomUUID();
      presets.push({ id, name: preset.name, layout });
      known.set(key, id);
    }
    if (preset === active) activeId = id;
  }
  return { version, activeId, presets };
}

export function detachLegacyLayouts(library) {
  let changed = false;
  const presets = library.presets.map(preset => {
    if (!keys.some(key => Object.hasOwn(preset.appearance, key))) return preset;
    const appearance = { ...preset.appearance };
    for (const key of keys) delete appearance[key];
    changed = true;
    return { ...preset, appearance };
  });
  return changed ? { ...library, presets } : library;
}

export function validateLayoutLibrary(library) {
  const invalid = new Error("The settings file contains invalid layouts.");
  if (library?.version !== version || !Array.isArray(library.presets) || !library.presets.length) throw invalid;
  const ids = new Set();
  for (const preset of library.presets) {
    if (!validId(preset?.id) || ids.has(preset.id) || !validName(preset.name)
      || !preset.layout || typeof preset.layout !== "object" || Array.isArray(preset.layout)) throw invalid;
    ids.add(preset.id);
  }
  if (!ids.has(library.activeId)) throw invalid;
  return library;
}

export function activeLayout(library) {
  return library.presets.find(preset => preset.id === library.activeId);
}

function layoutName(name) {
  if (!validName(name)) throw new Error("Enter a name between 1 and 80 characters.");
  return name.trim();
}

function updateLayout(library, preset, patch) {
  const layout = readLayout({ ...preset.layout, ...patch,
    sidebarOrderVersion: patch.sidebarOrder === undefined ? preset.layout.sidebarOrderVersion : defaults.sidebarOrderVersion });
  return { ...library, presets: library.presets.map(item => item === preset ? { ...item, layout } : item) };
}

export function changeLayoutLibrary(library, action) {
  const { presets } = library;
  const preset = presets.find(item => item.id === action.id);
  if (!preset) throw new Error("That layout is unavailable.");
  switch (action.type) {
    case "select":
      return { ...library, activeId: preset.id };
    case "create": {
      const id = action.newId;
      if (!validId(id) || presets.some(item => item.id === id)) throw new Error("Couldn’t create the layout. Try again.");
      const copy = { id, name: layoutName(action.name), layout: preset.layout };
      return { ...library, activeId: id, presets: [...presets, copy] };
    }
    case "rename": {
      const name = layoutName(action.name);
      return { ...library, presets: presets.map(item => item === preset ? { ...item, name } : item) };
    }
    case "update":
      return updateLayout(library, preset, action.patch);
    case "place-widget": {
      const { surface, widget, added } = action;
      if (!Object.hasOwn(widgetPlacements, surface) || !Object.hasOwn(widgetNames, widget)) {
        throw new Error("Choose a widget and where to place it.");
      }
      const key = widgetPlacements[surface];
      const current = Array.isArray(preset.layout[key]) ? preset.layout[key] : [];
      const selected = added ? [...current, widget] : current.filter(id => id !== widget);
      return updateLayout(library, preset, { [key]: selected });
    }
    case "delete": {
      if (presets.length === 1) throw new Error("Keep at least one layout.");
      const remaining = presets.filter(item => item !== preset);
      return { ...library, presets: remaining, activeId: library.activeId === preset.id ? remaining[0].id : library.activeId };
    }
    default:
      throw new Error("Choose a layout action.");
  }
}
