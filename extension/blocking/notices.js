import { blocksFor } from "./engine.js";
import { matchesRule, MINUTE, webUrl } from "./rules.js";

export function upcomingBlock({ rule, mode, used, next }, state, at) {
  const { kind, minutes } = rule.trigger;
  if (kind === "time" && mode === "ready") {
    return { kind, name: rule.name, remaining: minutes * MINUTE - used,
      running: state.last?.running.includes(rule.id) === true };
  }
  if (kind === "schedule" && mode === "waiting" && next > at) {
    return { kind, name: rule.name, remaining: next - at, running: true };
  }
}

export function chimeNotice(job, statuses, allowed, tab, settings) {
  const url = tab?.incognito ? null : webUrl(tab?.url);
  if (!job?.notice || !url || blocksFor(url, statuses, allowed).length) return null;
  const { ruleIds, dismissAt } = job.notice;
  if (!statuses.some(({ rule }) => allowed.has(rule.id) && ruleIds.includes(rule.id) && matchesRule(rule, url))) return null;
  return { key: job.id, kind: "chime", name: job.name, presentation: "corner", corner: settings.corner,
    dismissal: dismissAt ? "automatic" : "button", dismissAt, syncAppearance: settings.syncAppearance };
}

export function planNotice(state, statuses, allowed, tab, dismissed, at) {
  const settings = state.options.notice;
  const url = tab?.incognito ? null : webUrl(tab?.url);
  if ((!settings.warning && !settings.countdown) || !url || blocksFor(url, statuses, allowed).length) return null;
  const candidates = [];
  let nextAt = Infinity;
  for (const status of statuses) {
    const { rule, mode, launches } = status;
    if (!allowed.has(rule.id) || !matchesRule(rule, url)) continue;
    const cycle = state.cycles[rule.id];
    const upcoming = upcomingBlock(status, state, at);
    let deadline, occurrence, warningAt, countdownAt;
    if (upcoming?.running && upcoming.remaining > 0) {
      deadline = at + upcoming.remaining;
      nextAt = Math.min(nextAt, deadline);
      occurrence = cycle?.started ?? deadline;
      warningAt = settings.warning ? deadline - settings.warningSeconds * 1000 : Infinity;
      countdownAt = settings.countdown ? deadline - settings.countdownSeconds * 1000 : Infinity;
    } else if (settings.warning && mode === "ready" && rule.trigger.kind === "launches" &&
               launches > 0 && launches === rule.trigger.count - 1) {
      occurrence = cycle.launches.at(-1);
      deadline = cycle.launches[0] + rule.trigger.minutes * MINUTE;
      warningAt = occurrence;
      countdownAt = Infinity;
    } else continue;
    const keys = [];
    let warning = false;
    let countdown = false;
    for (const [kind, start] of [["warning", warningAt], ["countdown", countdownAt]]) {
      const key = `${rule.id}/${occurrence}/${kind}`;
      if (dismissed.includes(key)) continue;
      if (start > at) {
        nextAt = Math.min(nextAt, start);
      } else {
        keys.push(key);
        if (kind === "warning") warning = true;
        else countdown = true;
      }
    }
    if (keys.length) {
      candidates.push({ key: keys.join("+"), keys, name: rule.name, kind: rule.trigger.kind, deadline, warning, countdown,
        presentation: settings.presentation, corner: settings.corner, dismissal: settings.dismissal,
        dismissSeconds: settings.dismissSeconds, syncAppearance: settings.syncAppearance });
      nextAt = Math.min(nextAt, deadline);
    }
  }
  candidates.sort((a, b) => a.deadline - b.deadline);
  return Number.isFinite(nextAt) ? { notice: candidates[0] ?? null, nextAt } : null;
}
