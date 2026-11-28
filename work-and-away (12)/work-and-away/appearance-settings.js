import { applyBackground, glassStyles, loadAppearance, paintAppearance, setImageProperty } from "./appearance.js";
import { colorKeys, colorPresets, defaultColors, presetColors } from "./palette.js";
import { mergeAppearance, readAppearance, saveAppearance } from "./history.js";
import { byId, element } from "./view.js";

const popupScope = "popupAppearance";
const inScope = (patch, scope) => scope ? { [scope]: patch } : patch;
const settingsFor = scope => scope ? appearance[scope] : appearance;
const backgroundScopes = [["", undefined], ["popup-", popupScope]];
const backgroundGlassTemplate = byId("background-glass-template");
for (const [prefix] of backgroundScopes) {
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
  ["sidebarGlassColor", "sidebar-glass-color", "reset-sidebar-glass-color"],
  ["accent2", "popup-accent-2-color", "reset-popup-accent-2", null, popupScope],
  ["canvasColor", "popup-canvas-color", "reset-popup-canvas", "--canvas-base", popupScope],
  ["panelColor", "popup-panel-color", "reset-popup-panel-color", "--surface-base", popupScope],
  ["glassColor", "popup-glass-color", "reset-popup-glass-color", null, popupScope],
  ...backgroundScopes.map(([prefix, scope]) =>
    ["backgroundGlassColor", `${prefix}background-glass-color`, `reset-${prefix}background-glass-color`, null, scope]),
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
  ...backgroundScopes.flatMap(([prefix, scope]) => [
    ["backgroundGlassIntensity", `${prefix}background-glass-intensity`, "%", false, scope],
    ["backgroundGlassTransparency", `${prefix}background-glass-transparency`, "%", false, scope],
    ["backgroundGlassSaturation", `${prefix}background-glass-saturation`, "%", false, scope],
    ["backgroundGlassBlur", `${prefix}background-glass-blur`, " px", false, scope],
  ]),
].map(([key, id, unit, requiresImage = false, scope]) => [key, byId(id), byId(`${id}-value`), unit, requiresImage, scope]);
const backgrounds = backgroundScopes.map(([prefix, scope]) => ({
  scope,
  mode: byId(`${prefix}background-mode`),
  solid: byId(`${prefix}solid-background-settings`),
  wallpaper: byId(`${prefix}wallpaper-controls`),
  preview: byId(`${prefix}wallpaper-preview`),
  placeholder: byId(`${prefix}wallpaper-placeholder`),
  glass: byId(`${prefix}background-glass-settings`),
  texture: byId(`${prefix}background-glass-image-controls`),
}));
const toggles = [
  ["glassPanels", byId("glass-panels")],
  ["sidebarSync", byId("sidebar-sync")],
  ["sidebarGlass", byId("sidebar-glass")],
  ["popupSync", byId("popup-sync")],
  ["glassPanels", byId("popup-glass-panels"), popupScope],
  ...backgroundScopes.map(([prefix, scope]) => ["backgroundGlass", byId(`${prefix}background-glass-enabled`), scope]),
];
const notice = byId("appearance-notice");
let appearance;
let version = 0;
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
      button.addEventListener("click", () => save(inScope(colors, scope)));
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
    button.addEventListener("click", () => save(inScope({ [key]: style }, scope)));
    container.append(button);
    return { button, key, style, sample, imageKey, scope };
  });
}

const glassButtons = [
  ...renderGlassStyles("glass-styles", "glassStyle", "glassImage"),
  ...renderGlassStyles("sidebar-glass-styles", "sidebarGlassStyle", "sidebarGlassImage"),
  ...renderGlassStyles("popup-glass-styles", "glassStyle", "glassImage", popupScope),
  ...backgroundScopes.flatMap(([prefix, scope]) =>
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
  ...backgroundScopes.map(([prefix, scope]) => bindImageInput(`${prefix}background-glass`, "backgroundGlassImage", { scope })),
];

function paint(next) {
  appearance = paintAppearance(next);
  for (const [key, input, output, fallback, scope] of colorInputs) {
    const value = settingsFor(scope)[key];
    input.value = value ?? input.defaultValue;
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
}

function preview(patch) {
  version += 1;
  paint(mergeAppearance(appearance, patch));
}

function showError(message, target = notice) {
  target.textContent = message;
  target.hidden = false;
}

function save(patch, target = notice) {
  preview(patch);
  const edit = version;
  notice.hidden = true;
  target.hidden = true;
  saving = saving.then(async () => {
    const saved = await saveAppearance(patch);
    if (edit === version) paint(saved);
  }).catch(async () => {
    showError("Couldn’t save the appearance settings.", target);
    const saved = await readAppearance().catch(() => null);
    if (saved !== null && edit === version) paint(saved);
  });
  return saving;
}

export function afterAppearanceSaves(operation, refresh = false) {
  const edit = version;
  const result = saving.then(async () => {
    const response = await operation();
    if (refresh) {
      const saved = await readAppearance();
      if (edit === version) paint(saved);
    }
    return response;
  });
  saving = result.catch(() => {});
  return result;
}

async function prepareImage(file) {
  if (file.type === "image/svg+xml" || /\.svgz?$/i.test(file.name)) {
    throw new Error("Choose a photo or a raster image such as a PNG, JPG, or WebP.");
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Couldn’t open this image. Choose a different file.");
  });
  try {
    const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.9));
    if (!image) throw new Error("Couldn’t prepare this image. Choose a different file.");
    return { id: crypto.randomUUID(), name: file.name, image };
  } finally {
    bitmap.close();
  }
}

function bindImageInput(id, key, { removePatch = {}, focusAfterRemove, scope } = {}) {
  const input = byId(`${id}-file`);
  const choose = byId(`choose-${id}`);
  const remove = byId(`remove-${id}`);
  const name = byId(`${id}-name`);
  const error = byId(`${id}-error`) ?? notice;
  let loading = false;

  choose.addEventListener("click", () => input.click());
  remove.addEventListener("click", () => {
    save(inScope({ ...removePatch, [key]: null }, scope), error);
    (focusAfterRemove ?? choose).focus();
  });
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file || loading) return;
    loading = true;
    paint(appearance);
    error.hidden = true;
    try {
      await save(inScope({ [key]: await prepareImage(file) }, scope), error);
    } catch (failure) {
      showError(failure.message, error);
    } finally {
      loading = false;
      paint(appearance);
    }
  });

  return () => {
    const image = settingsFor(scope)[key];
    name.textContent = image?.name ?? "No image selected";
    remove.hidden = !image;
    remove.disabled = loading;
    choose.disabled = loading;
  };
}

for (const [key, input, , , scope] of colorInputs) {
  input.addEventListener("input", () => preview(inScope({ [key]: input.value }, scope)));
  input.addEventListener("change", () => save(inScope({ [key]: input.value }, scope)));
}
for (const [key, input, , , , scope] of sliders) {
  input.addEventListener("input", () => preview(inScope({ [key]: input.valueAsNumber }, scope)));
  input.addEventListener("change", () => save(inScope({ [key]: input.valueAsNumber }, scope)));
}
for (const [key, input, scope] of toggles) {
  input.addEventListener("change", () => save(inScope({ [key]: input.checked }, scope)));
}
for (const { mode, scope } of backgrounds) {
  mode.addEventListener("change", () => save(inScope({ backgroundMode: mode.value }, scope)));
}
byId("reset-colors").addEventListener("click", () => save(defaultColors));
byId("reset-popup-colors").addEventListener("click", () => save(inScope(defaultColors, popupScope)));
for (const { key, input, reset, color, scope } of optionalColors) {
  reset.addEventListener("click", () => save(inScope({ [key]: null }, scope)));
  input.addEventListener("focus", () => {
    if (color && !settingsFor(scope)[key]) {
      input.value = getComputedStyle(document.documentElement).getPropertyValue(color).trim();
    }
  });
}

loadAppearance().then(saved => {
  paint(saved);
  for (const fieldset of document.querySelectorAll("[data-appearance-controls]")) fieldset.disabled = false;
}).catch(() => showError("Couldn’t load the appearance settings. Try reopening the dashboard."));
