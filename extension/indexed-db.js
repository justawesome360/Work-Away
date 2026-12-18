export function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error ?? new Error("The browser canceled the storage operation."));
  });
}

export function databaseTransactions(name, version, upgrade) {
  let connection;

  function forget(open) {
    if (connection === open) connection = undefined;
  }

  function connect() {
    if (connection) return connection;
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = event => upgrade(request.result, event.oldVersion);
    const open = requestResult(request).then(database => {
      database.addEventListener("close", () => forget(open));
      database.addEventListener("versionchange", () => {
        forget(open);
        database.close();
      });
      return database;
    }, error => {
      forget(open);
      throw error;
    });
    connection = open;
    return open;
  }

  return async function startTransaction(stores, mode = "readonly") {
    let retried = false;
    for (;;) {
      const open = connect();
      const database = await open;
      try {
        return database.transaction(stores, mode);
      } catch (error) {
        if (error.name !== "InvalidStateError") throw error;
        // A connection can start closing before its close event is delivered.
        // Reopen here, before the caller has queued any reads or writes.
        forget(open);
        if (retried) {
          throw new Error("Work & Away couldn’t reopen its browser storage. Reload the extension and try again.", { cause: error });
        }
        retried = true;
      }
    }
  };
}
