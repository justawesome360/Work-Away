import { readFileSync } from "node:fs";

const version = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8")).version;
const tag = process.argv[2];
if (tag !== "v" + version) throw new Error("Use the tag v" + version + " for this version.");
const lines = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").split("\n");
const start = lines.indexOf("## " + version);
if (start === -1) throw new Error("Missing changelog section for " + version);
const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
const notes = lines.slice(start + 1, end === -1 ? undefined : end).join("\n").trim();
if (!notes) throw new Error("The changelog section is empty.");
process.stdout.write(notes + "\n");
