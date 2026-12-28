// Pre-commit check (run by .githooks/pre-commit). Blocks the commit if:
//   - a .env file other than .env.example is staged, or
//   - a staged file contains something that looks like an API key.
// It reports the file and line only, never the matching text.
// Usage: node scripts/check-secrets.mjs   (checks what is staged)

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Patterns for real-looking keys. The lookbehind avoids matches inside long base64 strings. */
export const SECRET_PATTERNS = [
  { name: "Google API key", re: /(?<![A-Za-z0-9+/_-])AIza[0-9A-Za-z_-]{35}/ },
  { name: "OpenRouter API key", re: /sk-or-v1-[0-9a-f]{64}/ },
  { name: "sk- style API key", re: /(?<![A-Za-z0-9_-])sk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}/ },
  { name: "Bearer token", re: /Bearer\s+[A-Za-z0-9._~+/-]{24,}/ },
  {
    name: "secret assigned a value",
    re: /(?:API_KEY|SECRET|TOKEN|PASSWORD)["']?\s*[:=]\s*["']?[A-Za-z0-9_\-]{20,}/,
  },
];

/** True for .env, .env.local, .env.production.local, … anywhere, except .env.example. */
export function isBlockedEnvFile(file) {
  const base = path.posix.basename(file.replace(/\\/g, "/"));
  return /^\.env(\..*)?$/.test(base) && base !== ".env.example";
}

/** Findings for one file's text: [{ line, pattern }], without the matched text. */
export function findSecrets(text) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const hit = SECRET_PATTERNS.find(({ re }) => re.test(line)); // one finding per line
    if (hit) findings.push({ line: i + 1, pattern: hit.name });
  });
  return findings;
}

/** Check a list of { file, content } entries. Returns human-readable problems. */
export function checkFiles(entries) {
  const problems = [];
  for (const { file, content } of entries) {
    if (isBlockedEnvFile(file)) {
      problems.push(`${file}: .env files must not be committed (only .env.example is allowed)`);
      continue;
    }
    if (content === null) continue; // binary or unreadable
    for (const f of findSecrets(content)) problems.push(`${file}:${f.line}: looks like a ${f.pattern}`);
  }
  return problems;
}

function git(args) {
  return execFileSync("git", args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
}

function stagedEntries() {
  const names = git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"])
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  return names.map((file) => {
    if (isBlockedEnvFile(file)) return { file, content: null }; // never read it
    const blob = git(["show", `:${file}`]);
    const binary = blob.includes(0);
    return { file, content: binary ? null : blob.toString("utf8") };
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const problems = checkFiles(stagedEntries());
  if (problems.length) {
    console.error("Commit blocked by the secret check (scripts/check-secrets.mjs):");
    for (const p of problems) console.error(`  - ${p}`);
    console.error("Remove the secret or unstage the file, then commit again.");
    process.exit(1);
  }
}
