import { relative, resolve, sep } from "node:path";

import { isRecord, parseJson } from "../lib/json.ts";
import { VENDORED_PREFIXES } from "../lib/vendored.ts";
import type { Gate, Violation } from "./types.ts";

const PACKS = ["p/javascript", "p/typescript", "p/react", "p/nodejs"] as const;

const SOURCE_PATTERNS = [
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "mts",
  "cts",
].map((extension) => `*.${extension}`);

function parseFinding(value: unknown, cwd: string): Violation | null {
  if (
    !isRecord(value) ||
    typeof value.check_id !== "string" ||
    typeof value.path !== "string" ||
    !isRecord(value.start) ||
    typeof value.start.line !== "number" ||
    !isRecord(value.extra) ||
    typeof value.extra.message !== "string"
  ) {
    return null;
  }
  return {
    at: {
      kind: "line",
      file: relative(cwd, resolve(cwd, value.path)).split(sep).join("/"),
      line: value.start.line,
    },
    rule: value.check_id,
    message: value.extra.message,
  };
}

function parseFindings(text: string, cwd: string): Violation[] | null {
  const parsed = parseJson(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.results)) return null;
  const results: unknown[] = parsed.results;
  const findings: Violation[] = [];
  for (const result of results) {
    const finding = parseFinding(result, cwd);
    if (finding === null) return null;
    findings.push(finding);
  }
  return findings;
}

export const gate: Gate<"sast", "semgrep"> = {
  id: "sast",
  title: "SAST",
  requires: ["semgrep"],
  async check(ctx) {
    const listed = await ctx.files(SOURCE_PATTERNS);
    const targets = listed.filter(
      (file) => !VENDORED_PREFIXES.some((prefix) => file.startsWith(prefix)),
    );
    if (targets.length === 0) return { kind: "clean", warnings: [] };

    const { code, stdout, stderr } = await ctx.exec({
      tool: "semgrep",
      args: [
        "scan",
        "--json",
        "--error",
        "--metrics",
        "off",
        "--disable-version-check",
        ...PACKS.flatMap((pack) => ["--config", pack]),
        ...targets,
      ],
    });
    if (code !== 0 && code !== 1) {
      throw new Error(`semgrep exited with code ${code}: ${stderr.trim()}`);
    }
    const findings = parseFindings(stdout, ctx.cwd);
    if (findings === null) {
      throw new Error(
        `semgrep wrote output that is not readable: ${stderr.trim()}`,
      );
    }
    const [first, ...rest] = findings;
    if (first === undefined) {
      if (code === 1) {
        throw new Error("semgrep reported findings but none were parsed");
      }
      return { kind: "clean", warnings: [] };
    }
    if (code === 0) {
      throw new Error("semgrep exited 0 but results were parsed");
    }
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
