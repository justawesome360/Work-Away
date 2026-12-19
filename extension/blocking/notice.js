import { paintAppearance } from "../appearance.js";
import { watchAppearance } from "../appearance-runtime.js";
import { byId, duration, send, setTheme } from "../view.js";

const { plan } = await send("blocking-advance").catch(() => ({}));
const notice = plan?.notice;
if (notice) {
  const main = document.querySelector("main");
  const ended = notice.kind === "chime";
  byId("notice-heading").textContent = ended ? "Block ended" : notice.warning ? "Website block approaching" : "Block countdown";
  byId("notice-name").textContent = notice.name;
  const message = byId("notice-message");
  message.hidden = !ended && !notice.warning;
  message.textContent = ended ? "This page is available again." : notice.kind === "launches"
    ? "The next launch will start this block." : "Save your work before this site is blocked.";
  const counter = byId("notice-countdown");
  counter.hidden = !notice.countdown;
  function clock() {
    const left = Math.max(0, Math.ceil((notice.deadline - Date.now()) / 1000) * 1000);
    counter.textContent = "Blocks in " + duration(left, true);
  }
  if (notice.countdown) {
    clock();
    setInterval(clock, 500);
  }
  main.hidden = false;
  function measure() {
    parent.postMessage({ type: "work-and-away-notice-ready", key: notice.key,
      height: Math.ceil(main.getBoundingClientRect().height + 16) }, "*");
  }
  new ResizeObserver(measure).observe(main);
  measure();
  byId("notice-dismiss").addEventListener("click", () => {
    parent.postMessage({ type: "work-and-away-notice-dismiss", key: notice.key }, "*");
  });
  if (notice.syncAppearance) {
    watchAppearance(({ active }) => {
      setTheme(paintAppearance({ ...active.appearance, popupSync: true }).theme);
    }, error => console.warn("Couldn’t load advance notice appearance", error));
  }
}
