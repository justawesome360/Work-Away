import { finishEstimate } from "./work-goals.js";
import { localDay } from "./tracking.js";
import { totalsWeek } from "./totals-weeks.js";
import { byId, dateLabel, duration, element } from "./view.js";

const finishClock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function progressBar(name, elapsed, target) {
  const bar = element("progress");
  bar.max = target;
  bar.value = Math.min(elapsed, target);
  bar.setAttribute("aria-label", "Goal progress for " + name);
  return bar;
}

function balance(elapsed, target, limit = false) {
  const difference = target - elapsed;
  const time = duration(Math.ceil(Math.abs(difference) / 60_000) * 60_000);
  if (difference > 0) return limit ? `${time} until limit` : `${time} left`;
  if (limit) return difference === 0 ? "Limit reached" : `${time} over limit`;
  return difference <= -60_000 ? `Goal reached · ${duration(-difference)} over` : "Goal reached";
}

function dailyDetail(elapsed, target, status) {
  const label = balance(elapsed, target);
  const estimate = finishEstimate(target - elapsed, status);
  return estimate ? `${label} · Finish around ${finishClock.format(estimate)} if you work straight through` : label;
}

export function renderWorkGoals(progress, status) {
  if (!progress) {
    byId("goals-card").hidden = true;
    byId("goal-progress").replaceChildren();
    return;
  }
  const { dailyGoal, weeklyGoal, goalShortIdle } = status.preferences;
  const goals = [];
  if (dailyGoal) goals.push({ name: "Today", minutes: dailyGoal, elapsed: progress.daily, daily: true });
  if (weeklyGoal) {
    const { from, to } = totalsWeek(localDay(status.observedAt), status.preferences.totalsWeeks);
    const dates = from === to ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(to)}`;
    goals.push({ name: `This week · ${dates}`, minutes: weeklyGoal, elapsed: progress.weekly });
  }
  const includesShortIdle = goalShortIdle && goals.length > 0;
  const basis = includesShortIdle ? "Active + short idle" : "Active work";
  byId("goal-basis").textContent = basis;
  for (const goal of progress.scoped) {
    const period = goal.period === "week" ? "weekly" : "daily";
    goals.push({ ...goal, name: `${goal.name} · ${period} ${goal.limit ? "limit" : "target"}` });
  }
  byId("goal-progress").replaceChildren(...goals.map(({ name, minutes, elapsed, daily, limit, scope }) => {
    const target = minutes * 60_000;
    const item = element("li");
    const line = element("span", "domain-line");
    const title = element("strong", "domain-name", name);
    title.title = name;
    line.append(title, element("span", "duration", `${duration(elapsed, true)} / ${duration(target)}`));
    const detail = daily ? dailyDetail(elapsed, target, status) : balance(elapsed, target, limit);
    const caption = element("span", "goal-caption", scope && includesShortIdle ? `Active only · ${detail}` : detail);
    if (daily) caption.id = "daily-estimate";
    item.toggleAttribute("data-over-limit", Boolean(limit && elapsed >= target));
    item.append(line, progressBar(name, elapsed, target), caption);
    return item;
  }));
  byId("goals-card").hidden = !goals.length;
}

export function renderPopupGoal(data, today) {
  const card = byId("popup-goal");
  const target = data.preferences.dailyGoal * 60_000;
  card.hidden = !today || !target || !data.goals;
  if (card.hidden) return;
  const elapsed = data.goals.daily;
  const line = element("div", "domain-line");
  line.append(element("strong", "", `Daily goal · ${duration(target)}`),
    element("span", "", data.preferences.goalShortIdle ? "Active + short idle" : "Active only"));
  card.replaceChildren(line, progressBar("today", elapsed, target),
    element("span", "goal-caption", dailyDetail(elapsed, target, data)));
}
