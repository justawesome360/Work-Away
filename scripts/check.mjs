import { readFileSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const extension = join(root, "extension");
const read = path => readFileSync(join(root, path), "utf8");
const manifest = JSON.parse(read("extension/manifest.json"));
const metadata = JSON.parse(read("package.json"));
if (manifest.version !== metadata.version) throw new Error("The manifest and package versions differ.");
if (!read("CHANGELOG.md").split("\n").includes("## " + manifest.version)) throw new Error("Add a changelog entry for this version.");

const files = [
  manifest.background.service_worker, manifest.action.default_popup, ...Object.values(manifest.icons),
  ...manifest.web_accessible_resources.flatMap(entry => entry.resources),
];
for (const file of files) {
  if (!existsSync(join(extension, file))) throw new Error("Missing manifest file: " + file);
}
for (const file of readdirSync(extension, { recursive: true })) {
  if (file.endsWith(".js")) execFileSync(process.execPath, ["--check", join(extension, file)], { stdio: "inherit" });
  if (!file.endsWith(".html")) continue;
  const html = read(join("extension", file));
  for (const match of html.matchAll(/<(?:script|link|img)\b[^>]*\b(?:src|href)="([^"]+)"/g)) {
    const reference = match[1];
    if (/^(https?:|data:|#)/i.test(reference)) continue;
    if (!existsSync(fileURLToPath(new URL(reference, new URL("extension/" + file, new URL("../", import.meta.url)))))) {
      throw new Error(file + " refers to missing " + reference);
    }
  }
}
console.log("Checked version " + manifest.version + ", extension files and JavaScript syntax.");
