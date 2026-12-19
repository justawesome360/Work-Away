// Image-heavy presets and long histories can exceed the browser's limit for
// one runtime message. Use a dedicated port per backup, in both directions.
const name = "work-and-away-backup";
const actions = new Set([
  "backup", "backup-all", "restore", "restore-backup", "export-settings", "import-settings", "export-blockers", "restore-blockers",
]);
const chunkSize = 1024 * 1024;

export const isBackupAction = type => actions.has(type);

function write(port, value) {
  const json = JSON.stringify(value);
  for (let start = 0; start < json.length;) {
    let end = Math.min(start + chunkSize, json.length);
    // Never split a Unicode surrogate pair across messages.
    const last = json.charCodeAt(end - 1);
    if (end < json.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    port.postMessage(json.slice(start, end));
    start = end;
  }
  port.postMessage(null);
}

function read(port) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    port.onDisconnect.addListener(() => {
      reject(new Error(chrome.runtime.lastError?.message || "Backup transfer interrupted. Check your data before retrying."));
    });
    function receive(chunk) {
      if (typeof chunk === "string") {
        chunks.push(chunk);
        return;
      }
      port.onMessage.removeListener(receive);
      try {
        if (chunk !== null) throw new Error();
        resolve(JSON.parse(chunks.join("")));
      } catch {
        reject(new Error("Couldn’t read the backup transfer."));
      } finally {
        chunks.length = 0;
      }
    }
    port.onMessage.addListener(receive);
  });
}

export async function transferBackup(request) {
  const port = chrome.runtime.connect({ name });
  try {
    write(port, request);
    return await read(port);
  } finally {
    port.disconnect();
  }
}

export function bindBackupTransfers(handleMessage) {
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== name || port.sender?.id !== chrome.runtime.id) return;
    read(port).then(message => {
      if (!isBackupAction(message?.type)) throw new Error("Unknown backup action.");
      return handleMessage(message);
    }).then(
      result => write(port, { ok: true, ...result }),
      error => write(port, { ok: false, error: error.message || "Couldn’t transfer the backup." }),
    ).catch(() => port.disconnect());
  });
}
