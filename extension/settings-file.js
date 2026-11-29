import { readAppearanceSettings } from "./appearance.js";
import { upgradeAppearance, validateAppearanceLibrary } from "./appearance-presets.js";
import { readPreferences } from "./preferences.js";
import { localDay } from "./tracking.js";

const format = "work-and-away-settings";
const objectRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

async function mapImages(appearance, convert) {
  const next = { ...appearance, popupAppearance: { ...appearance.popupAppearance } };
  const images = [
    [next, "background"], [next, "backgroundGlassImage"], [next, "glassImage"], [next, "sidebarGlassImage"],
    [next.popupAppearance, "background"], [next.popupAppearance, "backgroundGlassImage"], [next.popupAppearance, "glassImage"],
  ];
  for (const [settings, key] of images) {
    settings[key] = settings[key] == null ? null : await convert(settings[key]);
  }
  return next;
}

async function mapPresets(library, transform) {
  const presets = [];
  for (const preset of library.presets) {
    presets.push({ ...preset, appearance: await transform(preset.appearance) });
  }
  return { ...library, presets };
}

async function encodeImage({ name, image }) {
  const bytes = new Uint8Array(await image.arrayBuffer());
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  }
  return { name, type: image.type, data: btoa(chunks.join("")) };
}

function decodeImage(record) {
  const error = "The settings file contains an invalid image.";
  if (!objectRecord(record) || typeof record.name !== "string" || typeof record.data !== "string"
    || !record.data || !["image/webp", "image/png", "image/jpeg", "image/gif"].includes(record.type)) {
    throw new Error(error);
  }
  let binary;
  try {
    binary = atob(record.data);
  } catch {
    throw new Error(error);
  }
  if (!binary.length) throw new Error(error);
  const bytes = Uint8Array.from(binary, byte => byte.charCodeAt(0));
  return { id: crypto.randomUUID(), name: record.name.slice(0, 255), image: new Blob([bytes], { type: record.type }) };
}

export async function makeSettingsFile(preferences, appearance) {
  const saved = readPreferences(preferences);
  // These values describe the browser's current tracking state.
  const { paused, overrideUntil, backupReminder, ...portable } = saved;
  portable.backupReminder = backupReminder && { days: backupReminder.days, time: backupReminder.time };
  return {
    format,
    version: 2,
    preferences: portable,
    appearance: await mapPresets(upgradeAppearance(appearance, saved.theme),
      settings => mapImages(readAppearanceSettings(settings), encodeImage)),
  };
}

export async function readSettingsFile(file, at, current) {
  if (file?.format !== format || ![1, 2].includes(file.version) || !objectRecord(file.preferences)
    || !objectRecord(file.appearance) || (file.version === 1 && !objectRecord(file.appearance.popupAppearance))) {
    throw new Error("Choose a settings JSON file exported from Work & Away.");
  }
  const { backupReminder: reminder, showTabTitles } = file.preferences;
  const preferences = readPreferences({
    ...file.preferences,
    paused: current.paused,
    showTabTitles: typeof showTabTitles === "boolean" ? showTabTitles : current.showTabTitles,
    overrideUntil: 0,
    backupReminder: reminder && { ...reminder, since: localDay(at) },
  });
  const decode = async settings => readAppearanceSettings(await mapImages(settings, decodeImage));
  return {
    preferences,
    appearance: file.version === 1
      ? upgradeAppearance(await decode(file.appearance), preferences.theme)
      : await mapPresets(validateAppearanceLibrary(file.appearance), decode),
  };
}
