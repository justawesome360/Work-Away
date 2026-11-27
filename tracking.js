export const IDLE_SECONDS = 300;
const MAX_UNOBSERVED_MS = 6 * 60 * 1000;

export function localDay(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function offsetDay(day, offset) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + offset);
  return localDay(date);
}

export function canContinue(previous, browserId, at) {
  return previous?.browserId === browserId
    && at >= previous.checkedAt
    && at - previous.checkedAt <= MAX_UNOBSERVED_MS;
}

export function advance(previous, sample, browserId) {
  const { at, site, status, idleCutoff } = sample;
  const continues = canContinue(previous, browserId, at);
  const previousVisit = continues ? previous.visit : null;
  const end = idleCutoff ?? at;
  const changes = [];

  if (previousVisit && end > previousVisit.end) {
    const lastChangedDay = localDay(end - 1);
    for (let day = localDay(previousVisit.end); day <= lastChangedDay; day = offsetDay(day, 1)) {
      const start = Math.max(previousVisit.start, new Date(`${day}T00:00:00`).getTime());
      const stop = Math.min(end, new Date(`${offsetDay(day, 1)}T00:00:00`).getTime());
      changes.push({ ...previousVisit, day, start, end: stop });
    }
  }

  let visit = null;
  if (status === "tracking") {
    visit = previousVisit?.site === site
      ? { ...previousVisit, end }
      : { id: crypto.randomUUID(), site, start: at, end: at };
  }
  return { state: { browserId, checkedAt: at, status, visit }, changes };
}
