// The browser bundle (.next/static, written by `npm run build`) must contain no
// API key names and nothing shaped like an API key. Checks shapes, not the real
// key values, because tests never read .env.local. Run `npm run build` first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const STATIC_DIR = path.join(process.cwd(), ".next", "static");

const FORBIDDEN: Array<{ name: string; re: RegExp }> = [
  { name: "an API_KEY name", re: /API_KEY/ },
  { name: "a Google key", re: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "an OpenRouter key", re: /sk-or-v1-[0-9a-f]{64}/ },
  { name: "an sk- key", re: /sk-[A-Za-z0-9_-]{32,}/ },
  { name: "an OPENROUTER/GEMINI variable name", re: /(GEMINI|OPENROUTER)_(API_KEY|MODEL)|LLM_PROVIDER/ },
];

async function files(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await files(full)));
    else out.push(full);
  }
  return out;
}

test("browser bundle contains no API key names or key-shaped values", { skip: !existsSync(STATIC_DIR) && "no build: run npm run build first" }, async () => {
  const all = await files(STATIC_DIR);
  const scanned = all.filter((f) => /\.(js|css|html|json|map|txt)$/.test(f));
  assert.ok(scanned.length > 0, "no bundle files found");
  for (const file of scanned) {
    const text = await readFile(file, "utf-8");
    for (const { name, re } of FORBIDDEN) {
      assert.ok(!re.test(text), `${path.relative(process.cwd(), file)} contains ${name}`);
    }
  }
});
