import { localDay, offsetDay } from "./tracking.js";
import { dateLabel, duration, element, timeLabel } from "./view.js";
import { aquariumProgress } from "./widget-model.js";

const pad = number => String(number).padStart(2, "0");

function dashboardLink(label, anchor, popup) {
  const link = element("a", "text-link", label);
  link.href = (popup ? "dashboard.html" : "") + "#" + anchor;
  if (popup) link.target = "_blank";
  return link;
}

export function aquarium(panel, popup) {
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
  const link = dashboardLink("Edit goal", "reporting-settings", popup);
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

export function weekSummary(panel) {
  const total = element("strong", "wa-week-total");
  const estimate = element("span", "wa-estimate");
  const pay = element("strong", "wa-pay");
  panel.append(total, estimate, pay);
  return ({ live, preferences }) => {
    const goal = preferences.weeklyGoal * 60_000;
    total.textContent = duration(live.weekly) + (goal ? " / " + duration(goal) : " this week");
    estimate.textContent = live.forecast || "Set a weekly goal for your finish estimate.";
    pay.hidden = !live.earnings;
    pay.textContent = live.earnings ? "Est. today · " + live.earnings : "";
  };
}

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const monthYear = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const dayInitial = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
const dayNumber = new Intl.NumberFormat();

export function pocketCalendar(panel, popup) {
  const banner = element("div", "wa-date-banner");
  const number = element("strong", "wa-date-number");
  const label = element("time");
  banner.append(number, label);
  const week = element("ol", "wa-date-week");
  week.setAttribute("aria-label", "Current week");
  panel.append(banner, week, dashboardLink("Open calendar", "calendar", popup));
  let last;
  return (data, now) => {
    const today = localDay(now);
    const start = data?.preferences?.totalsWeeks?.weekday ?? 1;
    const weekOffset = (now.getDay() - start + 7) % 7;
    const first = offsetDay(today, -weekOffset);
    const key = today + "/" + first;
    if (last === key) return;
    last = key;
    number.textContent = dayNumber.format(now.getDate());
    label.dateTime = today;
    label.textContent = weekday.format(now) + " · " + monthYear.format(now);
    week.replaceChildren(...Array.from({ length: 7 }, (_, index) => {
      const day = offsetDay(first, index);
      const date = new Date(day + "T12:00:00");
      const item = element("li");
      item.title = dateLabel(day, true);
      if (day === today) item.setAttribute("aria-current", "date");
      const initial = element("span", "", dayInitial.format(date));
      const daylabel = element("strong", "", dayNumber.format(date.getDate()));
      item.append(initial, daylabel);
      return item;
    }));
  };
}

export function breathingBubble(panel) {
  const stage = element("div", "wa-breathing-stage");
  stage.append(element("div", "wa-bubble"));
  stage.setAttribute("aria-hidden", "true");
  const row = element("div", "wa-widget-row");
  const instruction = element("span", "wa-scene-label", "1 minute · 4s in, 6s out");
  instruction.role = "status";
  const action = element("button", "button secondary small", "Start");
  action.type = "button";
  row.append(instruction, action);
  panel.append(stage, row);
  let start;
  function stop(message) {
    start = undefined;
    delete stage.dataset.breath;
    action.textContent = "Start";
    instruction.textContent = message;
  }
  function paint(now) {
    if (start === undefined) return;
    const elapsed = Math.max(0, Number(now) - start);
    if (elapsed >= 60_000) {
      stop("One minute complete");
      return;
    }
    const phase = elapsed % 10_000 < 4_000 ? "in" : "out";
    if (stage.dataset.breath === phase) return;
    stage.dataset.breath = phase;
    instruction.textContent = phase === "in" ? "Breathe in" : "Breathe out";
  }
  action.addEventListener("click", () => {
    if (start !== undefined) {
      stop("1 minute · 4s in, 6s out");
    } else {
      start = Date.now();
      action.textContent = "Stop";
      paint(start);
    }
  });
  return (_, now) => paint(now);
}

const dicePips = [[4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
export function diceTray(panel) {
  const mat = element("div", "wa-dice-mat");
  mat.setAttribute("aria-hidden", "true");
  const dice = Array.from({ length: 2 }, () => {
    const face = element("div", "wa-die");
    const dots = Array.from({ length: 9 }, () => element("i"));
    face.append(...dots);
    mat.append(face);
    return value => dots.forEach((dot, i) => dot.toggleAttribute("data-pip", dicePips[value - 1].includes(i)));
  });
  dice[0](2);
  dice[1](5);
  const row = element("div", "wa-widget-row");
  const result = element("span", "wa-scene-label", "Two six-sided dice");
  result.role = "status";
  const roll = element("button", "button secondary small", "Roll dice");
  roll.type = "button";
  roll.addEventListener("click", () => {
    const values = dice.map(paint => {
      const value = 1 + Math.floor(Math.random() * 6);
      paint(value);
      return value;
    });
    result.textContent = `${values[0]} + ${values[1]} = ${values[0] + values[1]}`;
  });
  row.append(result, roll);
  panel.append(mat, row);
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
