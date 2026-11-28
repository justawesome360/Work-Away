import { readAppearance } from "./history.js";

export const defaultColors = { accent: "#6655ed", pause: "#27a38b", idle: "#7b86a3" };

export const colorPresets = {
  Vibrant: [
    { name: "Cherry Pop", accent: "#d32d49", canvasColor: "#d53549" },
    { name: "Ember Zest", accent: "#ed6721", canvasColor: "#ef7a42" },
    { name: "Solar Flare", accent: "#f5bf22", canvasColor: "#f4c949" },
    { name: "Jade Rush", accent: "#18a265", canvasColor: "#259964" },
    { name: "High Tide", accent: "#1e74e7", canvasColor: "#2469ca" },
    { name: "Grape Soda", accent: defaultColors.accent, canvasColor: "#7650c4" },
  ],
  Pastel: [
    { name: "Rose Milk", accent: "#f7b6c4", canvasColor: "#ffe0e4" },
    { name: "Peach Fuzz", accent: "#ffc59f", canvasColor: "#ffe6d1" },
    { name: "Lemon Chiffon", accent: "#ffe996", canvasColor: "#fff1b3" },
    { name: "Mint Cloud", accent: "#a7e2bb", canvasColor: "#d5f4dc" },
    { name: "Morning Mist", accent: "#b6d9ff", canvasColor: "#dbecff" },
    { name: "Lilac Haze", accent: "#bfaaf1", canvasColor: "#ddd0f8" },
  ],
};

export const colorKeys = Object.keys(defaultColors);
const panelLimits = { transparency: 50, blur: 28 };

export const glassStyles = {
  glossy: "Glossy",
  aero: "Aero",
  water: "Water",
  crystal: "Crystal",
  space: "Space",
  aurora: "Aurora",
  custom: "Custom image",
};

const imageUrls = new WeakMap();

function rgbChannels(hex) {
  return hex.slice(1).match(/../g).map(channel => parseInt(channel, 16));
}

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

function contrastInk(color) {
  return luminance(color) < .179 ? "#fff" : "#000";
}

function applyButtonContrast(root, name, color) {
  const ink = color ? contrastInk(color) : "";
  root.style.setProperty(`--on-${name}`, ink);
  root.style.setProperty(`--${name}-shade`, ink ? (ink === "#fff" ? "#000" : "#fff") : "");
}

function applyColors(root, appearance) {
  const white = [255, 255, 255];
  const black = [0, 0, 0];
  for (const key of colorKeys) {
    const color = rgbChannels(appearance[key]);
    root.style.setProperty(`--${key}-color`, appearance[key]);
    root.style.setProperty(`--${key}-light-text`, colorForSurface(color, [227, 231, 240], black));
    root.style.setProperty(`--${key}-dark-text`, colorForSurface(color, [49, 55, 67], white));
    if (key === "accent") applyButtonContrast(root, key, color);
    else root.style.setProperty(`--on-${key}`, contrastInk(color));
  }
  root.style.setProperty("--accent-2-color", appearance.accent2 ?? "");
  applyButtonContrast(root, "accent-2", appearance.accent2 ? rgbChannels(appearance.accent2) : null);
}

function imageRecord(value) {
  return typeof value?.id === "string" && typeof value.name === "string" && value.image instanceof Blob ? value : null;
}

export function setImageProperty(element, property, image) {
  const current = imageUrls.get(element);
  if (current?.id === image?.id) return;
  if (current) URL.revokeObjectURL(current.url);
  if (image) {
    const url = URL.createObjectURL(image.image);
    imageUrls.set(element, { id: image.id, url });
    element.style.setProperty(property, `url("${url}")`);
  } else {
    imageUrls.delete(element);
    element.style.removeProperty(property);
  }
}

function applyWallpaper(root, appearance) {
  const background = appearance.background;
  const show = appearance.backgroundMode === "image" && background
    && (!root.classList.contains("popup-shell") || appearance.popupBackground);
  setImageProperty(root, "--wallpaper-image", show ? background : null);
  root.toggleAttribute("data-wallpaper", Boolean(show));
  root.style.setProperty("--wallpaper-blur", `${appearance.blur}px`);
  root.style.setProperty("--wallpaper-overlay", appearance.overlay / 100);
}

function numberSetting(value, maximum, fallback) {
  return Number.isInteger(value) && value >= 0 && value <= maximum ? value : fallback;
}

function hexColor(value, fallback) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

function glassStyle(value) {
  if (value === "ripple") return "water";
  if (value === "natural" || value === "cut") return "crystal";
  return typeof value === "string" && Object.hasOwn(glassStyles, value) ? value : "glossy";
}

function applySurfaceColor(surface, color, appearance) {
  surface.toggleAttribute("data-panel-color", Boolean(color));
  surface.style.setProperty("--custom-panel-color", color ?? "");
  if (!color) {
    surface.removeAttribute("data-light-panel-ink");
    return;
  }
  const background = rgbChannels(color);
  const lightInk = luminance(background) < .179;
  const ink = lightInk ? [255, 255, 255] : [0, 0, 0];
  surface.toggleAttribute("data-light-panel-ink", lightInk);
  surface.style.setProperty("--custom-panel-muted", colorForSurface(blend(ink, background, .17), background, ink));
  for (const key of colorKeys) {
    const contrast = colorForSurface(rgbChannels(appearance[key]), background, ink);
    surface.style.setProperty(`--custom-panel-${key}`, contrast);
  }
}

function applyGlassTint(surface, filterId, color) {
  surface.toggleAttribute("data-glass-tint", Boolean(color));
  surface.style.setProperty("--glass-tint-filter", color ? `url("#${filterId}")` : "");
  if (!color) return;

  // Map brightness into the chosen color while preserving the finish's alpha.
  const luminanceWeights = [.2126, .7152, .0722];
  const rows = rgbChannels(color).map(channel =>
    luminanceWeights.map(weight => (weight * channel / 255).toFixed(6)).join(" ") + " 0 0");
  const matrix = document.getElementById(filterId).firstElementChild;
  matrix.setAttribute("values", [...rows, "0 0 0 1 0"].join(" "));
}

function applySurface(surface, filterId, { transparency, blur, glass, style, intensity, glassTransparency, saturation, image, color, glassColor }, appearance) {
  const glassActive = glass && intensity > 0;
  surface.toggleAttribute("data-translucent-panels", transparency > 0);
  surface.toggleAttribute("data-glass-panels", glassActive);
  surface.dataset.glassStyle = style === "custom" && !image ? "glossy" : style;
  surface.style.setProperty("--panel-opacity", `${100 - transparency}%`);
  surface.style.setProperty("--panel-blur", `${blur}px`);
  surface.style.setProperty("--glass-strength", intensity / 100);
  surface.style.setProperty("--glass-opacity", (100 - glassTransparency) / 100);
  surface.style.setProperty("--glass-chroma", saturation / 100);
  setImageProperty(surface, "--glass-image", glassActive && style === "custom" ? image : null);
  applySurfaceColor(surface, color, appearance);
  applyGlassTint(surface, filterId, glassActive ? glassColor : null);
}

function applyDashboard(root, appearance) {
  root.toggleAttribute("data-solid-background", Boolean(appearance.canvasColor));
  root.style.setProperty("--solid-background", appearance.canvasColor ?? "");
  const panels = {
    transparency: appearance.panelTransparency,
    blur: appearance.panelBlur,
    glass: appearance.glassPanels,
    style: appearance.glassStyle,
    intensity: appearance.glassIntensity,
    glassTransparency: appearance.glassTransparency,
    saturation: appearance.glassSaturation,
    image: appearance.glassImage,
    color: appearance.panelColor,
    glassColor: appearance.glassColor,
  };
  const sidebar = appearance.sidebarSync ? panels : {
    transparency: appearance.sidebarTransparency,
    blur: appearance.sidebarBlur,
    glass: appearance.sidebarGlass,
    style: appearance.sidebarGlassStyle,
    intensity: appearance.sidebarGlassIntensity,
    glassTransparency: appearance.sidebarGlassTransparency,
    saturation: appearance.sidebarGlassSaturation,
    image: appearance.sidebarGlassImage,
    color: appearance.sidebarColor,
    glassColor: appearance.sidebarGlassColor,
  };
  applySurface(document.querySelector(".workspace"), "panel-glass-tint", panels, appearance);
  applySurface(document.querySelector(".rail"), "sidebar-glass-tint", sidebar, appearance);
}

export function paintAppearance(saved = {}) {
  const background = imageRecord(saved.background);
  const appearance = {
    blur: numberSetting(saved.blur, 36, 0),
    overlay: numberSetting(saved.overlay, 90, 35),
    popupBackground: saved.popupBackground === true,
    background,
    backgroundMode: ["solid", "image"].includes(saved.backgroundMode)
      ? saved.backgroundMode : background ? "image" : "solid",
    canvasColor: hexColor(saved.canvasColor, null),
    accent2: hexColor(saved.accent2, null),
    panelTransparency: numberSetting(saved.panelTransparency, panelLimits.transparency, 0),
    panelBlur: numberSetting(saved.panelBlur, panelLimits.blur, 0),
    panelColor: hexColor(saved.panelColor, null),
    glassPanels: saved.glassPanels === true,
    glassStyle: glassStyle(saved.glassStyle),
    glassIntensity: numberSetting(saved.glassIntensity, 100, 50),
    glassTransparency: numberSetting(saved.glassTransparency, 100, 0),
    glassSaturation: numberSetting(saved.glassSaturation, 200, 100),
    glassImage: imageRecord(saved.glassImage),
    glassColor: hexColor(saved.glassColor, null),
    sidebarSync: saved.sidebarSync === true,
    sidebarTransparency: numberSetting(saved.sidebarTransparency, panelLimits.transparency, 0),
    sidebarBlur: numberSetting(saved.sidebarBlur, panelLimits.blur, 0),
    sidebarColor: hexColor(saved.sidebarColor, null),
    sidebarGlass: saved.sidebarGlass === true,
    sidebarGlassStyle: glassStyle(saved.sidebarGlassStyle),
    sidebarGlassIntensity: numberSetting(saved.sidebarGlassIntensity, 100, 50),
    sidebarGlassTransparency: numberSetting(saved.sidebarGlassTransparency, 100, 0),
    sidebarGlassSaturation: numberSetting(saved.sidebarGlassSaturation, 200, 100),
    sidebarGlassImage: imageRecord(saved.sidebarGlassImage),
    sidebarGlassColor: hexColor(saved.sidebarGlassColor, null),
  };
  for (const key of colorKeys) {
    appearance[key] = hexColor(saved[key], defaultColors[key]);
  }
  const root = document.documentElement;
  applyColors(root, appearance);
  applyWallpaper(root, appearance);
  if (!root.classList.contains("popup-shell")) applyDashboard(root, appearance);
  return appearance;
}

export async function loadAppearance() {
  return paintAppearance(await readAppearance());
}
