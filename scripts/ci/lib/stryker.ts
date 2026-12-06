import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { isRecord } from "./json.ts";

const MUTANT_STATUSES = [
  "Killed",
  "Survived",
  "NoCoverage",
  "Timeout",
  "CompileError",
  "RuntimeError",
  "Ignored",
] as const;

export type MutantStatus = (typeof MUTANT_STATUSES)[number];

export interface Mutant {
  readonly file: string;
  readonly line: number;
  readonly mutator: string;
  readonly replacement: string | null;
  readonly status: MutantStatus;
}

export interface StrykerReport {
  readonly mutants: readonly Mutant[];
}

/** Stryker's default json reporter output, relative to the run's cwd. */
const MUTATION_REPORT_FILE = "reports/mutation/mutation.json";

function isMutantStatus(value: unknown): value is MutantStatus {
  return MUTANT_STATUSES.some((status) => status === value);
}

function parseMutant(file: string, index: number, raw: unknown): Mutant {
  const path = `files.${file}.mutants[${index}]`;
  if (!isRecord(raw))
    throw new Error(`Invalid Stryker report: ${path} is not an object`);
  if (typeof raw.mutatorName !== "string") {
    throw new Error(
      `Invalid Stryker report: ${path}.mutatorName is not a string`,
    );
  }
  if (!isMutantStatus(raw.status)) {
    throw new Error(
      `Invalid Stryker report: ${path}.status is unknown (${String(raw.status)})`,
    );
  }
  const start =
    isRecord(raw.location) && isRecord(raw.location.start)
      ? raw.location.start
      : null;
  if (start === null || typeof start.line !== "number") {
    throw new Error(
      `Invalid Stryker report: ${path}.location.start.line is not a number`,
    );
  }
  const replacement =
    typeof raw.replacement === "string" ? raw.replacement : null;
  return {
    file,
    line: start.line,
    mutator: raw.mutatorName,
    replacement,
    status: raw.status,
  };
}

/**
 * Parses a mutation-testing-report-schema document into the mutants it lists.
 * Throws an Error naming the first offending path or unknown status.
 */
function parseStrykerReport(raw: unknown): StrykerReport {
  if (!isRecord(raw) || !isRecord(raw.files)) {
    throw new Error("Invalid Stryker report: files is not an object");
  }
  const mutants: Mutant[] = [];
  for (const [file, entry] of Object.entries(raw.files)) {
    if (!isRecord(entry) || !Array.isArray(entry.mutants)) {
      throw new Error(
        `Invalid Stryker report: files.${file}.mutants is not an array`,
      );
    }
    entry.mutants.forEach((mutant: unknown, index) => {
      mutants.push(parseMutant(file, index, mutant));
    });
  }
  return { mutants };
}

const GLOB_SPECIAL = /[*?[\]{}()!]/g;

function escapeGlob(path: string): string {
  return path.replace(GLOB_SPECIAL, "\\$&");
}

function runToExit(
  cwd: string,
  args: readonly string[],
): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(join(cwd, "node_modules/.bin/stryker"), args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.pipe(process.stderr, { end: false });
    child.stderr.pipe(process.stderr, { end: false });
    child.on("error", (cause) => {
      reject(new Error(`stryker could not start: ${cause.message}`));
    });
    child.on("close", (code) => {
      resolve(code);
    });
  });
}

/**
 * Runs Stryker over `files` in `cwd` and returns its parsed report.
 * Stryker's own output goes to stderr so the gate's stdout stays its report.
 * Throws when Stryker cannot start, exits non-zero or writes no report.
 */
export async function runStryker({
  cwd,
  files,
}: {
  cwd: string;
  files: readonly [string, ...string[]];
}): Promise<StrykerReport> {
  const reportPath = join(cwd, MUTATION_REPORT_FILE);
  rmSync(reportPath, { force: true });
  const code = await runToExit(cwd, [
    "run",
    "--mutate",
    files.map(escapeGlob).join(","),
    "--reporters",
    "json,clear-text,progress-append-only",
  ]);
  if (code !== 0) throw new Error(`stryker exited ${code}`);
  let text: string;
  try {
    text = readFileSync(reportPath, "utf8");
  } catch {
    throw new Error(`Stryker wrote no report at ${MUTATION_REPORT_FILE}`);
  }
  return parseStrykerReport(JSON.parse(text));
}
