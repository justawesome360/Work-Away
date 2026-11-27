let connection;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function database() {
  if (!connection) {
    const request = indexedDB.open("five-minute-web-timer", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const sessions = db.createObjectStore("sessions", { keyPath: ["day", "id"] });
      sessions.createIndex("byDay", "day");
      db.createObjectStore("tracking");
    };
    connection = requestResult(request).catch(error => {
      connection = null;
      throw error;
    });
  }
  return connection;
}

export async function readTracking() {
  const db = await database();
  const store = db.transaction("tracking").objectStore("tracking");
  return requestResult(store.get("state"));
}

export async function saveTracking({ state, changes }) {
  const db = await database();
  const transaction = db.transaction(["sessions", "tracking"], "readwrite");
  const saved = new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
  const sessions = transaction.objectStore("sessions");
  for (const session of changes) {
    sessions.put(session);
  }
  transaction.objectStore("tracking").put(state, "state");
  await saved;
}

export async function sessionsForDay(day) {
  const db = await database();
  const byDay = db.transaction("sessions").objectStore("sessions").index("byDay");
  const sessions = await requestResult(byDay.getAll(day));
  return sessions.sort((a, b) => a.start - b.start);
}
