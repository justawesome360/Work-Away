import { colorKeys, loadAppearance, paintAppearance, palettes } from "./appearance.js";
import { readAppearance, saveAppearance } from "./history.js";
import { byId, element } from "./view.js";

const colorInputs = colorKeys.map(key => [key, byId(`${key}-color`), byId(`${key}-color-value`)]);
const sliders = ["blur", "overlay"].map(key => [key, byId(`wallpaper-${key}`), byId(`wallpaper-${key}-value`)]);
const fileInput = byId("wallpaper-file");
const choose = byId("choose-wallpaper");
const remove = byId("remove-wallpaper");
const popup = byId("wallpaper-popup");
const notice = byId("appearance-notice");
let appearance;
let version = 0;
let saving = Promise.resolve();
let openingImage = false;

function palettePatch(palette) {
  return { accent: palette.accent, pause: palette.pause, idle: palette.idle };
}

const presetButtons = palettes.map(palette => {
  const button = element("button", "palette-choice");
  button.type = "button";
  const preview = element("span", "palette-samples");
  preview.ariaHidden = "true";
  for (const key of colorKeys) {
    const swatch = element("span");
    swatch.style.backgroundColor = palette[key];
    preview.append(swatch);
  }
  button.append(preview, element("span", "", palette.name));
  button.addEventListener("click", () => save(palettePatch(palette)));
  return button;
});
byId("palettes").append(...presetButtons);

function paint(next) {
  appearance = paintAppearance(next);
  for (const [key, input, output] of colorInputs) {
    input.value = appearance[key];
    output.value = appearance[key].toUpperCase();
  }
  presetButtons.forEach((button, index) => {
    button.setAttribute("aria-pressed", String(colorKeys.every(key => palettes[index][key] === appearance[key])));
  });
  for (const [key, input, output] of sliders) {
    input.value = appearance[key];
    input.disabled = !appearance.background;
    output.value = key === "blur" ? `${appearance[key]} px` : `${appearance[key]}%`;
  }
  popup.checked = appearance.popupBackground;
  popup.disabled = !appearance.background;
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
popup.addEventListener("change", () => save({ popupBackground: popup.checked }));
byId("reset-colors").addEventListener("click", () => save(palettePatch(palettes[0])));
choose.addEventListener("click", () => fileInput.click());
remove.addEventListener("click", () => save({ background: null }));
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
  byId("color-controls").disabled = false;
  byId("wallpaper-controls").disabled = false;
}).catch(() => showError("Couldn’t load the appearance settings. Try reopening the dashboard."));
