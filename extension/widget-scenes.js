import { duration, element, timeLabel } from "./view.js";
import { aquariumProgress } from "./widget-model.js";

const pad = number => String(number).padStart(2, "0");

export function aquarium(panel) {
  const tank = element("div", "wa-reef");
  tank.setAttribute("aria-hidden", "true");
  const school = [0, 168, 316, 44, 231, 343, 107, 193, 0].map((hue, i) => {
    const swim = element("div", "wa-swimmer");
    const fish = element("img");
    fish.alt = "";
    fish.src = "widget-fish.svg";
    fish.style.filter = "hue-rotate(" + hue + "deg)";
    swim.style.top = (32 + i * 19 % 51) + "%";
    swim.style.width = (i ? 6 + i * 3 % 7 : 15) + "%";
    swim.style.animationDuration = (21 + i * 5 % 14) + "s";
    swim.style.animationDelay = -(5 + i * 7 % 21) + "s";
    swim.style.left = (14 + (i + 2) * 19 % 73) + "%";
    fish.style.animationDelay = -i + "s";
    swim.append(fish);
    tank.append(swim);
    return swim;
  });
  for (let i = 0; i < 16; i++) {
    const bubble = element("span");
    bubble.style.left = (3 + i * 37 % 95) + "%";
    bubble.style.width = (4 + i * 7 % 15) + "px";
    bubble.style.animationDelay = -(i % 7) + "s";
    bubble.style.animationDuration = (5 + i % 4) + "s";
    tank.append(bubble);
  }
  const label = element("span", "wa-tank-label");
  const link = element("a", "text-link", "Edit goal");
  link.href = "#reporting-settings";
  const line = element("div", "wa-board-row");
  line.append(label, link);
  panel.append(tank, line);
  return data => {
    const { target, count } = aquariumProgress(data);
    school.forEach((swim, i) => { swim.hidden = i >= count; });
    label.textContent = target
      ? duration(data.live.today) + " of " + duration(target) + " · " + (count === 9 ? "Goal reached" : count + " of 9 fish")
      : count + " of 9 fish · One more per hour";
  };
}

export function analogClock(panel) {
  const face = element("div", "wa-dial");
  face.setAttribute("aria-hidden", "true");
  for (let hour = 1; hour <= 12; hour++) {
    const number = element("span", "", hour);
    number.style.left = (50 + 39 * Math.sin(hour * Math.PI / 6)) + "%";
    number.style.top = (50 - 39 * Math.cos(hour * Math.PI / 6)) + "%";
    face.append(number);
  }
  const hands = ["hour", "minute", "second"].map(name => element("i", "wa-hand wa-" + name));
  face.append(...hands);
  const label = element("time", "wa-clock-label");
  panel.append(face, label);
  return (_, now) => {
    const seconds = now.getSeconds();
    const minutes = now.getMinutes() + seconds / 60;
    const hours = now.getHours() + minutes / 60;
    hands[0].style.rotate = hours * 30 + "deg";
    hands[1].style.rotate = minutes * 6 + "deg";
    hands[2].style.rotate = seconds * 6 + "deg";
    label.dateTime = now.toISOString();
    label.textContent = timeLabel(now);
  };
}

const segments = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];
export function digitalClock(panel) {
  const lcd = element("div", "wa-lcd");
  lcd.setAttribute("aria-hidden", "true");
  const digits = Array.from({ length: 6 }, (_, i) => {
    if (i === 2 || i === 4) lcd.append(element("i", "wa-separator"));
    const digit = element("span");
    for (const segment of "abcdefg") digit.append(element("i", segment));
    lcd.append(digit);
    return digit;
  });
  const caption = element("span", "wa-clock-label");
  const accessible = element("span", "sr-only");
  panel.append(lcd, accessible, caption);
  return ({ live, preferences }) => {
    const seconds = Math.floor(live.today / 1000);
    const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join("");
    digits.forEach((digit, i) => {
      if (digit.dataset.value === time[i]) return;
      digit.dataset.value = time[i];
      for (const segment of digit.children) {
        segment.classList.toggle("lit", segments[time[i]].includes(segment.className[0]));
      }
    });
    accessible.textContent = duration(live.today, true);
    caption.textContent = preferences.goalShortIdle ? "Active + short idle today" : "Active work today";
  };
}

export function spectrum(panel) {
  const equalizer = element("div", "wa-spectrum");
  equalizer.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 32; i++) {
    const sound = element("i");
    sound.style.animationDelay = -(i * 0.32) + "s";
    sound.style.animationDuration = (1.2 + i % 5 * .23) + "s";
    sound.style.height = (25 + 62 * Math.abs(Math.cos(i / 5))) + "%";
    equalizer.append(sound);
  }
  const label = element("span", "wa-clock-label");
  panel.append(equalizer, label);
  return ({ status, focus, preferences, personal }) => {
    const focusing = focus?.phase === "work" && focus.end > Date.now();
    const active = !preferences.paused && !personal && (status === "tracking" || status === "offline-work"
      || status === "browser-page" && focus?.phase !== "break" || focusing);
    equalizer.classList.toggle("wa-playing", active);
    label.textContent = !active ? "Paused" : focusing ? "Playing · Focus session"
      : status === "browser-page" ? "Playing · Ambient" : "Playing · Work in progress";
  };
}

// Local time drives the sun, moon and sky even when decorative motion is off.
export function liveSky() {
  const sky = element("div", "wa-sky");
  sky.setAttribute("aria-hidden", "true");
  sky.hidden = true;
  sky.append(element("div", "wa-stars"), element("div", "wa-orb"), element("div", "wa-clouds"),
    element("div", "wa-peaks"), element("div", "wa-shore"));
  document.querySelector("body > .background-glass").before(sky);
  let lastMinute;
  return (settings, now) => {
    sky.hidden = !settings.wallpaper;
    if (sky.hidden) return;
    sky.dataset.view = settings.wallpaper;
    sky.classList.toggle("wa-still", !settings.motion);
    const minute = now.getHours() * 60 + now.getMinutes();
    if (minute === lastMinute) return;
    lastMinute = minute;
    const hour = minute / 60;
    const elevation = Math.sin((hour - 6) * Math.PI / 12);
    const daylight = Math.max(0, Math.min(1, .5 + elevation * 1.45));
    sky.style.setProperty("--day", daylight * 100 + "%");
    sky.style.setProperty("--dusk", (1 - Math.abs(daylight - .5) * 2) * 100 + "%");
    sky.style.setProperty("--sun-x", (10 + ((hour + 6) % 12) / 12 * 80) + "%");
    sky.style.setProperty("--sun-y", (74 - 56 * Math.abs(elevation)) + "%");
    sky.classList.toggle("wa-night", elevation < 0);
  };
}
