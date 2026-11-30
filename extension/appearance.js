import { colorKeys, hexColor, readColors } from "./palette.js";
import { imageRecord } from "./image-assets.js";
import { paintTypography, readCustomization, readSurfaceCustomization } from "./customization.js";
import { applySiteIcons } from "./site-icons.js";
import { THEMES } from "./preferences.js";

const panelLimits = { transparency: 100, blur: 28 };
const panelOutlineStyles = ["outline", "off", "glow"];
export const defaultCornerRadius = 17;
export const maxCornerRadius = 48;

export const glassStyles = {
  glossy: "Glossy",
  aero: "Aero",
  water: "Water",
  fluted: "Fluted glass",
  rain: "Rain glass",
  crystal: "Crystal",
  prism: "Prism glass",
  space: "Space",
  aurora: "Aurora",
  wire: "Wire glass",
  circuit: "Circuit glass",
  metal: "Brushed metal",
  plastic: "Glossy plastic",
  pixel: "Retro pixel",
  custom: "Custom image",
};

// These textures store their detail in opacity. Use the faint parts and bright
// cores of the same shape as the two ends of the tint range.
const glassAlphaToneRanges = {
  water: [.09, .42],
  space: [.06, .34],
  aurora: [.22, .62],
};
const preserveAlpha = "0 0 0 1 0";

const imageUrls = new WeakMap();

function popupOverrides(saved) {
  if (saved.popupAppearance) return saved.popupAppearance;
  if (saved.popupBackground !== false) return {};
  const { accent, accent2, active, pause, idle } = saved;
  return { accent, accent2, active, pause, idle };
}

export function mergeAppearance(current, patch) {
  // Resolve the Active color before editing an older palette.
  const next = { ...current, active: readColors(current).active, ...patch };
  if (patch.popupAppearance || Object.hasOwn(patch, "popupSync")) {
    const popup = popupOverrides(current);
    next.popupAppearance = { ...popup, active: readColors(popup).active, ...patch.popupAppearance };
  }
  return next;
}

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

export function applyBackground(root, { background, backgroundMode, canvasColor, blur, overlay, slides }) {
  const show = backgroundMode === "slideshow" ? slides?.[0] : backgroundMode === "image" && background;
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

function applyGlassTint(surface, filterId, active, style, color1, color2) {
  const highlight = color2 ?? color1;
  const tinted = active && Boolean(highlight);
  surface.toggleAttribute("data-glass-tint", tinted);
  surface.style.setProperty("--glass-tint-filter", tinted ? `url("#${filterId}")` : "");
  if (!tinted) return;

  const [tone, tint] = document.getElementById(filterId).children;
  let toneRow = ".2126 .7152 .0722 0 0";
  const alphaRange = glassAlphaToneRanges[style];
  if (alphaRange) {
    const [low, high] = alphaRange;
    const scale = 1 / (high - low);
    toneRow = `0 0 0 ${scale.toFixed(6)} ${(-low * scale).toFixed(6)}`;
  } else if (style === "custom") {
    // Transparent images can have detail in both color and opacity.
    toneRow = ".2126 .7152 .0722 .85 -.85";
  }
  tone.setAttribute("values", [toneRow, toneRow, toneRow, preserveAlpha].join(" "));

  // Use the normalized pattern tone for both colors and leave the alpha intact.
  const shadows = color1 && color2 ? rgbChannels(color1) : [0, 0, 0];
  const rows = rgbChannels(highlight).map((channel, index) => {
    const shadow = shadows[index] / 255;
    const spread = channel / 255 - shadow;
    return `${spread.toFixed(6)} 0 0 0 ${shadow.toFixed(6)}`;
  });
  tint.setAttribute("values", [...rows, preserveAlpha].join(" "));
}

function applyGlass(surface, filterId, { glass, style, intensity, glassTransparency, saturation, glassBlur, image, glassColor, glassColor2 }) {
  const glassActive = glass && intensity > 0;
  surface.toggleAttribute("data-glass-panels", glassActive);
  surface.dataset.glassStyle = style === "custom" && !image ? "glossy" : style;
  surface.style.setProperty("--glass-strength", intensity / 100);
  surface.style.setProperty("--glass-opacity", (100 - glassTransparency) / 100);
  surface.style.setProperty("--glass-chroma", saturation / 100);
  surface.style.setProperty("--glass-blur-filter", glassBlur ? `blur(${glassBlur}px)` : "");
  surface.style.setProperty("--glass-blur-clip", glassBlur ? "inset(0 round var(--glass-radius, var(--radius)))" : "");
  setImageProperty(surface, "--glass-image", glassActive && style === "custom" ? image : null);
  applyGlassTint(surface, filterId, glassActive, surface.dataset.glassStyle, glassColor, glassColor2);
}

function applySurface(surface, filterId, settings, appearance) {
  const { transparency, blur, color, outlineStyle, outlineColor } = settings;
  surface.toggleAttribute("data-translucent-panels", transparency > 0);
  surface.style.setProperty("--panel-opacity", `${100 - transparency}%`);
  surface.style.setProperty("--panel-blur", `${blur}px`);
  surface.style.setProperty("--panel-outline-color", outlineColor ?? "");
  surface.style.setProperty("--outline-width", `${settings.outlineWidth ?? 1}px`);
  surface.style.setProperty("--glow-spread", `${settings.glowSpread ?? 16}px`);
  surface.style.setProperty("--glow-strength", settings.glowStrength ?? 86);
  surface.toggleAttribute("data-glow-pulse", settings.glowPulse === true);
  if (outlineStyle) surface.dataset.panelOutline = outlineStyle;
  else surface.removeAttribute("data-panel-outline");
  applySurfaceColor(surface, color, appearance);
  applyGlass(surface, filterId, settings);
}

function applyBackgroundGlass(appearance, surface, filterId) {
  applyGlass(surface, filterId, {
    glass: appearance.backgroundGlass,
    style: appearance.backgroundGlassStyle,
    intensity: appearance.backgroundGlassIntensity,
    glassTransparency: appearance.backgroundGlassTransparency,
    saturation: appearance.backgroundGlassSaturation,
    glassBlur: appearance.backgroundGlassBlur,
    image: appearance.backgroundGlassImage,
    glassColor: appearance.backgroundGlassColor,
    glassColor2: appearance.backgroundGlassColor2,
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
    outlineStyle: appearance.panelOutlineStyle,
    outlineColor: appearance.panelOutlineColor ?? appearance.accent,
    outlineWidth: appearance.outlineWidth,
    glowStrength: appearance.glowStrength,
    glowSpread: appearance.glowSpread,
    glowPulse: appearance.glowPulse,
    glassColor: appearance.glassColor,
    glassColor2: appearance.glassColor2,
  };
}

function sidebarSettings(appearance) {
  return appearance.sidebarSync ? panelSettings(appearance) : {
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
    glassColor2: appearance.sidebarGlassColor2,
  };
}

function readSurfaceAppearance(saved) {
  const background = imageRecord(saved.background);
  return {
    ...readColors(saved),
    ...readSurfaceCustomization(saved),
    blur: numberSetting(saved.blur, 36, 0),
    overlay: numberSetting(saved.overlay, 90, 35),
    background,
    backgroundMode: ["solid", "image", "slideshow"].includes(saved.backgroundMode)
      ? saved.backgroundMode : background ? "image" : "solid",
    canvasColor: optionalColor(saved.canvasColor, null),
    backgroundGlass: saved.backgroundGlass === true,
    backgroundGlassStyle: glassStyle(saved.backgroundGlassStyle),
    backgroundGlassIntensity: numberSetting(saved.backgroundGlassIntensity, 100, 100),
    backgroundGlassTransparency: numberSetting(saved.backgroundGlassTransparency, 100, 0),
    backgroundGlassSaturation: numberSetting(saved.backgroundGlassSaturation, 200, 100),
    backgroundGlassBlur: numberSetting(saved.backgroundGlassBlur, panelLimits.blur, 0),
    backgroundGlassImage: imageRecord(saved.backgroundGlassImage),
    backgroundGlassColor: hexColor(saved.backgroundGlassColor, null),
    backgroundGlassColor2: hexColor(saved.backgroundGlassColor2, null),
    panelTransparency: numberSetting(saved.panelTransparency, panelLimits.transparency, 50),
    panelBlur: numberSetting(saved.panelBlur, panelLimits.blur, 0),
    panelColor: hexColor(saved.panelColor, null),
    panelOutlineStyle: panelOutlineStyles.includes(saved.panelOutlineStyle) ? saved.panelOutlineStyle : "outline",
    panelOutlineColor: hexColor(saved.panelOutlineColor, null),
    glassPanels: saved.glassPanels === true,
    glassStyle: glassStyle(saved.glassStyle),
    glassIntensity: numberSetting(saved.glassIntensity, 100, 100),
    glassTransparency: numberSetting(saved.glassTransparency, 100, 0),
    glassSaturation: numberSetting(saved.glassSaturation, 200, 100),
    glassBlur: numberSetting(saved.glassBlur, panelLimits.blur, 0),
    glassImage: imageRecord(saved.glassImage),
    glassColor: hexColor(saved.glassColor, null),
    glassColor2: hexColor(saved.glassColor2, null),
  };
}

export function readAppearanceSettings(saved = {}) {
  return {
    ...readSurfaceAppearance(saved),
    ...readCustomization(saved),
    theme: THEMES.includes(saved.theme) ? saved.theme : "system",
    cornerRadius: numberSetting(saved.cornerRadius, maxCornerRadius, defaultCornerRadius),
    sidebarSync: typeof saved.sidebarSync === "boolean" ? saved.sidebarSync
      : !Object.keys(saved).some(key => key.startsWith("sidebar")),
    sidebarTransparency: numberSetting(saved.sidebarTransparency, panelLimits.transparency, 0),
    sidebarBlur: numberSetting(saved.sidebarBlur, panelLimits.blur, 0),
    sidebarColor: hexColor(saved.sidebarColor, null),
    sidebarGlass: saved.sidebarGlass === true,
    sidebarGlassStyle: glassStyle(saved.sidebarGlassStyle),
    sidebarGlassIntensity: numberSetting(saved.sidebarGlassIntensity, 100, 100),
    sidebarGlassTransparency: numberSetting(saved.sidebarGlassTransparency, 100, 0),
    sidebarGlassSaturation: numberSetting(saved.sidebarGlassSaturation, 200, 100),
    sidebarGlassBlur: numberSetting(saved.sidebarGlassBlur, panelLimits.blur, 0),
    sidebarGlassImage: imageRecord(saved.sidebarGlassImage),
    sidebarGlassColor: hexColor(saved.sidebarGlassColor, null),
    sidebarGlassColor2: hexColor(saved.sidebarGlassColor2, null),
    popupSync: typeof saved.popupSync === "boolean" ? saved.popupSync : saved.popupBackground !== false,
    popupAppearance: readSurfaceAppearance(popupOverrides(saved)),
  };
}

export function paintAppearance(saved = {}) {
  const appearance = readAppearanceSettings(saved);
  const root = document.documentElement;
  const popup = root.classList.contains("popup-shell");
  const visible = popup && !appearance.popupSync ? appearance.popupAppearance : appearance;
  applyAppearanceRoot(root, visible, appearance.cornerRadius);
  paintTypography(root, visible);
  applySlideshow(document.querySelector("body > .wallpaper"), visible);
  applySiteIcons(appearance.siteIcons);
  applyPanelOverrides(appearance);
  applyBackgroundGlass(visible, document.querySelector(".background-glass"), "background-glass-tint");
  if (popup) {
    applySurface(document.querySelector(".popup-panels"), "popup-glass-tint", panelSettings(visible), visible);
  } else {
    applySurface(document.querySelector(".workspace"), "panel-glass-tint", panelSettings(appearance), appearance);
    applySurface(document.querySelector(".rail"), "sidebar-glass-tint", sidebarSettings(appearance), appearance);
    applyDashboardLayout(root, appearance);
  }
  return appearance;
}

function applyAppearanceRoot(root, visible, radius) {
  root.style.setProperty("--corner-scale", radius / defaultCornerRadius);
  applyColors(root, visible);
  applyBackground(root, visible);
}

export function paintPresetThumbnail(root, saved, scheme) {
  const appearance = readAppearanceSettings(saved);
  const tint = root.dataset.tintPrefix;
  root.dataset.theme = appearance.theme === "system" ? scheme : appearance.theme;
  root.dataset.chartBars = appearance.chartBars;
  applyAppearanceRoot(root, appearance, appearance.cornerRadius);
  applyBackgroundGlass(appearance, root.querySelector(".background-glass"), tint + "-background");
  applySurface(root.querySelector(".preset-mini-sidebar"), tint + "-sidebar", sidebarSettings(appearance), appearance);
  applySurface(root.querySelector(".preset-mini-panel"), tint + "-panel", panelSettings(appearance), appearance);
}

export function releasePresetThumbnail(root) {
  setImageProperty(root, "--wallpaper-image", null);
  for (const surface of root.querySelectorAll(".preset-mini-surface, .background-glass")) {
    setImageProperty(surface, "--glass-image", null);
  }
}

let slideshow;
function applySlideshow(wallpaper, settings) {
  if (!wallpaper) return;
  const slides = settings.backgroundMode === "slideshow" ? settings.slides : [];
  const key = slides.length > 1 ? JSON.stringify([settings.slideSeconds, settings.fadeMs, slides.map(image => image.id)]) : "";
  if ((slideshow?.key ?? "") === key) return;
  if (slideshow) {
    clearInterval(slideshow.timer);
    for (const layer of slideshow.layers) {
      setImageProperty(layer, "--wallpaper-image", null);
      layer.remove();
    }
    slideshow = undefined;
  }
  wallpaper.toggleAttribute("data-slideshow", Boolean(key));
  if (!key) return;
  const layers = ["front", "back"].map(name => {
    const layer = document.createElement("span");
    layer.className = "wallpaper-slide";
    layer.dataset.layer = name;
    wallpaper.append(layer);
    return layer;
  });
  wallpaper.style.setProperty("--slide-fade", `${settings.fadeMs}ms`);
  setImageProperty(layers[0], "--wallpaper-image", slides[0]);
  setImageProperty(layers[1], "--wallpaper-image", slides[1]);
  layers[0].toggleAttribute("data-current", true);
  let position = 0;
  const timer = setInterval(() => {
    if (document.hidden) return;
    const current = position % 2;
    const target = layers[1 - current];
    position += 1;
    setImageProperty(target, "--wallpaper-image", slides[position % slides.length]);
    target.toggleAttribute("data-current", true);
    target.style.zIndex = "1";
    layers[current].toggleAttribute("data-current", false);
    layers[current].style.zIndex = "0";
  }, settings.slideSeconds * 1000);
  slideshow = { key, timer, layers };
}

function applyDashboardLayout(root, appearance) {
  root.dataset.chartGridlines = appearance.chartGridlines ? "on" : "off";
  root.dataset.chartBars = appearance.chartBars;
  root.dataset.chartLegend = appearance.chartLegend;
  root.style.setProperty("--chart-half-stroke", `${appearance.chartStroke / 2}px`);
  const overview = document.getElementById("overview-panel");
  if (!overview) return;
  const panels = new Map([...overview.querySelectorAll("[data-widget]")].map(panel => [panel.dataset.widget, panel]));
  const before = [...panels.keys()].join("/");
  const after = appearance.widgetOrder.filter(key => panels.has(key)).join("/");
  let changed = before !== after;
  for (const id of appearance.widgetOrder) {
    const panel = panels.get(id);
    if (!panel) continue;
    const hidden = appearance.hiddenWidgets.includes(id);
    if (panel.hasAttribute("data-widget-hidden") !== hidden) changed = true;
    panel.toggleAttribute("data-widget-hidden", hidden);
    if (before !== after) overview.append(panel);
  }
  if (changed) document.dispatchEvent(new Event("widget-layout"));
}

function applyPanelOverrides(appearance) {
  for (const panel of document.querySelectorAll("[data-widget], [data-style-panel]")) {
    const override = appearance.panelOverrides[panel.dataset.widget ?? panel.dataset.stylePanel];
    panel.toggleAttribute("data-panel-override", Boolean(override));
    panel.style.setProperty("--widget-color", override?.color ?? "");
    panel.style.setProperty("--widget-opacity", override?.transparency == null ? "" : `${100 - override.transparency}%`);
    const ink = override?.color ? contrastInk(rgbChannels(override.color)) : "";
    panel.style.setProperty("--ink", ink);
    panel.style.setProperty("--widget-muted", ink ? `color-mix(in srgb, ${ink} 78%, ${override.color})` : "");
  }
}
