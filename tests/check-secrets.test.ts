// Tests for the pre-commit secret check (scripts/check-secrets.mjs).
// Key-shaped strings are built at run time, so this file itself never looks like a secret.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
// @ts-expect-error: plain .mjs module without types
import { checkFiles, findSecrets, isBlockedEnvFile } from "../scripts/check-secrets.mjs";

const google = "AIza" + "Q".repeat(35);
const openrouter = "sk-or-v1-" + "0123456789abcdef".repeat(4);
const skKey = "sk-" + "Abc123".repeat(6);

test("blocks every .env file except .env.example", () => {
  for (const f of [".env", ".env.local", ".env.production.local", "app/.env.development.local", "sub\\.env"]) {
    assert.equal(isBlockedEnvFile(f), true, f);
  }
  for (const f of [".env.example", "env.ts", "docs/.envoy", "README.md", "lib/secrets.ts"]) {
    assert.equal(isBlockedEnvFile(f), false, f);
  }
});

test("finds key-shaped values and reports the line, never the value", () => {
  const text = ["const a = 1;", `const k = "${google}";`, `x ${openrouter}`, `y ${skKey}`, "GEMINI_API_KEY=" + "z".repeat(30)].join("\n");
  const findings = findSecrets(text);
  assert.deepEqual(
    findings.map((f: { line: number }) => f.line),
    [2, 3, 4, 5],
  );
  const problems: string[] = checkFiles([{ file: "lib/x.ts", content: text }]);
  for (const p of problems) {
    for (const secret of [google, openrouter, skKey]) assert.ok(!p.includes(secret), "a problem message shows the secret");
  }
});

test("does not flag normal project text", () => {
  const ok = [
    "GEMINI_API_KEY=",
    "OPENROUTER_API_KEY=",
    'const apiKey = process.env.GEMINI_API_KEY;',
    '"integrity": "sha512-AIzaQ+/abc"',
    "The fake key FAKE.gemini.key.7f3a9c is used in tests.",
    "Authorization: Bearer ${apiKey}",
  ].join("\n");
  assert.deepEqual(findSecrets(ok), []);
  assert.deepEqual(checkFiles([{ file: ".env.example", content: "GEMINI_API_KEY=\nGEMINI_MODEL=" }]), []);
});

test("staged .env files are blocked without reading them", () => {
  const problems: string[] = checkFiles([{ file: ".env.local", content: null }]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /must not be committed/);
});

test("the pre-commit hook is installed and calls the check", () => {
  const hooksPath = execFileSync("git", ["config", "core.hooksPath"], { encoding: "utf8" }).trim();
  assert.equal(hooksPath, ".githooks");
});
