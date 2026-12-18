import { databaseTransactions, requestResult, transactionDone } from "../indexed-db.js";
import { createState } from "./engine.js";

const startTransaction = databaseTransactions("work-and-away-blocking", 1, database => database.createObjectStore("blocking"));

async function read(key) {
  const transaction = await startTransaction("blocking");
  return requestResult(transaction.objectStore("blocking").get(key));
}

export async function readBlockers() {
  return await read("state") ?? createState();
}

export const readPhoto = id => read("photo:" + id);

export async function readPhotos(ids) {
  if (!ids.length) return new Map();
  const transaction = await startTransaction("blocking");
  const store = transaction.objectStore("blocking");
  return new Map(await Promise.all(ids.map(async id => [id, await requestResult(store.get("photo:" + id))])));
}

export async function writeBlockers(state, photos = []) {
  const transaction = await startTransaction("blocking", "readwrite");
  const saved = transactionDone(transaction);
  const store = transaction.objectStore("blocking");
  store.put(state, "state");
  for (const [photoId, photo] of photos) {
    if (photo === null) store.delete("photo:" + photoId);
    else store.put(photo, "photo:" + photoId);
  }
  await saved;
}
