import { matchesHost } from "./organize.js";

let selected = [];
let identity = "[]";
const imageURLs = new Map();

export function paintSiteIcon(mark, site) {
  const icon = selected.find(item => matchesHost(site, item.site));
  if (!icon?.image) {
    mark.textContent = icon?.emoji || site.replace(/^www\./, "").slice(0, 1).toUpperCase();
    return;
  }
  const img = document.createElement("img");
  img.src = imageURLs.get(icon.image.id);
  img.alt = "";
  mark.replaceChildren(img);
}

export function applySiteIcons(icons) {
  const next = JSON.stringify(icons.map(item => [item.site, item.emoji, item.image?.id]));
  if (identity === next) return;
  identity = next;
  selected = [...icons].sort((a, b) => b.site.length - a.site.length);
  const current = new Set(icons.flatMap(icon => icon.image ? [icon.image.id] : []));
  for (const [id, url] of imageURLs) {
    if (current.has(id)) continue;
    URL.revokeObjectURL(url);
    imageURLs.delete(id);
  }
  for (const { image } of icons) {
    if (image && !imageURLs.has(image.id)) imageURLs.set(image.id, URL.createObjectURL(image.image));
  }
  for (const mark of document.querySelectorAll(".site-mark[data-site]")) paintSiteIcon(mark, mark.dataset.site);
}
