import { readAppearanceSettings } from "./appearance.js";
import { upgradeAppearance, validateAppearanceLibrary } from "./appearance-presets.js";
import { readBlockingBackup } from "./blocking/backup.js";
import { readLayout } from "./customization.js";
import { migrateLayouts, validateLayoutLibrary } from "./layout-presets.js";
import { readPreferences } from "./preferences.js";
import { localDay } from "./tracking.js";
import { SETTINGS_FORMAT, supportsBackup } from "./backup-files.js";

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
  for (const surface of [next, next.popupAppearance]) {
    const slides = Array.isArray(surface.slides) ? surface.slides.slice(0, 24) : [];
    surface.slides = [];
    for (const slide of slides) surface.slides.push(await convert(slide));
  }
  return next;
}

async function mapLayoutImages(layout, convert) {
  const icons = Array.isArray(layout.siteIcons) ? layout.siteIcons.slice(0, 150) : [];
  const siteIcons = [];
  for (const icon of icons) {
    if (!objectRecord(icon)) continue;
    siteIcons.push({ ...icon, image: icon.image ? await convert(icon.image) : null });
  }
  return { ...layout, siteIcons };
}

async function mapPresets(library, transform) {
  const presets = [];
  for (const preset of library.presets) {
    presets.push({ ...preset, appearance: await transform(preset.appearance) });
  }
  return { ...library, presets };
}

async function mapLayouts(library, transform) {
  const presets = [];
  for (const preset of library.presets) {
    presets.push({ ...preset, layout: await transform(preset.layout) });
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
    || !record.data || record.data.length > 24_000_000 || !["image/webp", "image/png", "image/jpeg", "image/gif"].includes(record.type)) {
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

export async function makeSettingsFile(preferences, { appearance, layouts, blocking }) {
  const saved = readPreferences(preferences);
  // These values describe the browser's current tracking state.
  const { paused, pausedUntil, overrideUntil, backupReminder, desktopEnabled, privacyConfirmation, ...portable } = saved;
  portable.backupReminder = backupReminder && { days: backupReminder.days, time: backupReminder.time };
  return {
    format: SETTINGS_FORMAT,
    version: 3,
    preferences: portable,
    appearance: await mapPresets(appearance,
      settings => mapImages(readAppearanceSettings(settings), encodeImage)),
    layouts: await mapLayouts(layouts, layout => mapLayoutImages(readLayout(layout), encodeImage)),
    ...(blocking === undefined ? {} : { blocking }),
  };
}

export async function readSettingsFile(file, at, current, scheme) {
  if (!supportsBackup(file, SETTINGS_FORMAT) || !objectRecord(file.preferences)
    || !objectRecord(file.appearance) || (file.version === 1 && !objectRecord(file.appearance.popupAppearance))) {
    throw new Error("Choose a settings JSON file exported from Work & Away.");
  }
  const blocking = file.blocking === undefined ? undefined : readBlockingBackup(file.blocking, at);
  const { backupReminder: reminder, showTabTitles } = file.preferences;
  const preferences = readPreferences({
    ...file.preferences,
    paused: current.paused,
    pausedUntil: current.pausedUntil,
    desktopEnabled: current.desktopEnabled,
    privacyConfirmation: current.privacyConfirmation,
    idleMaxMinutes: file.preferences.idleMaxMinutes ?? current.idleMaxMinutes,
    showTabTitles: typeof showTabTitles === "boolean" ? showTabTitles : current.showTabTitles,
    websiteLogging: file.preferences.websiteLogging ?? current.websiteLogging,
    offlineAutoStop: file.preferences.offlineAutoStop ?? current.offlineAutoStop,
    overrideUntil: 0,
    backupReminder: reminder && { ...reminder, since: localDay(at) },
  });
  const appearance = file.version === 1 ? upgradeAppearance(file.appearance, preferences.theme)
    : validateAppearanceLibrary(file.appearance);
  const layouts = file.version === 3
    ? await mapLayouts(validateLayoutLibrary(file.layouts), async layout => readLayout(await mapLayoutImages(layout, decodeImage)))
    : migrateLayouts(await mapPresets(appearance, settings => mapLayoutImages(settings, decodeImage)), scheme, new Date(at));
  return {
    preferences,
    appearance: await mapPresets(appearance, async settings => readAppearanceSettings(await mapImages(settings, decodeImage))),
    layouts,
    ...(blocking === undefined ? {} : { blocking }),
  };
}

const presetFormat = "work-and-away-preset";

export async function makePresetFile(preset) {
  return {
    format: presetFormat, version: 1, name: preset.name,
    appearance: await mapImages(readAppearanceSettings(preset.appearance), encodeImage),
  };
}

export async function readPresetFile(file) {
  if (file?.format !== presetFormat || file.version !== 1 || !objectRecord(file.appearance) ||
      typeof file.name !== "string" || !file.name.trim() || file.name.length > 80) {
    throw new Error("Choose an appearance preset exported from Work & Away.");
  }
  const appearance = await mapImages(file.appearance, decodeImage);
  return { name: file.name.trim(), appearance: readAppearanceSettings(appearance) };
}
