import { colorKeys, colorPresets, defaultColors, glassStyles, loadAppearance, paintAppearance, setImageProperty } from "./appearance.js";
import { readAppearance, saveAppearance } from "./history.js";
import { byId, element } from "./view.js";

const optionalColors = [
  ["accent2", "accent-2-color", "reset-accent-2"],
  ["canvasColor", "canvas-color", "reset-canvas", "--canvas-base"],
  ["panelColor", "panel-color", "reset-panel-color", "--surface-base"],
  ["sidebarColor", "sidebar-color", "reset-sidebar-color", "--rail-base"],
  ["glassColor", "glass-color", "reset-glass-color"],
  ["sidebarGlassColor", "sidebar-glass-color", "reset-sidebar-glass-color"],
].map(([key, input, reset, color]) => ({ key, input: byId(input), reset: byId(reset), color }));
const colorInputs = [...colorKeys.map(key => [key, `${key}-color`]), ...optionalColors.map(({ key, input }) => [key, input.id])]
  .map(([key, id]) => {
    const output = byId(`${id}-value`);
    return [key, byId(id), output, output.textContent];
  });
const sliders = [
  ["blur", "wallpaper-blur", " px", true],
  ["overlay", "wallpaper-overlay", "%", true],
  ["panelTransparency", "panel-transparency", "%"],
  ["panelBlur", "panel-blur", " px"],
  ["glassIntensity", "glass-intensity", "%"],
  ["glassTransparency", "glass-transparency", "%"],
  ["glassSaturation", "glass-saturation", "%"],
  ["sidebarTransparency", "sidebar-transparency", "%"],
  ["sidebarBlur", "sidebar-blur", " px"],
  ["sidebarGlassIntensity", "sidebar-glass-intensity", "%"],
  ["sidebarGlassTransparency", "sidebar-glass-transparency", "%"],
  ["sidebarGlassSaturation", "sidebar-glass-saturation", "%"],
].map(([key, id, unit, requiresImage = false]) => [key, byId(id), byId(`${id}-value`), unit, requiresImage]);
const mode = byId("background-mode");
const popup = byId("wallpaper-popup");
const toggles = [
  ["popupBackground", popup],
  ["glassPanels", byId("glass-panels")],
  ["sidebarSync", byId("sidebar-sync")],
  ["sidebarGlass", byId("sidebar-glass")],
];
const notice = byId("appearance-notice");
let appearance;
let version = 0;
let saving = Promise.resolve();

const presetColorLabels = {
  accent: "Accent 1",
  accent2: "Accent 2",
  pause: "Short idle",
  idle: "Long idle",
  canvasColor: "Background color",
};

function renderPresets(id, key) {
  const container = byId(id);
  const choices = [];
  for (const [style, presets] of Object.entries(colorPresets[key])) {
    const row = element("div");
    const grid = element("div", "palette-grid");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", `${style} ${key === "accent" ? "accents" : "backgrounds"}`);
    row.append(element("p", "palette-label", style), grid);
    for (const [index, [label, color]] of presets.entries()) {
      const colors = key === "accent" ? {
        accent: color,
        accent2: presets[(index + 1) % presets.length][1],
        pause: presets[(index + 2) % presets.length][1],
        idle: presets[(index + 3) % presets.length][1],
      } : { [key]: color };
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
      button.append(swatch, element("span", "", label));
      button.addEventListener("click", () => save(colors));
      grid.append(button);
      choices.push({ button, colors });
    }
    container.append(row);
  }
  return choices;
}

const presetButtons = [...renderPresets("palettes", "accent"), ...renderPresets("background-presets", "canvasColor")];

function renderGlassStyles(id, key, imageKey) {
  const container = byId(id);
  return Object.entries(glassStyles).map(([style, label]) => {
    const button = element("button", "glass-choice");
    button.type = "button";
    const sample = element("span", "glass-sample");
    sample.dataset.glassStyle = style;
    sample.ariaHidden = "true";
    if (style === "custom") sample.append(element("span", "icon", "upload"));
    button.append(sample, element("span", "", label));
    button.addEventListener("click", () => save({ [key]: style }));
    container.append(button);
    return { button, key, style, sample, imageKey };
  });
}

const glassButtons = [
  ...renderGlassStyles("glass-styles", "glassStyle", "glassImage"),
  ...renderGlassStyles("sidebar-glass-styles", "sidebarGlassStyle", "sidebarGlassImage"),
];
const imageControls = [
  bindImageInput("wallpaper", "background", { backgroundMode: "solid" }, mode),
  bindImageInput("glass", "glassImage"),
  bindImageInput("sidebar-glass", "sidebarGlassImage"),
];

function paint(next) {
  appearance = paintAppearance(next);
  for (const [key, input, output, fallback] of colorInputs) {
    input.value = appearance[key] ?? input.defaultValue;
    output.value = appearance[key]?.toUpperCase() ?? fallback;
  }
  for (const { button, colors } of presetButtons) {
    const selected = Object.entries(colors).every(([key, value]) => appearance[key] === value);
    button.setAttribute("aria-pressed", String(selected));
  }
  for (const { button, key, style, sample, imageKey } of glassButtons) {
    button.setAttribute("aria-pressed", String(appearance[key] === style));
    if (style === "custom") {
      setImageProperty(sample, "--glass-image", appearance[imageKey]);
      sample.toggleAttribute("data-has-glass-image", Boolean(appearance[imageKey]));
    }
  }
  for (const [key, input, output, unit, requiresImage] of sliders) {
    input.value = appearance[key];
    output.value = `${appearance[key]}${unit}`;
    input.disabled = requiresImage && !appearance.background;
  }
  mode.value = appearance.backgroundMode;
  byId("solid-background-settings").hidden = mode.value !== "solid";
  byId("wallpaper-controls").hidden = mode.value !== "image";
  for (const { key, input, reset, color } of optionalColors) {
    input.toggleAttribute("data-theme-color", Boolean(color && !appearance[key]));
    reset.disabled = !appearance[key];
  }
  for (const [key, input] of toggles) input.checked = appearance[key];
  popup.disabled = !appearance.background;
  byId("glass-settings").hidden = !appearance.glassPanels;
  byId("glass-image-controls").hidden = appearance.glassStyle !== "custom";
  byId("sidebar-controls").hidden = appearance.sidebarSync;
  byId("sidebar-glass-settings").hidden = !appearance.sidebarGlass;
  byId("sidebar-glass-image-controls").hidden = appearance.sidebarGlassStyle !== "custom";
  byId("wallpaper-placeholder").hidden = Boolean(appearance.background);
  for (const render of imageControls) render(appearance);
}

function preview(patch) {
  version += 1;
  paint({ ...appearance, ...patch });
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

function bindImageInput(id, key, removePatch = {}, focusAfterRemove) {
  const input = byId(`${id}-file`);
  const choose = byId(`choose-${id}`);
  const remove = byId(`remove-${id}`);
  const name = byId(`${id}-name`);
  const error = byId(`${id}-error`) ?? notice;
  let loading = false;

  choose.addEventListener("click", () => input.click());
  remove.addEventListener("click", () => {
    save({ ...removePatch, [key]: null }, error);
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
      await save({ [key]: await prepareImage(file) }, error);
    } catch (failure) {
      showError(failure.message, error);
    } finally {
      loading = false;
      paint(appearance);
    }
  });

  return current => {
    name.textContent = current[key]?.name ?? "No image selected";
    remove.hidden = !current[key];
    remove.disabled = loading;
    choose.disabled = loading;
  };
}

for (const [key, input] of colorInputs) {
  input.addEventListener("input", () => preview({ [key]: input.value }));
  input.addEventListener("change", () => save({ [key]: input.value }));
}
for (const [key, input] of sliders) {
  input.addEventListener("input", () => preview({ [key]: input.valueAsNumber }));
  input.addEventListener("change", () => save({ [key]: input.valueAsNumber }));
}
for (const [key, input] of toggles) {
  input.addEventListener("change", () => save({ [key]: input.checked }));
}
mode.addEventListener("change", () => save({ backgroundMode: mode.value }));
byId("reset-colors").addEventListener("click", () => save(defaultColors));
for (const { key, input, reset, color } of optionalColors) {
  reset.addEventListener("click", () => save({ [key]: null }));
  input.addEventListener("focus", () => {
    if (color && !appearance[key]) {
      input.value = getComputedStyle(document.documentElement).getPropertyValue(color).trim();
    }
  });
}

loadAppearance().then(saved => {
  paint(saved);
  for (const fieldset of document.querySelectorAll("[data-appearance-controls]")) fieldset.disabled = false;
}).catch(() => showError("Couldn’t load the appearance settings. Try reopening the dashboard."));
