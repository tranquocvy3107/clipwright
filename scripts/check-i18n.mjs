// Verifies that every static translation key used in src/ exists in each locale and that
// both locales define the same keys. Run with `pnpm i18n:check` (also part of CI).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const locales = ["vi", "en"];

function flatten(obj, prefix = "", out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") flatten(v, key, out);
    else out.add(key);
  }
  return out;
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts")) files.push(p);
  }
  return files;
}

const keys = Object.fromEntries(
  locales.map((l) => [l, flatten(JSON.parse(readFileSync(join(root, "src", "locales", `${l}.json`), "utf8")))]),
);

const used = new Set();
const pattern = /\bt\(\s*["']([a-zA-Z0-9_.-]+)["']/g;
for (const file of walk(join(root, "src"))) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(pattern)) used.add(m[1]);
}

let problems = 0;
for (const l of locales) {
  for (const k of used) {
    if (!keys[l].has(k) && ![...keys[l]].some((x) => x.startsWith(`${k}.`))) {
      console.error(`[${l}] missing key: ${k}`);
      problems++;
    }
  }
}
for (const k of keys.vi) if (!keys.en.has(k)) (console.error(`[en] missing key present in vi: ${k}`), problems++);
for (const k of keys.en) if (!keys.vi.has(k)) (console.error(`[vi] missing key present in en: ${k}`), problems++);

if (problems) {
  console.error(`\n${problems} i18n problem(s).`);
  process.exit(1);
}
console.log(`i18n OK: ${used.size} keys used, ${keys.vi.size} keys per locale.`);
