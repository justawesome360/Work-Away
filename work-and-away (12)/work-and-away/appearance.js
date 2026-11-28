import { popupOverrides, readAppearance } from "./history.js";

export const colorPresets = {
  Vibrant: [
    { name: "Cherry Pop", accent: "#d32d49", canvasColor: "#d53549" },
    { name: "Ember Zest", accent: "#ed6721", canvasColor: "#ef7a42" },
    { name: "Solar Flare", accent: "#f5bf22", canvasColor: "#f4c949" },
    { name: "Jade Rush", accent: "#18a265", canvasColor: "#259964" },
    { name: "High Tide", accent: "#1e74e7", canvasColor: "#2469ca" },
    { name: "Grape Soda", accent: "#6655ed", canvasColor: "#7650c4" },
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

export function presetColors(presets, index) {
  const { accent } = presets[index];
  return {
    accent,
    accent2: accent,
    pause: presets[(index + 2) % presets.length].accent,
    idle: presets[(index + 3) % presets.length].accent,
  };
}

export const defaultColors = presetColors(colorPresets.Pastel, 4);
export const colorKeys = ["accent", "pause", "idle"];
const panelLimits = { transparency: 100, blur: 28 };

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

export function applyBackground(root, { background, backgroundMode, canvasColor, blur, overlay }) {
  const show = backgroundMode === "image" && background;
  setImageProperty(root, "--wallpaper-image", show ? background : null);
  root.toggleAttribute("data-wallpaper", Boolean(show));
  root.toggleAttribute("data-solid-background", Boolean(canvasColor));
  root.style.setProperty("--solid-background", canvasColor ?? "");
  root.style.setProperty("--wallpaper-blur", `${blur}px`);
  root.style.setProperty("--wallpaper-overlay", overlay / 100);
}

function numberSetting(value, maximum, fallback) {
  return Number.isInteger(value) && value >= 0 && value <= maximum ? value : fallback;
}

function hexColor(value, fallback) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

function optionalColor(value, fallback) {
  return value === null ? null : hexColor(value, fallback);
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

function applyGlass(surface, filterId, { glass, style, intensity, glassTransparency, saturation, glassBlur, image, glassColor }) {
  const glassActive = glass && intensity > 0;
  surface.toggleAttribute("data-glass-panels", glassActive);
  surface.dataset.glassStyle = style === "custom" && !image ? "glossy" : style;
  surface.style.setProperty("--glass-strength", intensity / 100);
  surface.style.setProperty("--glass-opacity", (100 - glassTransparency) / 100);
  surface.style.setProperty("--glass-chroma", saturation / 100);
  surface.style.setProperty("--glass-blur-filter", glassBlur ? `blur(${glassBlur}px)` : "");
  surface.style.setProperty("--glass-blur-clip", glassBlur ? "inset(0 round var(--glass-radius, var(--radius)))" : "");
  setImageProperty(surface, "--glass-image", glassActive && style === "custom" ? image : null);
  applyGlassTint(surface, filterId, glassActive ? glassColor : null);
}

function applySurface(surface, filterId, settings, appearance) {
  const { transparency, blur, color } = settings;
  surface.toggleAttribute("data-translucent-panels", transparency > 0);
  surface.style.setProperty("--panel-opacity", `${100 - transparency}%`);
  surface.style.setProperty("--panel-blur", `${blur}px`);
  applySurfaceColor(surface, color, appearance);
  applyGlass(surface, filterId, settings);
}

function applyBackgroundGlass(appearance) {
  applyGlass(document.querySelector(".background-glass"), "background-glass-tint", {
    glass: appearance.backgroundGlass,
    style: appearance.backgroundGlassStyle,
    intensity: appearance.backgroundGlassIntensity,
    glassTransparency: appearance.backgroundGlassTransparency,
    saturation: appearance.backgroundGlassSaturation,
    glassBlur: appearance.backgroundGlassBlur,
    image: appearance.backgroundGlassImage,
    glassColor: appearance.backgroundGlassColor,
  });
}

function panelSettings(appearance) {
  return {
    transparency: appearance.panelTransparency,
    blur: appearance.panelBlur,
    glass: appearance.glassPanels,
    style: appearance.glassStyle,
    intensity: appearance.glassIntensity,
    glassTransparency: appearance.glassTransparency,
    saturation: appearance.glassSaturation,
    glassBlur: appearance.glassBlur,
    image: appearance.glassImage,
    color: appearance.panelColor,
    glassColor: appearance.glassColor,
  };
}

function applyDashboard(appearance) {
  const panels = panelSettings(appearance);
  const sidebar = appearance.sidebarSync ? panels : {
    transparency: appearance.sidebarTransparency,
    blur: appearance.sidebarBlur,
    glass: appearance.sidebarGlass,
    style: appearance.sidebarGlassStyle,
    intensity: appearance.sidebarGlassIntensity,
    glassTransparency: appearance.sidebarGlassTransparency,
    saturation: appearance.sidebarGlassSaturation,
    glassBlur: appearance.sidebarGlassBlur,
    image: appearance.sidebarGlassImage,
    color: appearance.sidebarColor,
    glassColor: appearance.sidebarGlassColor,
  };
  applySurface(document.querySelector(".workspace"), "panel-glass-tint", panels, appearance);
  applySurface(document.querySelector(".rail"), "sidebar-glass-tint", sidebar, appearance);
}

function readSurfaceAppearance(saved) {
  const background = imageRecord(saved.background);
  const appearance = {
    blur: numberSetting(saved.blur, 36, 0),
    overlay: numberSetting(saved.overlay, 90, 35),
    background,
    backgroundMode: ["solid", "image"].includes(saved.backgroundMode)
      ? saved.backgroundMode : background ? "image" : "solid",
    canvasColor: optionalColor(saved.canvasColor, "#bddcff"),
    backgroundGlass: saved.backgroundGlass === true,
    backgroundGlassStyle: glassStyle(saved.backgroundGlassStyle),
    backgroundGlassIntensity: numberSetting(saved.backgroundGlassIntensity, 100, 50),
    backgroundGlassTransparency: numberSetting(saved.backgroundGlassTransparency, 100, 0),
    backgroundGlassSaturation: numberSetting(saved.backgroundGlassSaturation, 200, 100),
    backgroundGlassBlur: numberSetting(saved.backgroundGlassBlur, panelLimits.blur, 0),
    backgroundGlassImage: imageRecord(saved.backgroundGlassImage),
    backgroundGlassColor: hexColor(saved.backgroundGlassColor, null),
    accent2: optionalColor(saved.accent2, defaultColors.accent2),
    panelTransparency: numberSetting(saved.panelTransparency, panelLimits.transparency, 50),
    panelBlur: numberSetting(saved.panelBlur, panelLimits.blur, 0),
    panelColor: hexColor(saved.panelColor, null),
    glassPanels: saved.glassPanels === true,
    glassStyle: glassStyle(saved.glassStyle),
    glassIntensity: numberSetting(saved.glassIntensity, 100, 50),
    glassTransparency: numberSetting(saved.glassTransparency, 100, 0),
    glassSaturation: numberSetting(saved.glassSaturation, 200, 100),
    glassBlur: numberSetting(saved.glassBlur, panelLimits.blur, 0),
    glassImage: imageRecord(saved.glassImage),
    glassColor: hexColor(saved.glassColor, null),
  };
  for (const key of colorKeys) {
    appearance[key] = hexColor(saved[key], defaultColors[key]);
  }
  return appearance;
}

export function readAppearanceSettings(saved = {}) {
  return {
    ...readSurfaceAppearance(saved),
    sidebarSync: typeof saved.sidebarSync === "boolean" ? saved.sidebarSync
      : !Object.keys(saved).some(key => key.startsWith("sidebar")),
    sidebarTransparency: numberSetting(saved.sidebarTransparency, panelLimits.transparency, 0),
    sidebarBlur: numberSetting(saved.sidebarBlur, panelLimits.blur, 0),
    sidebarColor: hexColor(saved.sidebarColor, null),
    sidebarGlass: saved.sidebarGlass === true,
    sidebarGlassStyle: glassStyle(saved.sidebarGlassStyle),
    sidebarGlassIntensity: numberSetting(saved.sidebarGlassIntensity, 100, 50),
    sidebarGlassTransparency: numberSetting(saved.sidebarGlassTransparency, 100, 0),
    sidebarGlassSaturation: numberSetting(saved.sidebarGlassSaturation, 200, 100),
    sidebarGlassBlur: numberSetting(saved.sidebarGlassBlur, panelLimits.blur, 0),
    sidebarGlassImage: imageRecord(saved.sidebarGlassImage),
    sidebarGlassColor: hexColor(saved.sidebarGlassColor, null),
    popupSync: typeof saved.popupSync === "boolean" ? saved.popupSync : saved.popupBackground !== false,
    popupAppearance: readSurfaceAppearance(popupOverrides(saved)),
  };
}

export function paintAppearance(saved = {}) {
  const appearance = readAppearanceSettings(saved);
  const root = document.documentElement;
  const popup = root.classList.contains("popup-shell");
  const visible = popup && !appearance.popupSync ? appearance.popupAppearance : appearance;
  applyColors(root, visible);
  applyBackground(root, visible);
  applyBackgroundGlass(visible);
  if (popup) {
    applySurface(document.querySelector(".popup-panels"), "popup-glass-tint", panelSettings(visible), visible);
  } else {
    applyDashboard(appearance);
  }
  return appearance;
}

export async function loadAppearance() {
  return paintAppearance(await readAppearance());
}
