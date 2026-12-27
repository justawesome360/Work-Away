export const defaultPrivacyConfirmation = { enabled: true, length: 12, seconds: 5, holds: 2 };

const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

export function readPrivacyConfirmation(value, strict = false) {
  const config = value ?? {};
  const length = integer(config.length, 4, 50);
  const seconds = integer(config.seconds, 1, 60);
  const holds = integer(config.holds, 0, 5);
  if (strict && (!length || !seconds || !holds || typeof config.enabled !== "boolean")) {
    throw new Error("Choose 4 to 50 letters, 1 to 60 seconds, and 0 to 5 holds.");
  }
  return {
    enabled: config.enabled !== false,
    length: length ? config.length : defaultPrivacyConfirmation.length,
    seconds: seconds ? config.seconds : defaultPrivacyConfirmation.seconds,
    holds: holds ? config.holds : defaultPrivacyConfirmation.holds,
  };
}
