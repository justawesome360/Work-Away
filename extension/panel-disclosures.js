import { byId, element } from "./view.js";

function makePanel(card, updateActions) {
  const header = card.querySelector(":scope > .card-header");
  const heading = header.querySelector("h2");
  const content = element("div", "disclosure-content");
  content.id = card.id + "-content";
  const toggle = element("button", "panel-disclosure");
  toggle.type = "button";
  toggle.setAttribute("aria-controls", content.id);
  const label = element("span", "panel-disclosure-label");
  label.append(...heading.childNodes);
  const icon = header.querySelector(".metric-icon");
  if (icon) toggle.append(icon);
  const chevron = element("span", "panel-disclosure-chevron");
  chevron.ariaHidden = "true";
  toggle.append(label, chevron);
  heading.append(toggle);
  header.classList.add("disclosure-header");

  const actions = [...header.children].filter(child => !child.contains(heading));
  if (actions.length) {
    const row = element("div", "input-actions disclosure-card-actions");
    row.append(...actions);
    content.append(row);
  }
  content.append(...[...card.children].filter(child => child !== header));
  card.append(content);

  function set(open) {
    content.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }
  toggle.addEventListener("click", () => {
    set(content.hidden);
    updateActions();
  });
  set(false);
  return { toggle, set, get expanded() { return !content.hidden; } };
}

export function bindPanelDisclosures(pages) {
  const actions = byId("panel-disclosure-actions");
  const headerActions = actions.parentElement;
  const presetActions = byId("preset-save-actions");
  const expand = byId("expand-panels");
  const collapse = byId("collapse-panels");
  const pageCards = new Map();
  const panels = new Map();
  let visible = [];

  function updateActions() {
    actions.hidden = !visible.length;
    expand.disabled = visible.every(panel => panel.expanded);
    collapse.disabled = visible.every(panel => !panel.expanded);
  }
  for (const page of ["settings", "appearance", "layout"]) {
    const cards = [...pages[page].querySelectorAll(":scope > .settings-card[data-page-section]")];
    pageCards.set(page, cards.map(card => {
      const panel = makePanel(card, updateActions);
      panels.set(card, panel);
      return panel;
    }));
  }
  function setAll(open) {
    for (const panel of visible) panel.set(open);
    updateActions();
    (open ? collapse : expand).focus();
  }
  expand.addEventListener("click", () => setAll(true));
  collapse.addEventListener("click", () => setAll(false));
  return {
    show(page) {
      const next = pageCards.get(page) ?? [];
      if (next !== visible) {
        for (const panel of visible) panel.set(false);
        visible = next;
      }
      const destination = page === "appearance" ? presetActions : headerActions;
      if (actions.parentElement !== destination) destination.prepend(actions);
      updateActions();
    },
    expand(card) {
      const panel = panels.get(card);
      if (!panel) return;
      panel.set(true);
      updateActions();
      return panel.toggle;
    },
  };
}
