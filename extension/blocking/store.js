import { createState } from "./engine.js";

let database;
function openStore() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("work-and-away-blocking", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("blocking");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      database = undefined;
      throw error;
    });
  }
  return database;
}

async function read(key) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const request = db.transaction("blocking").objectStore("blocking").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readBlockers() {
  return await read("state") ?? createState();
}

export const readPhoto = id => read("photo:" + id);

export async function writeBlockers(state, photoId, photo) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("blocking", "readwrite");
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error ?? new Error("Couldn’t save blockers."));
    const store = transaction.objectStore("blocking");
    store.put(state, "state");
    if (photoId && photo !== undefined) {
      if (photo === null) store.delete("photo:" + photoId);
      else store.put(photo, "photo:" + photoId);
    }
  });
}
