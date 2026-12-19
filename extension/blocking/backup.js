import { cycleKey, defaultOptions, MAX_RULES, readBlockingPhoto, readCodeLength, readLock, readOptions, readRule } from "./rules.js";

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const lines = targets => targets.map(target => target.value).join("\n");

function ruleSettings(rule) {
  return {
    id: rule.id, name: rule.name, enabled: rule.enabled, trigger: rule.trigger, blockMinutes: rule.blockMinutes,
    targets: lines(rule.targets), exceptions: lines(rule.exceptions ?? []), message: rule.message, onActive: rule.onActive,
    editLock: rule.editLock, allowIndividualUnlock: rule.allowIndividualUnlock === true, chime: rule.chime ?? "default",
    ...(rule.preBlockLock && { preBlockLock: rule.preBlockLock }),
  };
}

export function makeBlockingBackup(state, photos) {
  return {
    version: 1, options: state.options,
    rules: state.rules.map(rule => ({ ...ruleSettings(rule), photo: photos.get(rule.id) ?? null })),
  };
}

function savedLock(value, at) {
  const lock = readLock(value, undefined, at);
  if (lock.mode !== "timer") return lock;
  if (!Number.isSafeInteger(value.until) || value.until < 0) throw new Error("Invalid editing lock expiry.");
  // Keep the original deadline, including locks that already expired.
  return { ...lock, until: Math.min(lock.until, value.until) };
}

export function readBlockingBackup(file, at) {
  try {
    if (file?.version !== 1 || !file.options || !Array.isArray(file.rules) || file.rules.length > MAX_RULES) {
      throw new Error("Unsupported or incomplete blocking data.");
    }
    const editLock = savedLock(file.options.editLock, at);
    const options = readOptions({ ...file.options, editLock }, {
      ...defaultOptions(), editLock, codeLength: readCodeLength(file.options.codeLength),
    }, at, { restore: true });
    const photos = new Map();
    const rules = file.rules.map(value => {
      if (typeof value?.id !== "string" || !idPattern.test(value.id) || photos.has(value.id)) {
        throw new Error("Invalid or duplicate blocker ID.");
      }
      if (typeof value.enabled !== "boolean" || typeof value.exceptions !== "string" || !Object.hasOwn(value, "photo")) {
        throw new Error("A blocker is missing settings or photo data.");
      }
      const photo = readBlockingPhoto(value.photo);
      photos.set(value.id, photo);
      const editLock = savedLock(value.editLock, at);
      return readRule({ ...value, editLock }, { id: value.id, photoName: photo?.name ?? "", editLock }, at, { restore: true });
    });
    return { options, rules, photos };
  } catch (error) {
    throw new Error("This backup has invalid blocker settings. " + error.message, { cause: error });
  }
}

export function planBlockingRestore(state, backup, currentPhotos) {
  const optionsChanged = JSON.stringify(state.options) !== JSON.stringify(backup.options);
  const rules = new Map(state.rules.map(rule => [rule.id, rule]));
  const changed = [];
  const photos = new Map();
  const reset = new Set();
  for (const rule of backup.rules) {
    const current = rules.get(rule.id);
    const photo = backup.photos.get(rule.id);
    const before = currentPhotos.get(rule.id);
    const photoChanged = photo?.name !== before?.name || photo?.data !== before?.data;
    if (current && !photoChanged && current.photoName === rule.photoName
        && JSON.stringify(ruleSettings(current)) === JSON.stringify(ruleSettings(rule))) continue;
    if (photoChanged) photos.set(rule.id, photo);
    rules.set(rule.id, rule);
    changed.push(rule.id);
    if (!current || cycleKey(current) !== cycleKey(rule)) reset.add(rule.id);
  }
  if (rules.size > MAX_RULES) {
    throw new Error(`This restore would exceed the ${MAX_RULES}-blocker limit. Remove a blocker in Blocking and try again.`);
  }
  if (!optionsChanged && !changed.length) return { next: state, optionsChanged, changed, photos };
  const cycles = { ...state.cycles };
  for (const id of reset) delete cycles[id];
  const last = state.last && { ...state.last, running: state.last.running.filter(id => !reset.has(id)),
    ...(state.last.idle ? { idle: state.last.idle.filter(id => !reset.has(id)) } : {}) };
  const next = { ...state, options: backup.options, rules: [...rules.values()], cycles, last, revision: state.revision + 1 };
  return { next, optionsChanged, changed, photos };
}
