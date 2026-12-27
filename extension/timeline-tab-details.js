import { dateLabel, duration, element, rangeLabel, symbol, timeLabel } from "./view.js";
import { elapsedOf, hasTimes } from "./tracking.js";

function positionDetails(popup, trigger) {
  const margin = 8;
  const gap = 6;
  const anchor = trigger.getBoundingClientRect();
  const { width, height } = popup.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const below = anchor.bottom + gap;
  const top = below + height <= clientHeight - margin ? below : anchor.top - gap - height;
  popup.style.top = `${Math.max(margin, top)}px`;
  popup.style.left = `${Math.max(margin, Math.min(anchor.left, clientWidth - width - margin))}px`;
}

export function tabDetails(row, activity, category) {
  const wrapper = element("div");
  const trigger = element("button", "tab-title", row.tabTitle);
  trigger.type = "button";

  const popup = element("div", "tab-details");
  popup.popover = "auto";
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", "Tab details");
  trigger.popoverTargetElement = popup;
  trigger.setAttribute("aria-haspopup", "dialog");

  const heading = element("div", "tab-details-heading");
  const close = element("button", "icon-button subtle");
  close.type = "button";
  close.popoverTargetElement = popup;
  close.popoverTargetAction = "hide";
  close.setAttribute("aria-label", "Close tab details");
  close.append(symbol("close"));
  heading.append(element("strong", "", row.tabTitle), close);

  const stats = element("dl", "tab-details-stats");
  const fields = [
    ["Website", row.site],
    ["Activity", activity],
    ["Date", row.through ? rangeLabel(row.day, row.through) : dateLabel(row.day)],
    ["Time", hasTimes(row) ? `${timeLabel(row.start)} – ${timeLabel(row.end)}` : "No time log present"],
    ["Duration", duration(elapsedOf(row), true)],
  ];
  if (category) fields.push(["Category", category]);
  for (const [name, value] of fields) {
    stats.append(element("dt", "", name), element("dd", "", value));
  }
  popup.append(heading, stats);
  wrapper.append(trigger, popup);

  let hoverTimer;
  function show() {
    if (!popup.matches(":popover-open")) popup.showPopover();
    positionDetails(popup, trigger);
  }

  trigger.addEventListener("pointerenter", event => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      const pinned = document.querySelector(".tab-details[data-pinned]:popover-open");
      if (trigger.isConnected && trigger.matches(":hover") && !pinned) show();
    }, 180);
  });

  function closePreview() {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (popup.matches(":popover-open") && !popup.hasAttribute("data-pinned")
        && !trigger.matches(":hover") && !popup.matches(":hover")) popup.hidePopover();
    }, 160);
  }

  trigger.addEventListener("pointerleave", closePreview);
  popup.addEventListener("pointerleave", closePreview);
  trigger.addEventListener("click", event => {
    event.preventDefault();
    clearTimeout(hoverTimer);
    if (popup.hasAttribute("data-pinned")) {
      popup.hidePopover();
      return;
    }
    show();
    popup.dataset.pinned = "";
    close.focus({ preventScroll: true });
  });
  popup.addEventListener("beforetoggle", event => {
    if (event.newState === "closed") delete popup.dataset.pinned;
  });
  return wrapper;
}
