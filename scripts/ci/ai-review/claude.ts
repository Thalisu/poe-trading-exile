import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { GateContext } from "../gates/types.ts";
import { readResult } from "./answer.ts";
import type { Reviewer } from "./reviewers.ts";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// `--tools ""` removes the tools but not Claude Code's agentic system prompt, which tells the model to use them, so it can answer with a tool call written out as text.
const SYSTEM_PROMPT =
  "You review a pull request diff. You have no tools: you cannot run commands, read or write files or search, and a tool call you write out is never executed. Judge only from the text of the message, and reply with nothing but the answer it asks for, in exactly its format.";

const CLAUDE_ARGS = [
  "-p",
  "--output-format",
  "json",
  "--model",
  "claude-opus-5-5",
  "--tools",
  "",
  "--system-prompt",
  SYSTEM_PROMPT,
  "--setting-sources",
  "",
  "--strict-mcp-config",
  "--disable-slash-commands",
  "--no-session-persistence",
];

const STDOUT_TAIL_LENGTH = 500;

// Under `--output-format json` the CLI reports its own failures (a rejected token, an API error) as an `is_error` result on stdout and exits 1 with stderr empty.
function failureReason(options: {
  reviewer: Reviewer;
  stdout: string;
  stderr: string;
}): string {
  const { reviewer, stdout, stderr } = options;
  let answer: ReturnType<typeof readResult> | undefined;
  try {
    answer = readResult({ reviewer: reviewer.id, stdout });
  } catch {
    answer = undefined;
  }
  if (answer?.isError === true && answer.result.trim() !== "") {
    return answer.apiErrorStatus === undefined
      ? answer.result
      : `${answer.result} (API status ${answer.apiErrorStatus})`;
  }
  const stderrTail = stderr.trimEnd().split("\n").at(-1)?.trim() ?? "";
  if (stderrTail !== "") return stderrTail;
  const stdoutTail = stdout.trim().slice(-STDOUT_TAIL_LENGTH);
  if (stdoutTail !== "") return stdoutTail;
  return "no output on stdout or stderr";
}

function run(options: {
  reviewer: Reviewer;
  cwd: string;
  env: Record<string, string | undefined>;
  stdin: string;
}): Promise<string> {
  const { reviewer, cwd, env, stdin } = options;
  return new Promise((resolve, reject) => {
    const child: ChildProcessWithoutNullStreams = spawn("claude", CLAUDE_ARGS, {
      cwd,
      // Next's type augmentation makes NODE_ENV mandatory on ProcessEnv; the reviewer's env carries only three variables.
      env: env as NodeJS.ProcessEnv,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.stdin.on("error", () => {});
    child.on("error", (error) => {
      reject(
        new Error(
          `reviewer ${reviewer.id} could not start claude: ${error.message}`,
        ),
      );
    });
    child.on("close", (code, signal) => {
      if (signal !== null) {
        reject(new Error(`reviewer ${reviewer.id} was killed by ${signal}`));
        return;
      }
      if (code !== 0) {
        const reason = failureReason({
          reviewer,
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: Buffer.concat(err).toString("utf8"),
        });
        reject(
          new Error(
            `reviewer ${reviewer.id} exited with code ${code}: ${reason}`,
          ),
        );
        return;
      }
      resolve(Buffer.concat(out).toString("utf8"));
    });
    child.stdin.end(stdin);
  });
}

/** Runs the `claude` CLI on the reviewer's prompt, then each of its references read from the scripts' checkout, then the diff, and resolves its stdout; rejects on a non-zero exit, a spawn error, a signal or an unreadable prompt or reference. */
export async function askReviewer(
  ctx: Pick<GateContext, "cwd" | "env">,
  options: {
    readonly reviewer: Reviewer;
    readonly diff: string;
    readonly oauthToken: string;
  },
): Promise<string> {
  const { reviewer, diff, oauthToken } = options;
  const instructions = await readFile(
    join(REPOSITORY_ROOT, reviewer.prompt),
    "utf8",
  );
  const references = await Promise.all(
    reviewer.references.map((path) =>
      readFile(join(REPOSITORY_ROOT, path), "utf8"),
    ),
  );
  const home = await mkdtemp(join(tmpdir(), "ai-review-home-"));
  try {
    return await run({
      reviewer,
      cwd: ctx.cwd,
      env: {
        PATH: ctx.env.PATH,
        HOME: home,
        CLAUDE_CODE_OAUTH_TOKEN: oauthToken,
      },
      stdin: [instructions, ...references, diff].join("\n"),
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
