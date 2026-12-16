import { checkCode, MINUTE } from "./rules.js";

export function codeChangeGate(policy, active, unlocked) {
  if (unlocked) return "immediate";
  if (active) return policy.whileActive ? policy.confirmation : "closed";
  return policy.whenIdle ? "immediate" : "closed";
}

export const needsWait = gate => gate === "wait" || gate === "either";
export const needsCode = gate => gate === "code" || gate === "either";

export function waitUntil(change, policy) {
  return change.since + policy.waitMinutes * MINUTE;
}

export function mayConfirmCodeLength(gate, change, policy, code, at) {
  if (!change) return false;
  if (gate === "immediate") return true;
  return (needsWait(gate) && at >= waitUntil(change, policy)) ||
    (needsCode(gate) && checkCode(change.challenge, { id: change.id, code }, at));
}
