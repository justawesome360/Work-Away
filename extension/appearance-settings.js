import { applyBackground, glassStyles, mergeAppearance, paintAppearance, readAppearanceSettings, setImageProperty } from "./appearance.js";
import { findAppearancePreset } from "./appearance-presets.js";
import { bindAppearancePresetControls } from "./appearance-preset-controls.js";
import { watchAppearance } from "./appearance-runtime.js";
import { colorKeys, colorPresets, defaultColors, presetColors } from "./palette.js";
import { changeAppearance } from "./history.js";
import { bindAppearanceOptions } from "./appearance-options.js";
import { updateDraft } from "./customization.js";
import { prepareImage } from "./image-assets.js";
import { makePresetFile, readPresetFile } from "./settings-file.js";
import { loadBundledAppearance } from "./bundled-themes.js";
import { byId, deviceTheme, download, element, setTheme } from "./view.js";

const popupScope = "popupAppearance";
const inScope = (patch, scope) => scope ? { [scope]: patch } : patch;
const settingsFor = scope => scope ? appearance[scope] : appearance;
const surfaceScopes = [["", undefined], ["popup-", popupScope]];
const backgroundGlassTemplate = byId("background-glass-template");
for (const [prefix] of surfaceScopes) {
  const controls = backgroundGlassTemplate.content.cloneNode(true);
  for (const attribute of ["id", "for", "aria-controls", "aria-labelledby"]) {
    for (const node of controls.querySelectorAll(`[${attribute}]`)) {
      node.setAttribute(attribute, node.getAttribute(attribute).replaceAll("background-glass", `${prefix}background-glass`));
    }
  }
  byId(`${prefix}background-glass-controls`).append(controls);
}

const optionalColors = [
  ["accent2", "accent-2-color", "reset-accent-2"],
  ["canvasColor", "canvas-color", "reset-canvas", "--canvas-base"],
  ["panelColor", "panel-color", "reset-panel-color", "--surface-base"],
  ["sidebarColor", "sidebar-color", "reset-sidebar-color", "--rail-base"],
  ["glassColor", "glass-color", "reset-glass-color"],
  ["glassColor2", "glass-color-2", "reset-glass-color-2"],
  ["sidebarGlassColor", "sidebar-glass-color", "reset-sidebar-glass-color"],
  ["sidebarGlassColor2", "sidebar-glass-color-2", "reset-sidebar-glass-color-2"],
  ["accent2", "popup-accent-2-color", "reset-popup-accent-2", null, popupScope],
  ["canvasColor", "popup-canvas-color", "reset-popup-canvas", "--canvas-base", popupScope],
  ["panelColor", "popup-panel-color", "reset-popup-panel-color", "--surface-base", popupScope],
  ["glassColor", "popup-glass-color", "reset-popup-glass-color", null, popupScope],
  ["glassColor2", "popup-glass-color-2", "reset-popup-glass-color-2", null, popupScope],
  ...surfaceScopes.flatMap(([prefix, scope]) => [
    ["panelOutlineColor", `${prefix}panel-outline-color`, `reset-${prefix}panel-outline-color`, null, scope],
    ["backgroundGlassColor", `${prefix}background-glass-color`, `reset-${prefix}background-glass-color`, null, scope],
    ["backgroundGlassColor2", `${prefix}background-glass-color-2`, `reset-${prefix}background-glass-color-2`, null, scope],
  ]),
].map(([key, input, reset, color, scope]) => ({ key, input: byId(input), reset: byId(reset), color, scope }));
const colorInputs = [
  ...colorKeys.map(key => [key, `${key}-color`]),
  ...colorKeys.map(key => [key, `popup-${key}-color`, popupScope]),
  ...optionalColors.map(({ key, input, scope }) => [key, input.id, scope]),
].map(([key, id, scope]) => {
    const output = byId(`${id}-value`);
    return [key, byId(id), output, output.textContent, scope];
});
const sliders = [
  ["cornerRadius", "corner-radius", " px"],
  ["blur", "wallpaper-blur", " px", true],
  ["overlay", "wallpaper-overlay", "%", true],
  ["panelTransparency", "panel-transparency", "%"],
  ["panelBlur", "panel-blur", " px"],
  ["glassIntensity", "glass-intensity", "%"],
  ["glassTransparency", "glass-transparency", "%"],
  ["glassSaturation", "glass-saturation", "%"],
  ["glassBlur", "glass-blur", " px"],
  ["sidebarTransparency", "sidebar-transparency", "%"],
  ["sidebarBlur", "sidebar-blur", " px"],
  ["sidebarGlassIntensity", "sidebar-glass-intensity", "%"],
  ["sidebarGlassTransparency", "sidebar-glass-transparency", "%"],
  ["sidebarGlassSaturation", "sidebar-glass-saturation", "%"],
  ["sidebarGlassBlur", "sidebar-glass-blur", " px"],
  ["blur", "popup-wallpaper-blur", " px", true, popupScope],
  ["overlay", "popup-wallpaper-overlay", "%", true, popupScope],
  ["panelTransparency", "popup-panel-transparency", "%", false, popupScope],
  ["panelBlur", "popup-panel-blur", " px", false, popupScope],
  ["glassIntensity", "popup-glass-intensity", "%", false, popupScope],
  ["glassTransparency", "popup-glass-transparency", "%", false, popupScope],
  ["glassSaturation", "popup-glass-saturation", "%", false, popupScope],
  ["glassBlur", "popup-glass-blur", " px", false, popupScope],
  ...surfaceScopes.flatMap(([prefix, scope]) => [
    ["backgroundGlassIntensity", `${prefix}background-glass-intensity`, "%", false, scope],
    ["backgroundGlassTransparency", `${prefix}background-glass-transparency`, "%", false, scope],
    ["backgroundGlassSaturation", `${prefix}background-glass-saturation`, "%", false, scope],
    ["backgroundGlassBlur", `${prefix}background-glass-blur`, " px", false, scope],
  ]),
].map(([key, id, unit, requiresImage = false, scope]) => [key, byId(id), byId(`${id}-value`), unit, requiresImage, scope]);
const backgrounds = surfaceScopes.map(([prefix, scope]) => ({
  scope,
  mode: byId(`${prefix}background-mode`),
  solid: byId(`${prefix}solid-background-settings`),
  wallpaper: byId(`${prefix}wallpaper-controls`),
  preview: byId(`${prefix}wallpaper-preview`),
  placeholder: byId(`${prefix}wallpaper-placeholder`),
  glass: byId(`${prefix}background-glass-settings`),
  texture: byId(`${prefix}background-glass-image-controls`),
}));
const outlines = surfaceScopes.map(([prefix, scope]) => ({
  scope,
  style: byId(`${prefix}panel-outline-style`),
  colors: byId(`${prefix}panel-outline-colors`),
}));
const toggles = [
  ["glassPanels", byId("glass-panels")],
  ["sidebarSync", byId("sidebar-sync")],
  ["sidebarGlass", byId("sidebar-glass")],
  ["popupSync", byId("popup-sync")],
  ["glassPanels", byId("popup-glass-panels"), popupScope],
  ...surfaceScopes.map(([prefix, scope]) => ["backgroundGlass", byId(`${prefix}background-glass-enabled`), scope]),
];
const notice = byId("appearance-notice");
const presetSaveBar = byId("preset-save-bar");
const theme = byId("theme");
const cornerRadius = byId("corner-radius");
const saveButton = byId("preset-save");
const discardButton = byId("preset-discard");
const saveStatus = byId("preset-save-status");
const saveNotice = byId("preset-save-notice");
const drafts = new Map();
const imageLoads = new Map();
const previewPresets = new Map();
let appearance;
let state;
let editorOpen = false;
let activityPresetId = "";
let editingId = "";
let bundledPreview;
let loadingTheme;
let savingPreset = false;
let saving = Promise.resolve();

const presetColorLabels = {
  accent: "Accent 1",
  accent2: "Accent 2",
  active: "Active",
  pause: "Short idle",
  idle: "Long idle",
  canvasColor: "Background color",
};

function renderPresets(id, key, scope) {
  const container = byId(id);
  const choices = [];
  for (const [style, presets] of Object.entries(colorPresets)) {
    const row = element("div");
    const grid = element("div", "palette-grid");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", `${style} ${scope ? "popup " : ""}${key === "accent" ? "accents" : "backgrounds"}`);
    row.append(element("p", "palette-label", style), grid);
    for (const [index, preset] of presets.entries()) {
      const colors = key === "accent" ? presetColors(presets, index) : { [key]: preset[key] };
      const button = element("button", "palette-choice");
      button.type = "button";
      button.title = Object.entries(colors)
        .map(([role, value]) => `${presetColorLabels[role]} ${value.toUpperCase()}`).join(", ");
      const swatch = element("span", "palette-sample");
      swatch.ariaHidden = "true";
      for (const value of Object.values(colors)) {
        const sample = element("span");
        sample.style.backgroundColor = value;
        swatch.append(sample);
      }
      button.append(swatch, element("span", "", preset.name));
      const patch = key === "accent" ? { ...colors, panelOutlineColor: null } : colors;
      button.addEventListener("click", () => preview(inScope(patch, scope)));
      grid.append(button);
      choices.push({ button, colors, scope });
    }
    container.append(row);
  }
  return choices;
}

const presetButtons = [
  ...renderPresets("palettes", "accent"),
  ...renderPresets("background-presets", "canvasColor"),
  ...renderPresets("popup-palettes", "accent", popupScope),
  ...renderPresets("popup-background-presets", "canvasColor", popupScope),
];

function renderGlassStyles(id, key, imageKey, scope) {
  const container = byId(id);
  return Object.entries(glassStyles).map(([style, label]) => {
    const button = element("button", "glass-choice");
    button.type = "button";
    const sample = element("span", "glass-sample");
    sample.dataset.glassStyle = style;
    sample.ariaHidden = "true";
    if (style === "custom") sample.append(element("span", "icon", "upload"));
    button.append(sample, element("span", "", label));
    button.addEventListener("click", () => preview(inScope({ [key]: style }, scope)));
    container.append(button);
    return { button, key, style, sample, imageKey, scope };
  });
}

const glassButtons = [
  ...renderGlassStyles("glass-styles", "glassStyle", "glassImage"),
  ...renderGlassStyles("sidebar-glass-styles", "sidebarGlassStyle", "sidebarGlassImage"),
  ...renderGlassStyles("popup-glass-styles", "glassStyle", "glassImage", popupScope),
  ...surfaceScopes.flatMap(([prefix, scope]) =>
    renderGlassStyles(`${prefix}background-glass-styles`, "backgroundGlassStyle", "backgroundGlassImage", scope)),
];
const imageControls = [
  bindImageInput("wallpaper", "background", { removePatch: { backgroundMode: "solid" }, focusAfterRemove: backgrounds[0].mode }),
  bindImageInput("glass", "glassImage"),
  bindImageInput("sidebar-glass", "sidebarGlassImage"),
  bindImageInput("popup-wallpaper", "background", {
    removePatch: { backgroundMode: "solid" }, focusAfterRemove: backgrounds[1].mode, scope: popupScope,
  }),
  bindImageInput("popup-glass", "glassImage", { scope: popupScope }),
  ...surfaceScopes.map(([prefix, scope]) => bindImageInput(`${prefix}background-glass`, "backgroundGlassImage", { scope })),
];

function paint(next) {
  appearance = paintAppearance(next);
  setTheme(appearance.theme);
  theme.value = appearance.theme;
  for (const [key, input, output, fallback, scope] of colorInputs) {
    const settings = settingsFor(scope);
    const value = settings[key];
    input.value = value ?? (key === "panelOutlineColor" ? settings.accent : input.defaultValue);
    output.value = value?.toUpperCase() ?? fallback;
  }
  for (const { button, colors, scope } of presetButtons) {
    const settings = settingsFor(scope);
    const selected = Object.entries(colors).every(([key, value]) => settings[key] === value);
    button.setAttribute("aria-pressed", String(selected));
  }
  for (const { button, key, style, sample, imageKey, scope } of glassButtons) {
    const settings = settingsFor(scope);
    button.setAttribute("aria-pressed", String(settings[key] === style));
    if (style === "custom") {
      setImageProperty(sample, "--glass-image", settings[imageKey]);
      sample.toggleAttribute("data-has-glass-image", Boolean(settings[imageKey]));
    }
  }
  for (const [key, input, output, unit, requiresImage, scope] of sliders) {
    const settings = settingsFor(scope);
    input.value = settings[key];
    output.value = `${settings[key]}${unit}`;
    input.disabled = requiresImage && !settings.background;
  }
  for (const { scope, mode, solid, wallpaper, preview, placeholder, glass, texture } of backgrounds) {
    const settings = settingsFor(scope);
    mode.value = settings.backgroundMode;
    solid.hidden = mode.value !== "solid";
    wallpaper.hidden = mode.value !== "image";
    placeholder.hidden = Boolean(settings.background);
    applyBackground(preview, settings);
    glass.hidden = !settings.backgroundGlass;
    texture.hidden = settings.backgroundGlassStyle !== "custom";
  }
  for (const { scope, style, colors } of outlines) {
    style.value = settingsFor(scope).panelOutlineStyle;
    colors.hidden = style.value === "off";
  }
  for (const { key, input, reset, color, scope } of optionalColors) {
    const value = settingsFor(scope)[key];
    input.toggleAttribute("data-theme-color", Boolean(color && !value));
    reset.disabled = !value;
  }
  for (const [key, input, scope] of toggles) input.checked = settingsFor(scope)[key];
  byId("glass-settings").hidden = !appearance.glassPanels;
  byId("glass-image-controls").hidden = appearance.glassStyle !== "custom";
  byId("sidebar-controls").hidden = appearance.sidebarSync;
  byId("sidebar-glass-settings").hidden = !appearance.sidebarGlass;
  byId("sidebar-glass-image-controls").hidden = appearance.sidebarGlassStyle !== "custom";
  byId("popup-controls").hidden = appearance.popupSync;
  byId("popup-glass-settings").hidden = !appearance.popupAppearance.glassPanels;
  byId("popup-glass-image-controls").hidden = appearance.popupAppearance.glassStyle !== "custom";
  for (const render of imageControls) render();
  renderAppearanceOptions(appearance);
}

function editedPreset() {
  return bundledPreview ?? findAppearancePreset(state.library, editingId) ?? state.active;
}

function closeBundledPreview() {
  bundledPreview = loadingTheme = undefined;
}

function confirmUnsaved(event) {
  event.preventDefault();
}

function preparingImage(id) {
  return Array.from(imageLoads.values()).some(load => load.presetId === id);
}

function render() {
  if (!state) return;
  if (drafts.size || imageLoads.size) window.addEventListener("beforeunload", confirmUnsaved);
  else window.removeEventListener("beforeunload", confirmUnsaved);
  if (!editorOpen) {
    const temporary = activityPresetId && findAppearancePreset(state.library, activityPresetId);
    appearance = paintAppearance((temporary || state.active).appearance);
    setTheme(appearance.theme);
    document.dispatchEvent(new Event("appearance-painted"));
    return;
  }
  const preset = editedPreset();
  const draft = drafts.get(preset.id);
  const preparing = preparingImage(preset.id);
  paint(draft ? mergeAppearance(preset.appearance, draft) : preset.appearance);
  renderPresetControls(state, preset, drafts, { saving: savingPreset, loading: Boolean(loadingTheme) });
  const status = savingPreset ? "Saving…" : loadingTheme ? "Loading theme…" : preparing ? "Preparing image…"
    : draft ? "Unsaved changes" : bundledPreview ? "Preview only" : "Saved";
  if (saveStatus.textContent !== status) saveStatus.textContent = status;
  saveButton.textContent = bundledPreview ? "Save to presets" : "Save preset";
  discardButton.textContent = bundledPreview || loadingTheme ? "Exit preview" : "Discard changes";
  saveButton.disabled = savingPreset || Boolean(loadingTheme) || preparing || (!bundledPreview && !draft);
  discardButton.disabled = savingPreset || (!bundledPreview && !loadingTheme && !preparing && !draft);
  theme.disabled = cornerRadius.disabled = savingPreset;
  for (const fieldset of document.querySelectorAll("[data-appearance-controls]")) fieldset.disabled = savingPreset;
}

export function showPresetEditor(page) {
  const open = page === "appearance";
  if (open === editorOpen) return;
  editorOpen = open;
  presetSaveBar.hidden = !open;
  if (!open) {
    closeBundledPreview();
    if (!drafts.has(editingId) && !preparingImage(editingId)) editingId = "";
  }
  render();
}

export function currentAppearance() {
  return appearance ?? readAppearanceSettings();
}

// Activity changes should never change the saved preset, the user's normal
// switching schedule or the draft shown in the appearance editor.
export function activityPresets() {
  return state?.library.presets ?? [];
}

export function showActivityPreset(id) {
  if (id === activityPresetId) return;
  activityPresetId = id;
  if (!editorOpen) render();
}

function preview(patch, id = editedPreset().id) {
  const preset = previewPresets.get(id) ?? findAppearancePreset(state.library, id);
  if (!preset) return;
  const saved = readAppearanceSettings(preset.appearance);
  const { popupAppearance: popup, ...edits } = patch;
  const draft = updateDraft(drafts.get(id), saved, edits);
  if (popup) {
    const popupDraft = updateDraft(draft.popupAppearance, saved.popupAppearance, popup);
    if (Object.keys(popupDraft).length) draft.popupAppearance = popupDraft;
    else delete draft.popupAppearance;
  }
  if (Object.keys(draft).length) drafts.set(id, draft);
  else drafts.delete(id);
  if (id === editedPreset().id) {
    if (!preset.bundledId) editingId = id;
    notice.hidden = saveNotice.hidden = true;
  }
  render();
}

function discardDraft(id) {
  drafts.delete(id);
  for (const [control, load] of imageLoads) {
    if (load.presetId === id) imageLoads.delete(control);
  }
}

function showError(message, target = notice) {
  target.textContent = message;
  target.hidden = false;
}

function enqueue(operation) {
  const result = saving.then(operation);
  saving = result.catch(() => {});
  return result;
}

function commit(action, target = notice, nextId) {
  notice.hidden = target.hidden = true;
  return enqueue(async () => {
    try {
      await changeAppearance(action, deviceTheme());
      if (nextId !== undefined) editingId = nextId;
      await refreshAppearance();
      return true;
    } catch (error) {
      render();
      showError(error?.message || "Couldn’t save the appearance settings.", target);
      return false;
    }
  });
}

saveButton.addEventListener("click", async () => {
  if (saveButton.disabled) return;
  const { id, name, appearance, bundledId } = editedPreset();
  const draft = drafts.get(id);
  const action = bundledId
    ? { type: "import", id: crypto.randomUUID(), name, appearance: draft ? mergeAppearance(appearance, draft) : appearance }
    : { type: "update", id, patch: draft };
  savingPreset = true;
  render();
  try {
    if (await commit(action, saveNotice, bundledId ? action.id : undefined)) {
      drafts.delete(id);
      if (bundledId) {
        previewPresets.delete(id);
        closeBundledPreview();
      }
    }
  } finally {
    savingPreset = false;
    render();
  }
});

discardButton.addEventListener("click", () => {
  if (discardButton.disabled) return;
  if (bundledPreview || loadingTheme) {
    if (bundledPreview) discardDraft(bundledPreview.id);
    closeBundledPreview();
  } else discardDraft(editedPreset().id);
  notice.hidden = saveNotice.hidden = true;
  render();
});

function editPreset(id) {
  if (!findAppearancePreset(state.library, id)) return;
  closeBundledPreview();
  editingId = id;
  notice.hidden = saveNotice.hidden = true;
  render();
}

function selectPreset(id, target = notice) {
  if (state.library.mode !== "manual") return editPreset(id);
  saveNotice.hidden = true;
  if (bundledPreview || loadingTheme) {
    closeBundledPreview();
    render();
  }
  return commit({ type: "assign", role: "manualId", id }, target, id);
}

async function selectBundledTheme(theme, target) {
  notice.hidden = target.hidden = saveNotice.hidden = true;
  const id = `preview:${theme.id}`;
  const job = {};
  loadingTheme = job;
  render();
  try {
    const preset = previewPresets.get(id) ?? {
      id, name: theme.name, bundledId: theme.id, appearance: await loadBundledAppearance(theme),
    };
    if (loadingTheme !== job) return;
    previewPresets.set(id, preset);
    bundledPreview = preset;
  } catch (error) {
    if (loadingTheme === job) showError(error.message, target);
  } finally {
    if (loadingTheme === job) {
      loadingTheme = undefined;
      render();
    }
  }
}

export function afterAppearanceSaves(operation, refresh = false) {
  return enqueue(async () => {
    const response = await operation();
    if (refresh) {
      drafts.clear();
      imageLoads.clear();
      previewPresets.clear();
      closeBundledPreview();
      editingId = "";
      await refreshAppearance();
    }
    return response;
  });
}

async function prepareForPreset(key, operation) {
  if (imageLoads.has(key)) return;
  const presetId = editedPreset().id;
  const job = { presetId };
  if (!previewPresets.has(presetId)) editingId = presetId;
  imageLoads.set(key, job);
  render();
  try {
    const patch = await operation();
    if (imageLoads.get(key) === job) preview(patch, presetId);
  } finally {
    if (imageLoads.get(key) === job) {
      imageLoads.delete(key);
      render();
    }
  }
}

function bindImageInput(id, key, { removePatch = {}, focusAfterRemove, scope } = {}) {
  const input = byId(`${id}-file`);
  const choose = byId(`choose-${id}`);
  const remove = byId(`remove-${id}`);
  const name = byId(`${id}-name`);
  const error = byId(`${id}-error`) ?? notice;

  choose.addEventListener("click", () => input.click());
  remove.addEventListener("click", () => {
    error.hidden = true;
    preview(inScope({ ...removePatch, [key]: null }, scope));
    (focusAfterRemove ?? choose).focus();
  });
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file || imageLoads.has(id)) return;
    const presetId = editedPreset().id;
    const load = { presetId };
    if (!previewPresets.has(presetId)) editingId = presetId;
    imageLoads.set(id, load);
    render();
    error.hidden = true;
    try {
      const image = await prepareImage(file);
      if (imageLoads.get(id) === load) preview(inScope({ [key]: image }, scope), presetId);
    } catch (failure) {
      if (imageLoads.get(id) === load && editedPreset().id === presetId) showError(failure.message, error);
    } finally {
      if (imageLoads.get(id) === load) {
        imageLoads.delete(id);
        render();
      }
    }
  });

  return () => {
    const image = settingsFor(scope)[key];
    name.textContent = image?.name ?? "No image selected";
    name.title = image?.name ?? "";
    remove.hidden = !image;
    remove.disabled = choose.disabled = imageLoads.has(id);
  };
}

for (const [key, input, , , scope] of colorInputs) {
  const edit = () => preview(inScope({ [key]: input.value }, scope));
  input.addEventListener("input", edit);
  input.addEventListener("change", edit);
}
for (const [key, input, , , , scope] of sliders) {
  const edit = () => preview(inScope({ [key]: input.valueAsNumber }, scope));
  input.addEventListener("input", edit);
  input.addEventListener("change", edit);
}
for (const [key, input, scope] of toggles) {
  input.addEventListener("change", () => preview(inScope({ [key]: input.checked }, scope)));
}
for (const { mode, scope } of backgrounds) {
  mode.addEventListener("change", () => preview(inScope({ backgroundMode: mode.value }, scope)));
}
for (const { style, scope } of outlines) {
  style.addEventListener("change", () => preview(inScope({ panelOutlineStyle: style.value }, scope)));
}
const defaultPalette = { ...defaultColors, panelOutlineColor: null };
byId("reset-colors").addEventListener("click", () => preview(defaultPalette));
byId("reset-popup-colors").addEventListener("click", () => preview(inScope(defaultPalette, popupScope)));
theme.addEventListener("change", () => preview({ theme: theme.value }));
for (const { key, input, reset, color, scope } of optionalColors) {
  reset.addEventListener("click", () => preview(inScope({ [key]: null }, scope)));
  input.addEventListener("focus", () => {
    if (color && !settingsFor(scope)[key]) {
      input.value = getComputedStyle(document.documentElement).getPropertyValue(color).trim();
    }
  });
}

const presetFile = byId("preset-file");
const transferFeedback = byId("preset-transfer-feedback");
byId("export-preset").addEventListener("click", async () => {
  const preset = editedPreset();
  if (preset.bundledId) return;
  const button = byId("export-preset");
  button.disabled = true;
  try {
    const file = await makePresetFile(preset);
    const name = preset.name.trim().replace(/[^a-z0-9_-]+/gi, "-").slice(0, 64) || "appearance";
    download(JSON.stringify(file), `work-and-away-${name}.json`, "application/json");
    transferFeedback.textContent = drafts.has(preset.id) ? "Exported the saved preset. Unsaved changes stay in this tab." : "Preset exported.";
  } catch (error) {
    transferFeedback.textContent = error.message;
  } finally {
    button.disabled = Boolean(editedPreset().bundledId);
  }
});
byId("import-preset").addEventListener("click", () => presetFile.click());
presetFile.addEventListener("change", async () => {
  const [file] = presetFile.files;
  presetFile.value = "";
  if (!file) return;
  const button = byId("import-preset");
  button.disabled = true;
  try {
    if (file.size > 96 * 1024 * 1024) throw new Error("The preset file exceeds 96 MB.");
    const imported = await readPresetFile(JSON.parse(await file.text()));
    const id = crypto.randomUUID();
    if (await commit({ type: "import", id, ...imported }, notice, id)) {
      closeBundledPreview();
      render();
      transferFeedback.textContent = "Preset imported.";
    }
  } catch (error) {
    transferFeedback.textContent = error instanceof SyntaxError ? "Choose a valid JSON preset." : error.message;
  } finally {
    button.disabled = false;
  }
});

const renderAppearanceOptions = bindAppearanceOptions(preview, prepareForPreset);
const renderPresetControls = bindAppearancePresetControls({ selectPreset, selectBundledTheme, commit });
const refreshAppearance = watchAppearance(next => {
  state = next;
  const ids = new Set([...state.library.presets.map(preset => preset.id), ...previewPresets.keys()]);
  for (const id of drafts.keys()) {
    if (!ids.has(id)) drafts.delete(id);
  }
  for (const [control, load] of imageLoads) {
    if (!ids.has(load.presetId)) imageLoads.delete(control);
  }
  render();
}, () => showError("Couldn’t load the appearance settings. Try reopening the dashboard."));
