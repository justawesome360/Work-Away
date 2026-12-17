import { bindLayoutOptions } from "./appearance-options.js";
import { currentAppearance } from "./appearance-settings.js";
import { updateDraft } from "./customization.js";
import { changeLayout } from "./history.js";
import { activeLayout } from "./layout-presets.js";
import { paintLayout, watchLayouts } from "./layout-runtime.js";
import { byId, deviceTheme } from "./view.js";

export function bindLayoutSettings(onLayout) {
  const bar = byId("layout-save-bar");
  const picker = byId("layout-active");
  const create = byId("layout-add");
  const rename = byId("layout-rename");
  const remove = byId("layout-delete");
  const save = byId("layout-save");
  const discard = byId("layout-discard");
  const status = byId("layout-save-status");
  const notice = byId("layout-notice");
  const dialog = byId("layout-name-dialog");
  const name = byId("layout-name");
  const nameSave = byId("layout-name-save");
  const nameCancel = byId("layout-name-cancel");
  const nameNotice = byId("layout-name-notice");
  const fields = document.querySelectorAll("[data-layout-controls]");
  const drafts = new Map();
  let library;
  let optionsKey;
  let naming;
  let open = false;
  let saving = false;
  let imageLoad;
  let pending = Promise.resolve();

  function confirmUnsaved(event) {
    event.preventDefault();
  }

  function showError(error, target = notice) {
    target.textContent = error.message || "Couldn’t save the layout.";
    target.hidden = false;
  }

  function render() {
    if (drafts.size || imageLoad) window.addEventListener("beforeunload", confirmUnsaved);
    else window.removeEventListener("beforeunload", confirmUnsaved);
    if (!open || !library) return;
    const preset = activeLayout(library);
    const draft = drafts.get(preset.id);
    const busy = saving || Boolean(imageLoad);
    const options = library.presets.map(({ id, name }) => [name, id]);
    const key = JSON.stringify(options);
    if (key !== optionsKey) {
      picker.replaceChildren(...options.map(([name, id]) => new Option(name, id)));
      optionsKey = key;
    }
    picker.value = preset.id;
    byId("layout-editing").textContent = `Editing ${preset.name}`;
    status.textContent = saving ? "Saving…" : imageLoad ? "Preparing image…" : draft ? "Unsaved changes" : "Saved";
    picker.disabled = create.disabled = rename.disabled = busy;
    remove.disabled = busy || options.length === 1;
    save.disabled = discard.disabled = busy || !draft;
    for (const field of fields) field.disabled = busy;
    renderOptions({ ...preset.layout, ...draft }, currentAppearance());
  }

  function stage(patch, id = library.activeId) {
    const preset = library.presets.find(item => item.id === id);
    if (!preset) return;
    const draft = updateDraft(drafts.get(id), preset.layout, patch);
    if (Object.keys(draft).length) drafts.set(id, draft);
    else drafts.delete(id);
    notice.hidden = true;
    render();
  }

  async function prepare(operation) {
    const id = library.activeId;
    const job = {};
    imageLoad = job;
    render();
    try {
      const patch = await operation();
      if (imageLoad === job) stage(patch, id);
    } finally {
      if (imageLoad === job) {
        imageLoad = undefined;
        render();
      }
    }
  }

  function enqueue(operation) {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }

  async function commit(action, onSaved, target = notice) {
    saving = true;
    target.hidden = notice.hidden = true;
    render();
    try {
      await enqueue(async () => {
        await changeLayout(action, deviceTheme());
        onSaved?.();
        await refresh();
      });
    } catch (error) {
      showError(error, target);
    } finally {
      saving = false;
      render();
    }
  }

  function openName(type) {
    const preset = activeLayout(library);
    naming = { type, id: preset.id };
    const creating = type === "create";
    name.value = creating ? "" : preset.name;
    nameNotice.hidden = true;
    byId("layout-name-heading").textContent = creating ? "New layout" : "Rename layout";
    byId("layout-name-help").hidden = !creating;
    nameSave.textContent = creating ? "Create layout" : "Rename layout";
    dialog.showModal();
    name.select();
  }

  picker.addEventListener("change", () => commit({ type: "select", id: picker.value }));
  create.addEventListener("click", () => openName("create"));
  rename.addEventListener("click", () => openName("rename"));
  remove.addEventListener("click", () => {
    const preset = activeLayout(library);
    if (window.confirm(`Delete “${preset.name}”?`)) commit({ type: "delete", id: preset.id });
  });
  save.addEventListener("click", () => {
    const id = library.activeId;
    commit({ type: "update", id, patch: drafts.get(id) }, () => drafts.delete(id));
  });
  discard.addEventListener("click", () => {
    drafts.delete(library.activeId);
    notice.hidden = true;
    render();
  });
  nameCancel.addEventListener("click", () => dialog.close());
  byId("layout-name-form").addEventListener("submit", async event => {
    event.preventDefault();
    const action = { ...naming, name: name.value };
    if (action.type === "create") action.newId = crypto.randomUUID();
    nameSave.disabled = nameCancel.disabled = true;
    try {
      await commit(action, () => dialog.close(), nameNotice);
    } finally {
      nameSave.disabled = nameCancel.disabled = false;
    }
  });

  document.addEventListener("appearance-painted", render);
  const renderOptions = bindLayoutOptions(stage, prepare);
  const refresh = watchLayouts(next => {
    library = next;
    for (const id of drafts.keys()) {
      if (!library.presets.some(preset => preset.id === id)) drafts.delete(id);
    }
    const preset = activeLayout(library);
    paintLayout(preset.layout);
    onLayout(preset);
    render();
  }, error => showError(error));

  return {
    placeWidget(widget, surface, added) {
      const id = library.activeId;
      return enqueue(async () => {
        await changeLayout({ type: "place-widget", id, widget, surface, added }, deviceTheme());
        await refresh();
      });
    },
    show(page) {
      open = page === "layout";
      bar.hidden = !open;
      render();
    },
    afterSaves(operation, reload = false) {
      return enqueue(async () => {
        const response = await operation();
        if (reload) {
          drafts.clear();
          imageLoad = undefined;
          await refresh();
        }
        return response;
      });
    },
  };
}
