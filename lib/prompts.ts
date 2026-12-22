import { readFile } from "node:fs/promises";
import path from "node:path";

const PROMPTS_DIR = path.join(process.cwd(), "prompts");

/** Read a prompt file from prompts/, e.g. readPrompt("charge-sheet.md"). Server only. */
export async function readPrompt(relativePath: string): Promise<string> {
  return readFile(path.join(PROMPTS_DIR, relativePath), "utf-8");
}
