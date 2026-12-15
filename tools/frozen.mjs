// The frozen app versions (app/<version>/) and their file hashes in app/FROZEN.json.
//   node tools/frozen.mjs --record VERSION   add a newly frozen version's hashes
//   node tools/frozen.mjs --check            fail if any frozen file was changed, added or removed
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname, appDir = join(root, "app"), manifestPath = join(appDir, "FROZEN.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};

function hashes(dir) {
  const out = {};
  const walk = d => {
    for (const name of readdirSync(d).sort()) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else out[relative(dir, path)] = createHash("sha256").update(readFileSync(path)).digest("hex");
    }
  };
  walk(dir);
  return out;
}

const [mode, version] = process.argv.slice(2);
if (mode === "--record") {
  if (!version || manifest[version]) throw new Error(`Give a new version to record (have: ${Object.keys(manifest).join(", ") || "none"}).`);
  manifest[version] = hashes(join(appDir, version));
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + "\n");
  console.log(`Recorded ${Object.keys(manifest[version]).length} files of app/${version}.`);
} else if (mode === "--check") {
  const problems = [];
  const folders = readdirSync(appDir).filter(name => statSync(join(appDir, name)).isDirectory());
  for (const name of folders) if (!manifest[name]) problems.push(`app/${name} is not recorded in app/FROZEN.json`);
  for (const [name, files] of Object.entries(manifest)) {
    if (!existsSync(join(appDir, name))) { problems.push(`app/${name} is missing`); continue; }
    const now = hashes(join(appDir, name));
    for (const file of new Set([...Object.keys(files), ...Object.keys(now)]))
      if (files[file] !== now[file]) problems.push(`app/${name}/${file} ${!now[file] ? "was removed" : !files[file] ? "was added" : "changed"}`);
  }
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  console.log(`Frozen versions unchanged: ${Object.keys(manifest).join(", ")}.`);
} else {
  console.error("Usage: node tools/frozen.mjs --record VERSION | --check");
  process.exit(2);
}
