export const MAX_ALERT_SECONDS = 86_400;
export const NOTICE_LOOKAHEAD = 60_000;
export const CHIME_INTERVAL = 2400;
export const DEFAULT_CHIME_VOLUME = 100;
export const MAX_CHIME_VOLUME = 500;

export const chimeNames = {
  glass: "Glass bell", droplets: "Water droplets", digital: "Digital ping", wood: "Wood taps",
  sunrise: "Sunrise", sparkle: "Sparkle", chord: "Soft chord", chimes: "Wind chimes",
  retro: "Retro arcade", dusk: "Dusk",
};

const corners = ["top-left", "top-right", "bottom-left", "bottom-right"];

export const defaultNotice = () => ({
  warning: false, warningSeconds: 30, countdown: false, countdownSeconds: 10,
  presentation: "corner", corner: "bottom-right", dismissal: "button", dismissSeconds: 5, syncAppearance: true,
});

export const defaultChime = () => ({
  enabled: false, sound: "glass", volume: DEFAULT_CHIME_VOLUME, repeat: "count", count: 1, seconds: 10,
  showNotice: true, dismissal: "button", dismissSeconds: 10,
});

function positive(value, max, label) {
  if (Number.isInteger(value) && value >= 1 && value <= max) return value;
  throw new Error(`Enter a whole number from 1 to ${max} for ${label}.`);
}

export function readNotice(value, previous, restore = false) {
  if (!value) return previous;
  const warning = value.warning === true;
  const countdown = value.countdown === true;
  const automatic = value.dismissal === "automatic";
  return {
    warning, warningSeconds: warning || restore ? positive(value.warningSeconds, MAX_ALERT_SECONDS, "the warning lead in seconds") : previous.warningSeconds,
    countdown, countdownSeconds: countdown || restore ? positive(value.countdownSeconds, MAX_ALERT_SECONDS, "the countdown lead in seconds") : previous.countdownSeconds,
    presentation: value.presentation === "modal" ? "modal" : "corner",
    corner: corners.includes(value.corner) ? value.corner : previous.corner,
    dismissal: automatic ? "automatic" : "button",
    dismissSeconds: automatic || restore ? positive(value.dismissSeconds, MAX_ALERT_SECONDS, "the dismissal delay in seconds") : previous.dismissSeconds,
    syncAppearance: value.syncAppearance === true,
  };
}

export function readChime(value, previous, restore = false) {
  if (!value) return previous;
  if (!Object.hasOwn(chimeNames, value.sound)) throw new Error("Choose a chime sound.");
  if (!["count", "duration", "until-dismissed"].includes(value.repeat)) throw new Error("Choose how the chime repeats.");
  const volume = value.volume ?? previous.volume ?? DEFAULT_CHIME_VOLUME;
  if (!Number.isInteger(volume) || volume < 0 || volume > MAX_CHIME_VOLUME) {
    throw new Error(`Set the chime volume from 0 to ${MAX_CHIME_VOLUME} percent.`);
  }
  const showNotice = value.showNotice ?? previous.showNotice;
  const automatic = (value.dismissal ?? previous.dismissal) === "automatic";
  return {
    enabled: value.enabled === true, sound: value.sound, volume, repeat: value.repeat,
    count: value.repeat === "count" || restore ? positive(value.count, 100, "the number of chimes") : previous.count,
    seconds: value.repeat === "duration" || restore ? positive(value.seconds, MAX_ALERT_SECONDS, "the chime duration in seconds") : previous.seconds,
    showNotice: showNotice === true, dismissal: automatic ? "automatic" : "button",
    dismissSeconds: (showNotice && automatic) || restore
      ? positive(value.dismissSeconds ?? previous.dismissSeconds, MAX_ALERT_SECONDS, "the chime pop-up duration") : previous.dismissSeconds,
  };
}

export function completionChime(rules, options, at) {
  const { sound, volume = DEFAULT_CHIME_VOLUME, count, repeat, seconds } = options;
  if (!rules.length || (volume === 0 && !options.showNotice)) return null;
  const audioEnd = repeat === "until-dismissed" ? 0 : at + (repeat === "duration" ? seconds * 1000 : count * CHIME_INTERVAL);
  const dismissAt = options.showNotice && options.dismissal === "automatic" ? at + options.dismissSeconds * 1000 : 0;
  const until = volume === 0 ? 0 : dismissAt ? Math.min(audioEnd || Infinity, dismissAt) : audioEnd;
  const name = rules[0].name + (rules.length > 1 ? " + " + (rules.length - 1) + " more" : "");
  return { id: crypto.randomUUID(), name, sound, volume, started: at, until,
    ...(options.showNotice ? { notice: { ruleIds: rules.map(rule => rule.id), dismissAt } } : {}) };
}

export function currentChime(job, at) {
  if (!job || job.notice?.dismissAt && job.notice.dismissAt <= at) return null;
  if (!job.notice && job.until && job.until <= at) return null;
  return job;
}
