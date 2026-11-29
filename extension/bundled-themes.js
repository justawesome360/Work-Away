import { colorPresets, presetColors } from "./palette.js";

function makeTheme(id, name, appearance, { wallpaper, variant } = {}) {
  const {
    glassPanels = false, glassStyle = "glossy", panelBlur = 0, glassBlur = 0,
    glassColor = null, glassColor2 = null,
  } = appearance;
  const panels = {
    panelTransparency: 50, panelBlur,
    glassPanels, glassStyle, glassIntensity: 100, glassTransparency: 0, glassBlur,
    glassColor, glassColor2,
  };
  return {
    id: `bundled-${id}`, name, wallpaper, variant,
    appearance: {
      theme: "light", sidebarSync: true, ...appearance, ...panels,
      sidebarTransparency: panels.panelTransparency, sidebarBlur: panelBlur,
      sidebarGlass: glassPanels, sidebarGlassStyle: glassStyle, sidebarGlassIntensity: panels.glassIntensity,
      sidebarGlassTransparency: panels.glassTransparency, sidebarGlassBlur: glassBlur,
      sidebarGlassColor: glassColor, sidebarGlassColor2: glassColor2,
      popupAppearance: { ...panels },
    },
  };
}

function colors(accent, accent2, active, pause, idle) {
  return { accent, accent2, active, pause, idle };
}

function neutral(id, name, swatches, appearance) {
  return makeTheme(id, name, { ...colors(...swatches), ...appearance });
}

const monochrome = [
  neutral("white", "White", ["#383838", "#e6e6e6", "#424242", "#777777", "#b7b7b7"], {
    canvasColor: "#ffffff", panelColor: "#ffffff", sidebarSync: false, sidebarColor: "#f5f5f5",
    panelOutlineColor: "#d8d8d8", cornerRadius: 16,
  }),
  neutral("light-gray", "Light Gray", ["#535353", "#dadada", "#505050", "#808080", "#b4b4b4"], {
    canvasColor: "#e2e2e2", panelColor: "#f2f2f2", panelOutlineColor: "#c5c5c5", cornerRadius: 12,
  }),
  neutral("silver", "Silver", ["#3a3a3a", "#c8c8c8", "#4a4a4a", "#777777", "#a5a5a5"], {
    canvasColor: "#bbbbbb", panelColor: "#e3e3e3", panelOutlineColor: "#8d8d8d", cornerRadius: 7,
  }),
  neutral("high-contrast-white", "High Contrast White", ["#0a0a0a", "#e0e0e0", "#111111", "#575757", "#909090"], {
    canvasColor: "#ffffff", panelColor: "#ffffff", panelOutlineColor: "#0a0a0a",
    outlineWidth: 2, cornerRadius: 0, textSize: 110, chartBars: "square",
  }),
  neutral("black", "Black", ["#d9d9d9", "#474747", "#e3e3e3", "#8c8c8c", "#555555"], {
    theme: "dark", canvasColor: "#000000", panelColor: "#141414", sidebarSync: false,
    sidebarColor: "#090909", panelOutlineColor: "#3a3a3a", cornerRadius: 16,
  }),
  neutral("dark-gray", "Dark Gray", ["#cccccc", "#545454", "#e0e0e0", "#9e9e9e", "#737373"], {
    theme: "dark", canvasColor: "#2c2c2c", panelColor: "#414141", panelOutlineColor: "#676767", cornerRadius: 12,
  }),
  neutral("graphite", "Graphite", ["#e4e4e4", "#686868", "#d3d3d3", "#9e9e9e", "#737373"], {
    theme: "dark", canvasColor: "#232323", panelColor: "#414141", panelOutlineColor: "#888888",
    cornerRadius: 7,
  }),
  neutral("high-contrast", "High Contrast Black", ["#ffffff", "#f2f2f2", "#ffffff", "#a9a9a9", "#656565"], {
    theme: "dark", canvasColor: "#000000", panelColor: "#000000", panelOutlineColor: "#f0f0f0",
    outlineWidth: 2, cornerRadius: 0, textSize: 110, chartBars: "square",
  }),
];

const hues = [
  ["red", "#fff3f5", "#fff8f9"], ["orange", "#fff4eb", "#fff9f4"], ["yellow", "#fff8df", "#fffbed"],
  ["green", "#eaf8ed", "#f4fcf5"], ["blue", "#edf5ff", "#f6faff"], ["purple", "#f4eeff", "#faf7ff"],
];

const rainbow = hues.flatMap(([hue, brightPanel, softPanel], index) =>
  Object.entries(colorPresets).map(([style, row]) => {
    const { name, canvasColor } = row[index];
    const vibrant = style === "Vibrant";
    return makeTheme(`${hue}-${style.toLowerCase()}`, name, {
      ...presetColors(row, index), canvasColor, panelColor: vibrant ? brightPanel : softPanel,
      panelOutlineStyle: vibrant ? "outline" : "off",
      cornerRadius: vibrant ? 13 : 21,
    }, { variant: `${style} ${hue}` });
  }));

function illustrated(id, name, swatches, appearance) {
  return makeTheme(id, name, {
    ...colors(...swatches), backgroundMode: "image", overlay: 5,
    glassPanels: true, panelBlur: 5, glassBlur: 1, ...appearance,
  }, { wallpaper: id });
}

const creative = [
  illustrated("paper-garden", "Paper Garden", ["#4c7056", "#d3dfcc", "#52846d", "#c46d55", "#657897"], {
    canvasColor: "#e9dbbd", panelColor: "#f9f1dd", typeface: "serif", cornerRadius: 20,
    panelOutlineColor: "#a3ab8f", glassStyle: "rain", panelBlur: 7,
  }),
  illustrated("neon-spectrum", "Neon Spectrum", ["#7823de", "#ffd0fe", "#a337ef", "#048cb9", "#ea3d91"], {
    canvasColor: "#e296fa", panelColor: "#f3e7ff", panelOutlineColor: "#f045d8",
    panelOutlineStyle: "glow", glowStrength: 96, glowSpread: 22,
    cornerRadius: 26, glassStyle: "prism", panelBlur: 11, glassBlur: 2,
  }),
  illustrated("prism-studio", "Prism Studio", ["#cf9cfe", "#794a9c", "#90c6ff", "#f3a7dc", "#ffc893"], {
    theme: "dark", canvasColor: "#261535", panelColor: "#271631", panelOutlineStyle: "glow",
    glowStrength: 62, glowSpread: 11, cornerRadius: 24, glassStyle: "crystal", panelBlur: 9, glassBlur: 2,
  }),
  illustrated("blueprint", "Blueprint", ["#a0dfff", "#395c8d", "#74caff", "#ffd287", "#9faeea"], {
    theme: "dark", canvasColor: "#102e50", panelColor: "#122a44", panelOutlineColor: "#668fb8",
    cornerRadius: 0, typeface: "mono", density: "compact", glassStyle: "wire", panelBlur: 3, glassBlur: 0,
    chartBars: "square", chartStroke: 2,
  }),
  illustrated("risograph", "Risograph", ["#c74663", "#edd198", "#337e83", "#eb7d5b", "#b78f4f"], {
    canvasColor: "#ead3a0", panelColor: "#fff5df", panelOutlineColor: "#bc8a72",
    cornerRadius: 7, chartBars: "square", chartGridlines: false, glassStyle: "fluted", panelBlur: 6,
  }),
  illustrated("porcelain-ink", "Porcelain Ink", ["#344d81", "#b3c8de", "#416aab", "#9d7569", "#6f8c89"], {
    canvasColor: "#e5ebeb", panelColor: "#f6f5ed", typeface: "serif",
    panelOutlineColor: "#8faac5", cornerRadius: 16, glassStyle: "rain", panelBlur: 10, glassBlur: 2,
  }),
  illustrated("alpine-topo", "Alpine Topo", ["#9dd3ae", "#3c675d", "#a9dcb5", "#e9bd84", "#9fb7bb"], {
    theme: "dark", canvasColor: "#173e3d", panelColor: "#172c2c", panelOutlineColor: "#608a77",
    cornerRadius: 10, typeface: "mono", chartStroke: 2, glassStyle: "fluted", panelBlur: 7,
  }),
  illustrated("art-deco", "Art Deco", ["#efc779", "#6e5529", "#efc779", "#9cc9b5", "#c88392"], {
    theme: "dark", canvasColor: "#201b16", panelColor: "#1a1c1a", typeface: "serif", cornerRadius: 3,
    panelOutlineColor: "#b89459", outlineWidth: 2, chartBars: "square", glassStyle: "fluted", panelBlur: 4, glassBlur: 0,
  }),
  illustrated("terracotta-mosaic", "Terracotta Mosaic", ["#a8473b", "#edb79e", "#bd5943", "#b2934c", "#758d72"], {
    canvasColor: "#dda186", panelColor: "#f7e1ce", panelOutlineColor: "#bc7961",
    cornerRadius: 26, density: "spacious", panelBlur: 13, glassBlur: 6,
  }),
  illustrated("pixel-orchard", "Pixel Orchard", ["#2b674c", "#bedd94", "#3a8d61", "#d76c75", "#ba823e"], {
    canvasColor: "#a9cc85", panelColor: "#e2edce", panelOutlineColor: "#658867",
    glassStyle: "pixel", panelBlur: 2, glassBlur: 0,
    cornerRadius: 0, typeface: "mono", chartBars: "square",
  }),
  illustrated("industrial-steel", "Industrial Steel", ["#f5b96c", "#697583", "#edaa59", "#8cb3bd", "#a2a8ba"], {
    theme: "dark", canvasColor: "#39434c", panelColor: "#29313a", panelOutlineColor: "#858e98",
    glassStyle: "metal", cornerRadius: 5, typeface: "mono",
  }),
  illustrated("cyberpunk-district", "Cyberpunk District", ["#67ebff", "#512584", "#2ef8ec", "#f676cd", "#ffd07a"], {
    theme: "dark", canvasColor: "#10152c", panelColor: "#171126", panelOutlineColor: "#c944ff",
    panelOutlineStyle: "glow", glowStrength: 92, glowSpread: 17,
    typeface: "mono", cornerRadius: 4, chartBars: "square", glassStyle: "circuit", panelBlur: 7, glassBlur: 0,
  }),
];

const aero = [
  illustrated("frutiger-aero", "Frutiger Aero", ["#87cfff", "#c3e8ff", "#2d99e6", "#7acb20", "#be9de4"], {
    canvasColor: "#6bc4f6", panelColor: "#e0f5ff", panelOutlineColor: "#d3f7ff",
    glassStyle: "aero", panelBlur: 9, cornerRadius: 22,
  }),
  illustrated("frutiger-eco", "Frutiger Eco", ["#64be36", "#c6ed9c", "#4aa32d", "#4da9dc", "#e2ae54"], {
    canvasColor: "#a8d76d", panelColor: "#e8fad7", panelOutlineColor: "#d9f6ad",
    panelBlur: 7, glassBlur: 3, cornerRadius: 21,
  }),
  illustrated("frutiger-aqua", "Frutiger Aqua", ["#0757bc", "#82d4ff", "#147bfa", "#efbc3b", "#5a62d9"], {
    canvasColor: "#087cd4", panelColor: "#d2efff", panelOutlineColor: "#baf0ff",
    glassStyle: "water", panelBlur: 8, glassBlur: 4, cornerRadius: 25,
  }),
  illustrated("dark-aero", "Dark Aero", ["#71adff", "#4c6bb6", "#7eb4ff", "#b594ec", "#7fc3cd"], {
    theme: "dark", canvasColor: "#0c162b", panelColor: "#111a2a", panelOutlineColor: "#578ce6",
    glassStyle: "aero", panelBlur: 12, glassBlur: 2,
    panelOutlineStyle: "glow", glowSpread: 13, glowStrength: 74, cornerRadius: 28,
  }),
  illustrated("frutiger-aurora", "Frutiger Aurora", ["#83eac6", "#55639a", "#a3fadb", "#cfc0ff", "#86b0ff"], {
    theme: "dark", canvasColor: "#142241", panelColor: "#1c253e", panelOutlineColor: "#8ebac1",
    glassStyle: "aurora", panelBlur: 13, glassBlur: 5, cornerRadius: 23,
  }),
  illustrated("frutiger-night", "Frutiger Night", ["#b9cfff", "#536eaa", "#aabefa", "#87c9e1", "#d6a6de"], {
    theme: "dark", canvasColor: "#102343", panelColor: "#172742", panelOutlineColor: "#7895c7",
    glassStyle: "space", panelBlur: 9, cornerRadius: 20,
  }),
  illustrated("lime-circuit", "Lime Circuit", ["#d0ff62", "#38583d", "#b1f528", "#57dace", "#a3b282"], {
    theme: "dark", canvasColor: "#0e1b13", panelColor: "#142117", panelOutlineColor: "#95d444",
    panelOutlineStyle: "glow", glowStrength: 65, glowSpread: 10,
    glassStyle: "circuit", panelBlur: 8, glassBlur: 0, glassColor: "#244021", glassColor2: "#caff4b",
    cornerRadius: 10, typeface: "mono", chartBars: "square",
  }),
  illustrated("frutiger-metro", "Frutiger Metro", ["#d64582", "#f2c952", "#b72867", "#298c92", "#7a65ac"], {
    canvasColor: "#efac9c", panelColor: "#fff4e8", panelOutlineColor: "#ba4a7c",
    cornerRadius: 4, chartBars: "square", outlineWidth: 2, glassStyle: "plastic", panelBlur: 4,
  }),
  illustrated("technozen", "Technozen", ["#548974", "#c4e5d8", "#327e69", "#8d8abe", "#ada36d"], {
    canvasColor: "#94baad", panelColor: "#edf7ed", panelOutlineColor: "#bddbd1",
    glassStyle: "fluted", panelBlur: 17, glassBlur: 2, cornerRadius: 31,
  }),
  illustrated("dorfic", "DORFic", ["#d55c28", "#ffcf9e", "#cb5227", "#486cbb", "#8d8571"], {
    canvasColor: "#f1e2cc", panelColor: "#fcf7eb", panelOutlineColor: "#db965c",
    cornerRadius: 7, glassStyle: "plastic", panelBlur: 6, glassBlur: 2,
    chartBars: "square", chartGridlines: false,
  }),
  illustrated("chrome-millennium", "Chrome Millennium", ["#d2e6ff", "#6b8bb6", "#8bc5ff", "#e0b6ef", "#95d5d2"], {
    theme: "dark", canvasColor: "#253958", panelColor: "#29394e", panelOutlineColor: "#b8cdee",
    glassStyle: "metal", glassBlur: 0, cornerRadius: 18,
  }),
  illustrated("jelly-pop", "Jelly Pop", ["#d15496", "#ffc1df", "#d24c92", "#298f9a", "#c3834c"], {
    canvasColor: "#ffc5e5", panelColor: "#fff0f9", panelOutlineColor: "#f1a6d3",
    glassStyle: "prism", panelBlur: 12, glassBlur: 3, cornerRadius: 33,
  }),
];

export const bundledThemeGroups = [
  { id: "monochrome", name: "Black & white", themes: monochrome },
  { id: "color", name: "Color", themes: rainbow },
  { id: "creative", name: "Creative", themes: creative },
  { id: "aero", name: "Aero & Y2K", themes: aero },
];

export function bundledWallpaper(theme) {
  return theme.wallpaper ? new URL(`./assets/themes/${theme.wallpaper}.webp`, import.meta.url).href : null;
}

export async function loadBundledAppearance(theme) {
  const wallpaper = bundledWallpaper(theme);
  if (!wallpaper) return theme.appearance;
  const response = await fetch(wallpaper).catch(() => null);
  if (!response?.ok) throw new Error(`Couldn’t load the wallpaper for ${theme.name}. Try again.`);
  return {
    ...theme.appearance,
    background: { id: crypto.randomUUID(), name: `${theme.name}.webp`, image: await response.blob() },
  };
}
