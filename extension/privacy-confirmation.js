const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const lifetime = 10 * 60_000;

function letters(length) {
  return [...crypto.getRandomValues(new Uint8Array(length))].map(byte => alphabet[byte % alphabet.length]).join("");
}

export function privacyConfirmations() {
  const requests = new Map();

  function begin(config, purpose, data) {
    const now = Date.now();
    for (const [id, request] of requests) if (request.expires <= now) requests.delete(id);
    const id = crypto.randomUUID();
    const code = config.enabled || purpose === "settings" ? letters(config.length) : "";
    const holds = purpose === "cleanup" && config.enabled ? config.holds : 0;
    requests.set(id, { purpose, data, code, config: JSON.stringify(config), holds, seconds: config.seconds,
      passed: !code, step: 0, started: null, expires: now + lifetime });
    return { id, code, holds, seconds: config.seconds };
  }

  function get(id, config, purpose) {
    const request = requests.get(id);
    if (!request || request.expires <= Date.now() || request.config !== JSON.stringify(config)
        || (purpose && request.purpose !== purpose)) {
      throw new Error("This confirmation expired or its settings changed. Open it again.");
    }
    return request;
  }

  function respond(message, config) {
    const request = get(message.id, config);
    if (message.action === "code") {
      if (typeof message.code !== "string" || message.code.trim().toUpperCase() !== request.code) {
        throw new Error("Enter the letters shown in the confirmation.");
      }
      request.passed = true;
    } else {
      if (!request.passed || request.step >= request.holds || message.step !== request.step) {
        throw new Error("Complete the current confirmation step.");
      }
      if (message.action === "start") request.started = Date.now();
      else if (message.action === "cancel") request.started = null;
      else if (message.action === "finish") {
        if (request.started === null || Date.now() - request.started < request.seconds * 1000) {
          throw new Error("Hold the button for the full time.");
        }
        request.started = null;
        request.step++;
      } else throw new Error("Choose a confirmation action.");
    }
    return { step: request.step, ready: request.passed && request.step === request.holds };
  }

  function consume(id, config, purpose) {
    const request = get(id, config, purpose);
    if (!request.passed || request.step !== request.holds) throw new Error("Complete the confirmation first.");
    requests.delete(id);
    return request.data;
  }

  return { begin, respond, consume };
}
