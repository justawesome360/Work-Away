import { activeAppearancePreset } from "./appearance-presets.js";
import { appearanceUpdates, readAppearance } from "./history.js";
import { deviceTheme, onDeviceThemeChange } from "./view.js";

export function watchAppearance(onChange, onError) {
  let token = 0;
  let timer;
  let library;
  let active;
  let scheme;

  function apply(force = false) {
    if (!library) return;
    const now = new Date();
    const nextScheme = deviceTheme();
    const nextPreset = activeAppearancePreset(library, nextScheme, now);
    if (force || nextPreset !== active || nextScheme !== scheme) {
      active = nextPreset;
      scheme = nextScheme;
      onChange({ library, active, scheme });
    }
    clearTimeout(timer);
    if (library.mode === "schedule" && library.schedule.length) {
      timer = setTimeout(apply, 60_000 - (now.getTime() % 60_000) + 10);
    }
  }

  async function refresh() {
    const request = ++token;
    try {
      const saved = await readAppearance();
      if (request !== token) return;
      library = saved;
      apply(true);
    } catch (error) {
      if (request === token) onError(error);
    }
  }

  appearanceUpdates().addEventListener("message", refresh);
  onDeviceThemeChange(() => apply());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      apply();
      refresh();
    }
  });
  window.addEventListener("focus", () => apply());
  refresh();
  return refresh;
}
