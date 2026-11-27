import { colorKeys, colorPresets, defaultColors, glassStyles, loadAppearance, paintAppearance } from "./appearance.js";
import { readAppearance, saveAppearance } from "./history.js";
import { byId, element } from "./view.js";

const colorInputs = [...colorKeys.map(key => [key, `${key}-color`]), ["canvasColor", "canvas-color"]]
  .map(([key, id]) => [key, byId(id), byId(`${id}-value`)]);
const sliders = [
  ["blur", "wallpaper-blur", " px", true],
  ["overlay", "wallpaper-overlay", "%", true],
  ["panelTransparency", "panel-transparency", "%"],
  ["panelBlur", "panel-blur", " px"],
  ["glassIntensity", "glass-intensity", "%"],
  ["sidebarTransparency", "sidebar-transparency", "%"],
  ["sidebarBlur", "sidebar-blur", " px"],
  ["sidebarGlassIntensity", "sidebar-glass-intensity", "%"],
].map(([key, id, unit, requiresImage = false]) => [key, byId(id), byId(`${id}-value`), unit, requiresImage]);
const mode = byId("background-mode");
const canvas = byId("canvas-color");
const resetCanvas = byId("reset-canvas");
const fileInput = byId("wallpaper-file");
const choose = byId("choose-wallpaper");
const remove = byId("remove-wallpaper");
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
let openingImage = false;

function renderPresets(id, key) {
  const container = byId(id);
  const choices = [];
  for (const [style, presets] of Object.entries(colorPresets[key])) {
    const row = element("div");
    const grid = element("div", "palette-grid");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", `${style} ${key === "accent" ? "accents" : "backgrounds"}`);
    row.append(element("p", "palette-label", style), grid);
    for (const [label, color] of presets) {
      const button = element("button", "palette-choice");
      button.type = "button";
      button.title = color.toUpperCase();
      const swatch = element("span", "palette-sample");
      swatch.ariaHidden = "true";
      swatch.style.backgroundColor = color;
      button.append(swatch, element("span", "", label));
      button.addEventListener("click", () => save({ [key]: color }));
      grid.append(button);
      choices.push({ button, key, color });
    }
    container.append(row);
  }
  return choices;
}

const presetButtons = [...renderPresets("palettes", "accent"), ...renderPresets("background-presets", "canvasColor")];

function renderGlassStyles(id, key) {
  const container = byId(id);
  return Object.entries(glassStyles).map(([style, label]) => {
    const button = element("button", "glass-choice");
    button.type = "button";
    const sample = element("span", "glass-sample");
    sample.dataset.glassStyle = style;
    sample.ariaHidden = "true";
    button.append(sample, element("span", "", label));
    button.addEventListener("click", () => save({ [key]: style }));
    container.append(button);
    return { button, key, style };
  });
}

const glassButtons = [...renderGlassStyles("glass-styles", "glassStyle"), ...renderGlassStyles("sidebar-glass-styles", "sidebarGlassStyle")];

function paint(next) {
  appearance = paintAppearance(next);
  for (const [key, input, output] of colorInputs) {
    input.value = appearance[key] ?? "#f7f8fb";
    output.value = appearance[key]?.toUpperCase() ?? "Theme default";
  }
  for (const { button, key, color } of presetButtons) {
    button.setAttribute("aria-pressed", String(appearance[key] === color));
  }
  for (const { button, key, style } of glassButtons) {
    button.setAttribute("aria-pressed", String(appearance[key] === style));
  }
  for (const [key, input, output, unit, requiresImage] of sliders) {
    input.value = appearance[key];
    output.value = `${appearance[key]}${unit}`;
    input.disabled = requiresImage && !appearance.background;
  }
  mode.value = appearance.backgroundMode;
  byId("solid-background-settings").hidden = mode.value !== "solid";
  byId("wallpaper-controls").hidden = mode.value !== "image";
  canvas.toggleAttribute("data-theme-color", !appearance.canvasColor);
  resetCanvas.disabled = !appearance.canvasColor;
  for (const [key, input] of toggles) input.checked = appearance[key];
  popup.disabled = !appearance.background;
  byId("glass-settings").hidden = !appearance.glassPanels;
  byId("sidebar-controls").hidden = appearance.sidebarSync;
  byId("sidebar-glass-settings").hidden = !appearance.sidebarGlass;
  byId("wallpaper-name").textContent = appearance.background?.name ?? "No image selected";
  byId("wallpaper-placeholder").hidden = Boolean(appearance.background);
  remove.hidden = !appearance.background;
  remove.disabled = openingImage;
  choose.disabled = openingImage;
}

function preview(patch) {
  version += 1;
  paint({ ...appearance, ...patch });
}

function showError(message) {
  notice.textContent = message;
  notice.hidden = false;
}

function save(patch) {
  preview(patch);
  const edit = version;
  notice.hidden = true;
  saving = saving.then(async () => {
    const saved = await saveAppearance(patch);
    if (edit === version) paint(saved);
  }).catch(async () => {
    showError("Couldn’t save the appearance settings.");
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
resetCanvas.addEventListener("click", () => save({ canvasColor: null }));
canvas.addEventListener("focus", () => {
  if (!appearance.canvasColor) {
    canvas.value = getComputedStyle(document.documentElement).getPropertyValue("--canvas-base").trim();
  }
});
choose.addEventListener("click", () => fileInput.click());
remove.addEventListener("click", () => {
  save({ background: null, backgroundMode: "solid" });
  mode.focus();
});
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  openingImage = true;
  paint(appearance);
  notice.hidden = true;
  try {
    await save({ background: await prepareImage(file) });
  } catch (error) {
    showError(error.message);
  } finally {
    openingImage = false;
    paint(appearance);
  }
});

loadAppearance().then(saved => {
  paint(saved);
  for (const fieldset of document.querySelectorAll("[data-appearance-controls]")) fieldset.disabled = false;
}).catch(() => showError("Couldn’t load the appearance settings. Try reopening the dashboard."));
