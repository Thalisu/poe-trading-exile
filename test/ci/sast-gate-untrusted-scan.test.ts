// @vitest-environment node
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { scratchDir } from "@/test/helpers/scratch-dir";

type SemgrepAnswer = { stdout: string; stderr?: string; exitCode: number };

const plantFakeSemgrep = ({ stdout, stderr = "", exitCode }: SemgrepAnswer) => {
  const dir = scratchDir("fake-semgrep-");
  const bin = join(dir, "bin");
  const marker = join(dir, "semgrep-was-started");
  const stdoutFile = join(dir, "stdout");
  const stderrFile = join(dir, "stderr");
  mkdirSync(bin);
  writeFileSync(stdoutFile, stdout);
  writeFileSync(stderrFile, stderr);
  writeFileSync(
    join(bin, "semgrep"),
    [
      "#!/bin/sh",
      `touch '${marker}'`,
      `cat '${stdoutFile}'`,
      `cat '${stderrFile}' >&2`,
      `exit ${exitCode}`,
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "semgrep"), 0o755);
  return {
    path: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    wasStarted: () => existsSync(marker),
  };
};

const runSastGate = async (
  answer: SemgrepAnswer,
  files: Record<string, string> = {
    "src/orders.ts": "export const orders = [];\n",
    "src/clean.ts": "export const clean = true;\n",
    "src/session.ts": "export const session = {};\n",
  },
) => {
  const semgrep = plantFakeSemgrep(answer);
  const { code, lines } = await runGateCli({
    id: "sast",
    tree: plantTree(files),
    env: { PATH: semgrep.path },
  });
  return { code, lines, semgrepStarted: semgrep.wasStarted() };
};

const finding = {
  check_id: "rules.unsafe-query",
  path: "src/orders.ts",
  start: { line: 12 },
  extra: { message: "Query built from user input" },
};

const scanOf = (...results: unknown[]) => JSON.stringify({ results });

const semgrepComplaint = "Failed to download the rule packs";
const paddedComplaint = `\n  ${semgrepComplaint}  \n\n`;

const notReadable = new RegExp(
  `^SAST gate COULD NOT RUN: .*not readable.*[^ ] ${semgrepComplaint}$`,
);

test.each([
  {
    situation: "semgrep exits with a code other than 0 or 1",
    stdout: scanOf(),
    exitCode: 2,
    lastLine: new RegExp(
      `^SAST gate COULD NOT RUN: .*\\b2\\b.*[^ ] ${semgrepComplaint}$`,
    ),
  },
  {
    situation: "semgrep exits 1 with no finding listed",
    stdout: scanOf(),
    exitCode: 1,
    lastLine: /^SAST gate COULD NOT RUN: .*reported findings.*none/,
  },
  {
    situation: "semgrep exits 0 with a finding listed",
    stdout: scanOf(finding),
    exitCode: 0,
    lastLine: /^SAST gate COULD NOT RUN: .*exited 0.*results/,
  },
  {
    situation: "the output is not JSON",
    stdout: "Scanning 3 files",
    exitCode: 0,
    lastLine: notReadable,
  },
  {
    situation: "the output is JSON null",
    stdout: "null",
    exitCode: 0,
    lastLine: notReadable,
  },
  {
    situation: "the output is a JSON array",
    stdout: "[]",
    exitCode: 0,
    lastLine: notReadable,
  },
  {
    situation: "the output has no results array",
    stdout: JSON.stringify({ errors: [] }),
    exitCode: 0,
    lastLine: notReadable,
  },
  ...[
    { flaw: "is not an object", entry: null },
    { flaw: "has no check_id", entry: { ...finding, check_id: undefined } },
    { flaw: "has a non-string path", entry: { ...finding, path: 7 } },
    { flaw: "has no start", entry: { ...finding, start: undefined } },
    {
      flaw: "has a non-number start.line",
      entry: { ...finding, start: { line: "12" } },
    },
    { flaw: "has no extra", entry: { ...finding, extra: undefined } },
    {
      flaw: "has a non-string extra.message",
      entry: { ...finding, extra: { message: 7 } },
    },
  ].map(({ flaw, entry }) => ({
    situation: `the only finding ${flaw}`,
    stdout: scanOf(entry),
    exitCode: 1,
    lastLine: notReadable,
  })),
])(
  "pnpm gate sast ends on COULD NOT RUN with a reason to act on, never passing, when $situation",
  async ({ stdout, exitCode, lastLine }) => {
    const { code, lines } = await runSastGate({
      stdout,
      stderr: paddedComplaint,
      exitCode,
    });

    expect({ code, lastLine: lines.at(-1) }).toEqual({
      code: 2,
      lastLine: expect.stringMatching(lastLine),
    });
  },
);

test("pnpm gate sast passes with no annotation or warning when semgrep exits 0 with no finding", async () => {
  expect(await runSastGate({ stdout: scanOf(), exitCode: 0 })).toEqual({
    code: 0,
    lines: ["SAST gate PASSED"],
    semgrepStarted: true,
  });
});

test("pnpm gate sast passes without starting semgrep when the only source files are vendored agent tooling", async () => {
  const run = await runSastGate(
    { stdout: "", exitCode: 2 },
    {
      ".claude/hooks/guard.ts": "export const guard = true;\n",
      ".agents/tools/scan.js": "export const scan = true;\n",
      ".impeccable/live.mjs": "export const live = true;\n",
    },
  );

  expect(run).toEqual({
    code: 0,
    lines: ["SAST gate PASSED"],
    semgrepStarted: false,
  });
});

test("pnpm gate sast fails with each finding annotated at its own file and line, and nothing else annotated", async () => {
  const { code, lines } = await runSastGate({
    stdout: scanOf(finding, {
      check_id: "rules.insecure-cookie",
      path: "src/session.ts",
      start: { line: 34 },
      extra: { message: "Cookie sent without the secure flag" },
    }),
    exitCode: 1,
  });

  expect({
    code,
    annotations: lines.filter((line) => line.startsWith("::")),
  }).toEqual({
    code: 1,
    annotations: [
      "::error file=src/orders.ts,line=12,title=SAST: rules.unsafe-query::Query built from user input",
      "::error file=src/session.ts,line=34,title=SAST: rules.insecure-cookie::Cookie sent without the secure flag",
    ],
  });
});
