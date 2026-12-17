export const MAX_UNLOCK_SECONDS = 604_800;

export function unlockDeadline(seconds, at) {
  if (seconds == null) return 0;
  if (Number.isInteger(seconds) && seconds >= 1 && seconds <= MAX_UNLOCK_SECONDS) return at + seconds * 1000;
  throw new Error("Choose an unlock period from 1 second to 7 days.");
}

const current = (until, at) => until === 0 || until > at;

export function emergencyUnlocked(session, at) {
  return session.unlocked === true && current(session.unlockUntil ?? 0, at);
}

export function individualUnlock(session, rule, at) {
  const until = session.ruleUnlocks?.[rule?.id];
  return rule?.allowIndividualUnlock && current(until, at) ? { until } : null;
}

export function nextUnlockEvent(session, at) {
  const deadlines = Object.values(session.ruleUnlocks ?? {});
  if (session.unlocked) deadlines.push(session.unlockUntil);
  return Math.min(Infinity, ...deadlines.filter(until => until > at));
}
