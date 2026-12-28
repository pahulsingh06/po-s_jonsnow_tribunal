// Run by `npm install` ("prepare"): point git at the committed hooks in .githooks/.
// Does nothing where there is no git repository (for example a Vercel build).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".git")) {
  try {
    execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
  } catch {
    // git not available: skip quietly, the build must not fail
  }
}
