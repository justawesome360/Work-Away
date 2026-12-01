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
    active: presets[(index + 1) % presets.length].accent,
    pause: presets[(index + 2) % presets.length].accent,
    idle: presets[(index + 3) % presets.length].accent,
  };
}

export const defaultColors = presetColors(colorPresets.Pastel, 4);
export const colorKeys = ["accent", "active", "pause", "idle"];
const palettes = Object.values(colorPresets).flatMap(row => row.map((_, index) => presetColors(row, index)));

export function hexColor(value, fallback) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

export function rgbChannels(hex) {
  return hex.slice(1).match(/../g).map(channel => parseInt(channel, 16));
}

export function luminance(color) {
  const [red, green, blue] = color.map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastInk(color) {
  return luminance(color) < .179 ? "#fff" : "#000";
}

export function readColors(saved) {
  const accent = hexColor(saved.accent, defaultColors.accent);
  const accent2 = saved.accent2 === null ? null : hexColor(saved.accent2, defaultColors.accent2);
  const pause = hexColor(saved.pause, defaultColors.pause);
  const idle = hexColor(saved.idle, defaultColors.idle);
  // Existing presets get their new Active swatch. Custom palettes keep their previous chart color.
  const preset = palettes.find(colors => colors.accent === accent && colors.pause === pause && colors.idle === idle);
  const active = hexColor(saved.active, preset?.active ?? accent);
  return { accent, accent2, active, pause, idle };
}
