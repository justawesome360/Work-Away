import assert from "node:assert/strict";
import test from "node:test";
import { databaseTransactions } from "../extension/indexed-db.js";

class Connection extends EventTarget {
  closed = false;
  transactions = [];

  transaction(stores, mode) {
    if (this.closed) throw new DOMException("The database connection is closing.", "InvalidStateError");
    if (stores === "missing") throw new DOMException("Unknown object store.", "NotFoundError");
    const transaction = { stores, mode };
    this.transactions.push(transaction);
    return transaction;
  }

  close() {
    this.closed = true;
  }
}

function mockOpens(t, results) {
  const opens = [];
  const original = globalThis.indexedDB;
  globalThis.indexedDB = {
    open(name, version) {
      const result = results[opens.length];
      opens.push({ name, version });
      const request = { result, error: result instanceof Error ? result : null };
      queueMicrotask(() => request.error ? request.onerror() : request.onsuccess());
      return request;
    },
  };
  t.after(() => {
    if (original === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = original;
  });
  return opens;
}

test("a closing connection is replaced once for concurrent reads and writes", async t => {
  const original = new Connection();
  const reopened = new Connection();
  const opens = mockOpens(t, [original, reopened]);
  const start = databaseTransactions("storage", 2, () => {});
  await start("old");
  original.close();
  const transactions = await Promise.all([start(["sessions", "tracking"], "readwrite"), start("tracking")]);
  assert.deepEqual(transactions, reopened.transactions);
  assert.equal(transactions[0].mode, "readwrite");
  assert.equal(transactions[1].mode, "readonly");
  original.dispatchEvent(new Event("close"));
  await start("sessions");
  await assert.rejects(start("missing"), { name: "NotFoundError" });
  assert.deepEqual(opens, [{ name: "storage", version: 2 }, { name: "storage", version: 2 }]);
  assert.deepEqual(original.transactions, [{ stores: "old", mode: "readonly" }]);
});

test("database lifecycle events discard the cached connection and release it for upgrades", async t => {
  const original = new Connection();
  const closed = new Connection();
  const reopened = new Connection();
  const opens = mockOpens(t, [original, closed, reopened]);
  const start = databaseTransactions("storage", 2, () => {});
  await start("tracking");
  original.dispatchEvent(new Event("versionchange"));
  assert.equal(original.closed, true);
  await start("tracking");
  closed.close();
  closed.dispatchEvent(new Event("close"));
  await start("tracking");
  assert.equal(opens.length, 3);
  assert.equal(original.transactions.length, 1);
  assert.equal(closed.transactions.length, 1);
  assert.equal(reopened.transactions.length, 1);
});

test("failed opens and repeated closures allow a later operation to reconnect", async t => {
  const first = new Connection();
  const retry = new Connection();
  first.close();
  retry.close();
  const opens = mockOpens(t, [new DOMException("Storage unavailable.", "UnknownError"), first, retry, new Connection()]);
  const start = databaseTransactions("storage", 2, () => {});
  await assert.rejects(start("tracking"), { name: "UnknownError" });
  await assert.rejects(start("tracking"), /couldn’t reopen/);
  assert.equal(opens.length, 3);
  await start("tracking");
  assert.equal(opens.length, 4);
});
