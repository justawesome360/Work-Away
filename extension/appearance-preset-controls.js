import { mergeAppearance, paintPresetThumbnail, releasePresetThumbnail } from "./appearance.js";
import { findAppearancePreset } from "./appearance-presets.js";
import { bundledThemeGroups, bundledWallpaper } from "./bundled-themes.js";
import { byId, element, symbol } from "./view.js";

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const switchLabel = time => clock.format(new Date(`2000-01-01T${time}:00Z`));

function setOptions(select, library, preferred, preview) {
  const options = document.createDocumentFragment();
  for (const preset of library.presets) options.append(new Option(preset.name, preset.id));
  if (preview) options.append(new Option(`${preview.name} (preview)`, preview.id));
  select.replaceChildren(options);
  select.value = preview?.id ?? (findAppearancePreset(library, preferred) ? preferred : library.manualId);
}

export function bindAppearancePresetControls({ selectPreset, selectBundledTheme, editPreset, commit }) {
  const gallery = byId("preset-gallery");
  const layoutPreset = byId("layout-preset");
  const bundledControls = byId("bundled-theme-controls");
  const bundledGroups = byId("bundled-theme-groups");
  const bundledGallery = byId("bundled-theme-gallery");
  const bundledNotice = byId("bundled-theme-notice");
  const thumbnailTemplate = byId("preset-thumbnail-template");
  const add = byId("preset-add");
  const rename = byId("preset-rename");
  const remove = byId("preset-delete");
  const exportPreset = byId("export-preset");
  const moveEarlier = byId("preset-move-earlier");
  const moveLater = byId("preset-move-later");
  const mode = byId("preset-switch-mode");
  const light = byId("preset-light");
  const dark = byId("preset-dark");
  const switchList = byId("preset-switch-list");
  const switchTime = byId("preset-switch-time");
  const switchPreset = byId("preset-switch-preset");
  const switchSave = byId("preset-switch-save");
  const switchCancel = byId("preset-switch-cancel");
  const scheduleNotice = byId("preset-schedule-notice");
  const dialog = byId("preset-name-dialog");
  const name = byId("preset-name");
  const nameSave = byId("preset-name-save");
  const nameCancel = byId("preset-name-cancel");
  const nameNotice = byId("preset-name-notice");
  const cards = new Map();
  let library;
  let edited;
  let naming;
  let previousTime;
  let state;
  let themeGroup = bundledThemeGroups[0];
  let renderedGroup;
  let bundledCards = [];
  let layoutPreviewId;

  function createCard(id, onSelect) {
    const button = element("button", "preset-card");
    button.type = "button";
    const preview = thumbnailTemplate.content.firstElementChild.cloneNode(true);
    preview.id = `appearance-preview-${id}`;
    preview.dataset.tintPrefix = `appearance-tint-${id}`;
    for (const filter of preview.querySelectorAll("[data-tint]")) filter.id = preview.dataset.tintPrefix + "-" + filter.dataset.tint;
    const label = element("span", "preset-card-label");
    const title = element("span", "preset-card-name");
    const badges = element("span", "preset-card-status");
    const status = element("span", "preset-card-active", "In use");
    const unsaved = element("span", "preset-card-unsaved", "Unsaved");
    badges.append(status, unsaved);
    label.append(title, badges);
    button.append(preview, label);
    button.addEventListener("click", onSelect);
    return { button, preview, title, status, unsaved };
  }

  function renderCards(state, drafts) {
    const ids = new Set(state.library.presets.map(preset => preset.id));
    for (const [id, card] of cards) {
      if (ids.has(id)) continue;
      releasePresetThumbnail(card.preview);
      card.button.remove();
      cards.delete(id);
    }
    let position = gallery.firstElementChild;
    for (const preset of state.library.presets) {
      const card = cards.get(preset.id) ?? createCard(preset.id, () => selectPreset(preset.id));
      cards.set(preset.id, card);
      if (card.button !== position) gallery.insertBefore(card.button, position);
      position = card.button.nextElementSibling;
      const draft = drafts.get(preset.id);
      if (card.saved !== preset.appearance || card.draft !== draft || card.scheme !== state.scheme) {
        const appearance = draft ? mergeAppearance(preset.appearance, draft) : preset.appearance;
        paintPresetThumbnail(card.preview, appearance, state.scheme);
        card.saved = preset.appearance;
        card.draft = draft;
        card.scheme = state.scheme;
      }
      card.title.textContent = preset.name;
      card.status.hidden = preset.id !== state.active.id;
      card.unsaved.hidden = !draft;
      card.button.setAttribute("aria-pressed", String(preset.id === edited.id));
    }
  }

  const groupButtons = bundledThemeGroups.map(group => {
    const button = element("button", "", group.name);
    button.type = "button";
    button.setAttribute("aria-controls", bundledGallery.id);
    button.addEventListener("click", () => {
      themeGroup = group;
      bundledNotice.hidden = true;
      renderBundledCards();
    });
    return button;
  });
  bundledGroups.append(...groupButtons);

  function renderBundledCards() {
    if (renderedGroup !== themeGroup) {
      renderedGroup = themeGroup;
      for (const [index, button] of groupButtons.entries()) {
        button.setAttribute("aria-pressed", String(bundledThemeGroups[index] === themeGroup));
      }
      bundledGallery.setAttribute("aria-label", `${themeGroup.name} themes`);
      bundledGallery.dataset.collection = themeGroup.id;
      bundledCards = themeGroup.themes.map(theme => {
        const card = createCard(`template-${theme.id}`, () => selectBundledTheme(theme, bundledNotice));
        const wallpaper = bundledWallpaper(theme);
        if (wallpaper) card.preview.querySelector(".wallpaper").style.setProperty("--wallpaper-image", `url("${wallpaper}")`);
        card.title.textContent = theme.name;
        card.status.textContent = "Previewing";
        card.unsaved.hidden = true;
        if (theme.variant) card.button.append(element("span", "preset-card-variant", theme.variant));
        return { ...card, theme, wallpaper };
      });
      bundledGallery.replaceChildren(...bundledCards.map(card => card.button));
    }
    for (const { theme, wallpaper, button, preview, status } of bundledCards) {
      if (!preview.dataset.theme) {
        paintPresetThumbnail(preview, theme.appearance, state.scheme);
        preview.toggleAttribute("data-wallpaper", Boolean(wallpaper));
      }
      const previewing = edited.bundledId === theme.id;
      status.hidden = !previewing;
      button.setAttribute("aria-pressed", String(previewing));
    }
  }

  function openName(action) {
    naming = { type: action, id: edited.id };
    const creating = action === "create";
    name.value = creating ? "" : edited.name;
    nameNotice.hidden = true;
    byId("preset-name-heading").textContent = creating ? "New preset" : "Rename preset";
    byId("preset-name-help").hidden = !creating;
    nameSave.textContent = creating ? "Create preset" : "Rename preset";
    dialog.showModal();
    name.select();
  }

  function resetSwitchForm() {
    previousTime = undefined;
    switchTime.value = "";
    switchPreset.value = edited.bundledId ? library.manualId : edited.id;
    switchSave.textContent = "Add switch";
    switchCancel.hidden = true;
    scheduleNotice.hidden = true;
  }

  function editSwitch(entry) {
    previousTime = entry.time;
    switchTime.value = entry.time;
    switchPreset.value = entry.presetId;
    switchSave.textContent = "Save switch";
    switchCancel.hidden = false;
    scheduleNotice.hidden = true;
    switchTime.focus();
  }

  function renderSwitches() {
    const names = new Map(library.presets.map(preset => [preset.id, preset.name]));
    switchList.replaceChildren(...library.schedule.map(entry => {
      const row = element("li", "preset-switch-row");
      const time = switchLabel(entry.time);
      const actions = element("span", "input-actions");
      const edit = element("button", "icon-button subtle");
      const remove = element("button", "icon-button subtle");
      for (const [button, icon, label] of [[edit, "edit", "Edit"], [remove, "close", "Remove"]]) {
        button.type = "button";
        button.title = `${label} switch at ${time}`;
        button.setAttribute("aria-label", button.title);
        button.append(symbol(icon));
      }
      edit.addEventListener("click", () => editSwitch(entry));
      remove.addEventListener("click", async () => {
        if (await commit({ type: "remove-switch", time: entry.time }, scheduleNotice) && previousTime === entry.time) resetSwitchForm();
      });
      actions.append(edit, remove);
      row.append(element("span", "preset-switch-time", time), element("span", "preset-card-name", names.get(entry.presetId)), actions);
      return row;
    }));
    byId("preset-schedule-empty").hidden = library.schedule.length > 0;
  }

  add.addEventListener("click", () => openName("create"));
  rename.addEventListener("click", () => openName("rename"));
  moveEarlier.addEventListener("click", () => commit({ type: "move", id: edited.id, offset: -1 }));
  moveLater.addEventListener("click", () => commit({ type: "move", id: edited.id, offset: 1 }));
  remove.addEventListener("click", () => {
    if (window.confirm(`Delete “${edited.name}” and its scheduled switches?`)) commit({ type: "delete", id: edited.id });
  });
  nameCancel.addEventListener("click", () => dialog.close());
  byId("preset-name-form").addEventListener("submit", async event => {
    event.preventDefault();
    const creating = naming.type === "create";
    const id = creating ? crypto.randomUUID() : naming.id;
    const action = { type: naming.type, id, sourceId: naming.id, name: name.value };
    nameSave.disabled = nameCancel.disabled = true;
    try {
      if (await commit(action, nameNotice, creating ? id : undefined)) dialog.close();
    } finally {
      nameSave.disabled = nameCancel.disabled = false;
    }
  });
  mode.addEventListener("change", () => commit({ type: "mode", mode: mode.value }, undefined, ""));
  layoutPreset.addEventListener("change", () => editPreset(layoutPreset.value));
  light.addEventListener("change", () => commit({ type: "assign", role: "lightId", id: light.value }));
  dark.addEventListener("change", () => commit({ type: "assign", role: "darkId", id: dark.value }));
  switchCancel.addEventListener("click", resetSwitchForm);
  byId("preset-switch-form").addEventListener("submit", async event => {
    event.preventDefault();
    const action = { type: "schedule", time: switchTime.value, presetId: switchPreset.value, previousTime };
    switchSave.disabled = true;
    try {
      if (await commit(action, scheduleNotice)) resetSwitchForm();
    } finally {
      switchSave.disabled = false;
    }
  });

  return (next, selected, drafts, { saving, loading }) => {
    state = next;
    edited = selected;
    const previewing = Boolean(edited.bundledId);
    const previewId = previewing ? edited.id : undefined;
    bundledControls.disabled = byId("preset-controls").disabled = saving;
    bundledGallery.setAttribute("aria-busy", String(loading));
    add.disabled = saving || previewing;
    rename.disabled = exportPreset.disabled = previewing;
    remove.disabled = previewing || state.library.presets.length === 1;
    const position = state.library.presets.findIndex(preset => preset.id === edited.id);
    moveEarlier.disabled = position <= 0;
    moveLater.disabled = previewing || position === state.library.presets.length - 1;
    renderCards(state, drafts);
    renderBundledCards();
    byId("preset-editing").textContent = `${previewing ? "Previewing" : "Editing"} ${edited.name}`;
    if (library !== state.library || layoutPreviewId !== previewId) {
      setOptions(layoutPreset, state.library, edited.id, previewing ? edited : undefined);
      layoutPreviewId = previewId;
    }
    layoutPreset.value = edited.id;
    layoutPreset.disabled = saving || loading;
    if (library !== state.library) {
      library = state.library;
      setOptions(light, library, library.lightId);
      setOptions(dark, library, library.darkId);
      setOptions(switchPreset, library, switchPreset.value || edited.id);
      renderSwitches();
    }
    mode.value = library.mode;
    light.value = library.lightId;
    dark.value = library.darkId;
    byId("preset-device-controls").hidden = library.mode !== "device";
    byId("preset-schedule-controls").hidden = library.mode !== "schedule";
    byId("preset-switch-help").textContent = library.mode === "manual"
      ? "Click a preset to use it." : "Click a preset to preview and edit it.";
  };
}
