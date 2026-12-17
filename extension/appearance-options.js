import { graphPanels, insightViews, popupPanels, sidebarSections, styledPanels, widgets } from "./customization.js";
import { prepareImage, wallpaperPalette } from "./image-assets.js";
import { hostFromInput } from "./preferences.js";
import { byId, element } from "./view.js";
import { widgetNames } from "./widget-model.js";

function button(label, run, disabled = false) {
  const control = element("button", "button small subtle", label);
  control.type = "button";
  control.disabled = disabled;
  control.addEventListener("click", run);
  return control;
}

function listItem(label, actions) {
  const row = element("li");
  const buttons = element("span", "input-actions");
  buttons.append(...actions);
  row.append(element("span", "", label), buttons);
  return row;
}

function bindInputs(settingsFor, stage) {
  const controls = [];

  function input(prefix, id, key, type, min, max) {
    const field = byId(prefix + "custom-" + id);
    const output = byId(prefix + "custom-" + id + "-value");
    const event = field.type === "range" ? "input" : "change";
    field.addEventListener(event, () => {
      let value = field.value;
      if (type === "check") value = field.checked;
      if (type === "number") {
        if (!Number.isFinite(field.valueAsNumber)) return;
        value = Math.max(min, Math.min(max, Math.round(field.valueAsNumber)));
      }
      stage({ [key]: value }, prefix);
    });
    controls.push(() => {
      const value = settingsFor(prefix)[key];
      if (type === "check") field.checked = value;
      else field.value = value;
      if (output) output.value = value;
    });
  }
  return { controls, input };
}

export function bindAppearanceOptions(stage, prepare) {
  let appearance;
  const scopeFor = prefix => prefix ? appearance.popupAppearance : appearance;
  const patchSurface = (patch, prefix) => prefix ? { popupAppearance: patch } : patch;
  const { controls, input } = bindInputs(scopeFor, (patch, prefix) => stage(patchSurface(patch, prefix)));

  for (const prefix of ["", "popup-"]) {
    input(prefix, "typeface", "typeface");
    input(prefix, "text-size", "textSize", "number", 80, 140);
    input(prefix, "density", "density");
    input(prefix, "outline-width", "outlineWidth", "number", 1, 6);
    input(prefix, "glow-strength", "glowStrength", "number", 0, 100);
    input(prefix, "glow-spread", "glowSpread", "number", 0, 40);
    input(prefix, "glow-pulse", "glowPulse", "check");
    input(prefix, "slide-seconds", "slideSeconds", "number", 5, 3600);
    input(prefix, "fade", "fadeMs", "number", 0, 5000);
    const add = byId(prefix + "add-slides");
    const files = byId(prefix + "slides-files");
    const list = byId(prefix + "slides-list");
    const slideFeedback = byId(prefix + "slideshow-feedback");
    const suggest = byId(prefix + "suggest-image-colors");
    const suggested = byId(prefix + "image-color-options");
    const paletteFeedback = byId(prefix + "palette-image-feedback");
    const availableImage = () => {
      const scope = scopeFor(prefix);
      return scope.backgroundMode === "slideshow" ? scope.slides[0] : scope.background;
    };
    let lastImage;
    let lastSlides;
    let palette;
    const glow = byId(prefix + "glow-controls");
    add.addEventListener("click", () => files.click());
    files.addEventListener("change", async () => {
      const picked = [...files.files];
      files.value = "";
      if (!picked.length) return;
      const previous = scopeFor(prefix).slides;
      if (previous.length + picked.length > 24) {
        slideFeedback.textContent = "Keep up to 24 slideshow images per preset.";
        return;
      }
      add.disabled = true;
      slideFeedback.textContent = "Preparing photos…";
      try {
        await prepare(prefix + "slides", async () => {
          const slides = [...previous];
          for (const file of picked) slides.push(await prepareImage(file, 1920));
          return patchSurface({ slides, backgroundMode: "slideshow" }, prefix);
        });
        slideFeedback.textContent = "";
      } catch (error) {
        slideFeedback.textContent = error.message;
      } finally {
        add.disabled = false;
      }
    });
    suggest.addEventListener("click", async () => {
      const image = availableImage();
      if (!image) return;
      suggest.disabled = true;
      paletteFeedback.textContent = "Reading image colors…";
      try {
        const next = await wallpaperPalette(image);
        if (availableImage()?.id !== image.id) return;
        palette = next;
        const colors = Object.values(next).filter(Boolean);
        byId(prefix + "image-color-swatches").replaceChildren(...colors.map(color => {
          const swatch = element("span");
          swatch.style.background = color;
          swatch.title = color;
          return swatch;
        }));
        suggested.hidden = false;
        paletteFeedback.textContent = "";
      } catch (error) {
        paletteFeedback.textContent = error.message;
      } finally {
        suggest.disabled = false;
      }
    });
    byId(prefix + "apply-image-colors").addEventListener("click", () => {
      if (palette && lastImage === availableImage()?.id) stage(patchSurface(palette, prefix));
    });
    controls.push(() => {
      const scope = scopeFor(prefix);
      byId(prefix + "slideshow-controls").hidden = scope.backgroundMode !== "slideshow";
      glow.hidden = scope.panelOutlineStyle === "off";
      for (const node of glow.querySelectorAll(".glow-only")) node.hidden = scope.panelOutlineStyle !== "glow";
      const image = availableImage();
      byId(prefix + "palette-from-image").hidden = !image || scope.backgroundMode === "solid";
      if (lastImage !== image?.id) {
        lastImage = image?.id;
        palette = undefined;
        suggested.hidden = true;
        paletteFeedback.textContent = "";
      }
      const identity = scope.slides.map(image => image.id).join("/");
      if (lastSlides === identity) return;
      lastSlides = identity;
      list.replaceChildren(...scope.slides.map((slide, index, slides) => {
        const move = amount => {
          const next = [...slides];
          [next[index + amount], next[index]] = [next[index], next[index + amount]];
          stage(patchSurface({ slides: next }, prefix));
        };
        return listItem(slide.name, [
          button("Earlier", () => move(-1), index === 0),
          button("Later", () => move(1), index === slides.length - 1),
          button("Remove", () => stage(patchSurface({ slides: slides.filter(item => item.id !== slide.id) }, prefix))),
        ]);
      }));
    });
  }

  return next => {
    appearance = next;
    for (const render of controls) render();
  };
}

export function bindLayoutOptions(stage, prepare) {
  let layout;
  let appearance;
  const { controls, input } = bindInputs(() => layout, patch => stage(patch));
  input("", "chart-stroke", "chartStroke", "number", 1, 8);
  input("", "chart-bars", "chartBars");
  input("", "chart-legend", "chartLegend");
  input("", "chart-gridlines", "chartGridlines", "check");

  const panel = byId("custom-panel");
  panel.replaceChildren(...Object.entries(styledPanels).map(([id, label]) => new Option(label, id)));
  const color = byId("custom-panel-color");
  const opacity = byId("custom-panel-transparency");
  const reset = byId("reset-panel-style");
  const surface = () => panel.value.startsWith("popup-") && !appearance.popupSync ? appearance.popupAppearance : appearance;
  const selected = () => layout.panelOverrides[panel.value];
  const paintPanel = () => {
    const settings = selected();
    const fallbackColor = document.documentElement.dataset.theme === "dark" ? "#1b202a" : "#ffffff";
    color.value = settings?.color ?? surface().panelColor ?? fallbackColor;
    opacity.value = settings?.transparency ?? surface().panelTransparency;
    byId("custom-panel-transparency-value").value = opacity.value + "%";
    reset.disabled = !settings;
  };
  panel.addEventListener("change", paintPanel);
  color.addEventListener("input", () => {
    stage({ panelOverrides: { ...layout.panelOverrides, [panel.value]: { ...selected(), color: color.value } } });
  });
  opacity.addEventListener("input", () => {
    stage({ panelOverrides: { ...layout.panelOverrides, [panel.value]: { ...selected(), transparency: opacity.valueAsNumber } } });
  });
  reset.addEventListener("click", () => {
    const panels = { ...layout.panelOverrides };
    delete panels[panel.value];
    stage({ panelOverrides: panels });
  });
  controls.push(paintPanel);

  function arrange(list, labels, orderKey, { hiddenKey, canHide = () => true, show = () => true } = {}) {
    const container = byId(list);
    let last;
    controls.push(() => {
      const order = layout[orderKey].filter(id => show(id, layout));
      const hidden = hiddenKey ? layout[hiddenKey] : [];
      const key = JSON.stringify([order, hidden]);
      if (last === key) return;
      last = key;
      container.replaceChildren(...order.map((id, index) => {
        const row = element("li");
        row.dataset.layoutItem = id;
        const select = hiddenKey && canHide(id);
        const label = select ? element("label", "appearance-toggle", labels[id]) : element("span", "", labels[id]);
        if (select) {
          const checked = element("input");
          checked.type = "checkbox";
          checked.checked = !hidden.includes(id);
          checked.addEventListener("change", () => {
            const next = checked.checked ? hidden.filter(item => item !== id) : [...hidden, id];
            stage({ [hiddenKey]: next });
            container.querySelector(`[data-layout-item="${id}"] input`)?.focus();
          });
          label.prepend(checked);
        }
        const move = amount => {
          const next = [...layout[orderKey]];
          const from = next.indexOf(id);
          const to = next.indexOf(order[index + amount]);
          [next[from], next[to]] = [next[to], next[from]];
          stage({ [orderKey]: next });
          const controls = container.querySelectorAll(`[data-layout-item="${id}"] button`);
          const preferred = controls[amount < 0 ? 0 : 1];
          (preferred?.disabled ? controls[amount < 0 ? 1 : 0] : preferred)?.focus();
        };
        const actions = element("span", "input-actions");
        const earlier = button("Earlier", () => move(-1), index === 0);
        const later = button("Later", () => move(1), index === order.length - 1);
        earlier.setAttribute("aria-label", `Move ${labels[id]} earlier`);
        later.setAttribute("aria-label", `Move ${labels[id]} later`);
        actions.append(earlier, later);
        row.append(label, actions);
        return row;
      }));
    });
  }

  arrange("custom-sidebar", sidebarSections, "sidebarOrder", { hiddenKey: "hiddenSidebar", canHide: id => id !== "layout" });
  byId("reset-sidebar").addEventListener("click", () => stage({
    sidebarOrder: Object.keys(sidebarSections), hiddenSidebar: [],
  }));
  const builtIn = id => !Object.hasOwn(widgetNames, id);
  arrange("custom-widgets", widgets, "widgetOrder", {
    hiddenKey: "hiddenWidgets", canHide: builtIn, show: (id, current) => builtIn(id) || current.overviewWidgets.includes(id),
  });
  arrange("custom-popup-widgets", popupPanels, "popupOrder", {
    show: (id, current) => builtIn(id) || current.popupWidgets.includes(id),
  });
  arrange("custom-insights-tabs", insightViews, "insightOrder");
  arrange("custom-graphs", graphPanels, "graphOrder", { hiddenKey: "hiddenGraphs" });

  const site = byId("custom-icon-site");
  const emoji = byId("custom-icon-emoji");
  const file = byId("custom-icon-file");
  const iconFeedback = byId("icon-feedback");
  let lastIcons;
  byId("add-site-icon").addEventListener("click", async event => {
    const save = event.currentTarget;
    const host = hostFromInput(site.value);
    const glyph = emoji.value.trim();
    const [source] = file.files;
    if (!host || (!glyph && !source)) {
      iconFeedback.textContent = "Enter a website and choose an emoji or image.";
      return;
    }
    const others = layout.siteIcons.filter(entry => entry.site !== host);
    if (others.length >= 150) {
      iconFeedback.textContent = "Keep up to 150 website icons.";
      return;
    }
    save.disabled = true;
    iconFeedback.textContent = "";
    try {
      await prepare(async () => ({ siteIcons: [...others, {
        site: host, emoji: glyph, image: source ? await prepareImage(source, 128) : null,
      }] }));
      site.value = emoji.value = file.value = "";
    } catch (error) {
      iconFeedback.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  });
  controls.push(() => {
    const key = JSON.stringify(layout.siteIcons.map(icon => [icon.site, icon.emoji, icon.image?.id]));
    if (lastIcons === key) return;
    lastIcons = key;
    byId("custom-icons").replaceChildren(...layout.siteIcons.map(({ site, emoji, image }) =>
      listItem(site + " · " + (image?.name ?? emoji), [button("Remove", () => stage({
        siteIcons: layout.siteIcons.filter(icon => icon.site !== site),
      }))])));
  });

  return (next, surfaceAppearance) => {
    layout = next;
    appearance = surfaceAppearance;
    for (const render of controls) render();
  };
}
