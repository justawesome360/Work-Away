import { readAppearance } from "./history.js";

export const palettes = [
  { name: "Indigo", accent: "#6655ed", pause: "#27a38b", idle: "#7b86a3" },
  { name: "Ocean", accent: "#187fc2", pause: "#25a18e", idle: "#8290ac" },
  { name: "Forest", accent: "#27836a", pause: "#ad8524", idle: "#7e8fa9" },
  { name: "Sunset", accent: "#d45b39", pause: "#b08831", idle: "#867d9b" },
  { name: "Berry", accent: "#b94f85", pause: "#438f91", idle: "#8581a9" },
];

export const colorKeys = ["accent", "pause", "idle"];

let imageId;
let imageUrl;

function blend(color, target, amount) {
  return color.map((value, index) => Math.round(value * (1 - amount) + target[index] * amount));
}

function luminance(color) {
  const [red, green, blue] = color.map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function colorForSurface(color, surface, target) {
  const surfaceLight = luminance(surface);
  for (let step = 0; step <= 20; step += 1) {
    const candidate = blend(color, target, step / 20);
    const light = luminance(candidate);
    const ratio = (Math.max(light, surfaceLight) + 0.05) / (Math.min(light, surfaceLight) + 0.05);
    if (ratio >= 4.5) return `rgb(${candidate.join(" ")})`;
  }
}

function applyColors(root, appearance) {
  const white = [255, 255, 255];
  const black = [0, 0, 0];
  for (const key of colorKeys) {
    const color = appearance[key].slice(1).match(/../g).map(channel => parseInt(channel, 16));
    root.style.setProperty(`--${key}-color`, appearance[key]);
    root.style.setProperty(`--${key}-light-text`, colorForSurface(color, [227, 231, 240], black));
    root.style.setProperty(`--${key}-dark-text`, colorForSurface(color, [49, 55, 67], white));
    if (key === "accent") {
      const whiteText = luminance(color) < 0.179;
      root.style.setProperty("--on-accent", whiteText ? "#fff" : "#000");
      root.style.setProperty("--accent-shade", whiteText ? "#000" : "#fff");
    }
  }
}

function applyWallpaper(root, appearance) {
  const background = appearance.background;
  const show = background && (!root.classList.contains("popup-shell") || appearance.popupBackground);
  const visibleId = show ? background.id : undefined;
  if (visibleId !== imageId) {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageId = visibleId;
    imageUrl = show ? URL.createObjectURL(background.image) : undefined;
  }
  root.toggleAttribute("data-wallpaper", Boolean(imageUrl));
  if (imageUrl) root.style.setProperty("--wallpaper-image", `url("${imageUrl}")`);
  else root.style.removeProperty("--wallpaper-image");
  root.style.setProperty("--wallpaper-blur", `${appearance.blur}px`);
  root.style.setProperty("--wallpaper-overlay", appearance.overlay / 100);
}

function numberSetting(value, maximum, fallback) {
  return Number.isInteger(value) && value >= 0 && value <= maximum ? value : fallback;
}

export function paintAppearance(saved = {}) {
  const appearance = {
    blur: numberSetting(saved.blur, 36, 0),
    overlay: numberSetting(saved.overlay, 90, 35),
    popupBackground: saved.popupBackground === true,
    background: saved.background?.image instanceof Blob ? saved.background : null,
  };
  for (const key of colorKeys) {
    appearance[key] = typeof saved[key] === "string" && /^#[0-9a-f]{6}$/i.test(saved[key])
      ? saved[key].toLowerCase() : palettes[0][key];
  }
  applyColors(document.documentElement, appearance);
  applyWallpaper(document.documentElement, appearance);
  return appearance;
}

export async function loadAppearance() {
  return paintAppearance(await readAppearance());
}
