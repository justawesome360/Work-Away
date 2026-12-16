import { cpSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const manifest = JSON.parse(readFileSync(join(root, "extension", "manifest.json"), "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) throw new Error("Use a three-part extension version.");
const name = "work-and-away-" + manifest.version + "-chromium.zip";
mkdirSync(dist, { recursive: true });
const stage = mkdtempSync(join(dist, ".package-"));
try {
  const files = join(stage, "extension");
  cpSync(join(root, "extension"), files, { recursive: true });
  for (const file of ["LICENSE", "NOTICE.md", "PRIVACY.md"]) cpSync(join(root, file), join(files, file));
  const zip = join(stage, name);
  execFileSync("zip", ["-q", "-r", "-X", zip, "."], { cwd: files, stdio: "inherit" });
  execFileSync("zip", ["-T", zip], { stdio: "inherit" });
  cpSync(zip, join(dist, name));
  const digest = createHash("sha256").update(readFileSync(zip)).digest("hex");
  writeFileSync(join(dist, "SHA256SUMS"), digest + "  " + name + "\n");
  console.log("Built dist/" + name);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
