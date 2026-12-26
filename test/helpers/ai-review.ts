import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { onTestFinished, vi } from "vitest";

import {
  type GateRun,
  git,
  plantTree,
  runGateCli,
} from "@/test/helpers/gate-cli";
import { plantEventPayload } from "@/test/helpers/github-event";
import { scratchDir } from "@/test/helpers/scratch-dir";

export type FakeClaude = {
  path: string;
  wasStarted: () => boolean;
  receivedStdins: () => string[];
  receivedSystemPrompts: () => (string | undefined)[];
};

/**
 * Unsets `CLAUDE_CODE_OAUTH_TOKEN` for the current test, so a token from the test's own environment never leaks into
 * a gate run; restored when the test finishes.
 */
export const withoutOAuthToken = (): void => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
};

/**
 * Plants a fake `claude` CLI that prints `answer` on stdout and `stderr` on stderr, then exits with `exitCode`
 * (0 by default), and keeps the stdin and the arguments of every start (one file per start, in start order) so a
 * test can read what each run handed the reviewer. `receivedSystemPrompts` holds, per start, the text given through
 * `--system-prompt`, or `undefined` when the start left the CLI's default system prompt in place.
 */
export const plantFakeClaude = ({
  answer = "{}",
  stderr = "",
  exitCode = 0,
}: {
  answer?: string;
  stderr?: string;
  exitCode?: number;
} = {}): FakeClaude => {
  const dir = scratchDir("fake-claude-");
  const bin = join(dir, "bin");
  const stdins = join(dir, "stdins");
  const args = join(dir, "args");
  const marker = join(dir, "claude-was-started");
  const answerFile = join(dir, "answer");
  const stderrFile = join(dir, "stderr");
  mkdirSync(bin);
  mkdirSync(stdins);
  mkdirSync(args);
  writeFileSync(answerFile, `${answer}\n`);
  writeFileSync(stderrFile, stderr);
  writeFileSync(
    join(bin, "claude"),
    [
      "#!/bin/sh",
      `touch '${marker}'`,
      `n=$(ls '${stdins}' | wc -l)`,
      `printf '%s\\0' "$@" > '${args}/'$(printf '%04d' "$n")`,
      `cat > '${stdins}/'$(printf '%04d' "$n")`,
      `cat '${answerFile}'`,
      `cat '${stderrFile}' >&2`,
      `exit ${exitCode}`,
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "claude"), 0o755);
  return {
    path: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    wasStarted: () => existsSync(marker),
    receivedStdins: () =>
      readdirSync(stdins)
        .sort()
        .map((name) => readFileSync(join(stdins, name), "utf8")),
    receivedSystemPrompts: () =>
      readdirSync(args)
        .sort()
        .map((name) => {
          const given = readFileSync(join(args, name), "utf8").split("\0");
          const option = given.indexOf("--system-prompt");
          return option === -1 ? undefined : given[option + 1];
        }),
  };
};

/** The stdout the claude CLI prints for a successful answer carrying `result`. */
export const reviewerResult = (result: string): string =>
  JSON.stringify({ type: "result", is_error: false, result });

/**
 * Commits `files` on top of the checked-out commit, or on top of `onto` (checked out detached first) when given,
 * and leaves the new commit checked out.
 */
export const commitOnTop = (
  tree: string,
  files: Record<string, string>,
  { onto }: { onto?: string } = {},
): { base: string; head: string } => {
  if (onto !== undefined) git(tree, "checkout", "--quiet", "--detach", onto);
  const base = git(tree, "rev-parse", "HEAD");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), content);
  }
  git(tree, "add", "--all");
  git(tree, "commit", "--quiet", "--no-verify", "--message", "head");
  return { base, head: git(tree, "rev-parse", "HEAD") };
};

/**
 * Runs `pnpm gate ai-review` on `tree` with `claude` on `PATH` and a token set, for pull request 7 of
 * `o/trading-exile` (opened by a maintainer, head in the same repository) going from `base` to `head`, with
 * `runnerTemp` (a fresh directory by default) as `RUNNER_TEMP`.
 */
export const runAiReview = ({
  claude,
  tree,
  base,
  head,
  runnerTemp = scratchDir("runner-temp-"),
}: {
  claude: Pick<FakeClaude, "path">;
  tree: string;
  base: string;
  head: string;
  runnerTemp?: string;
}): Promise<GateRun> =>
  runGateCli({
    id: "ai-review",
    tree,
    env: {
      PATH: claude.path,
      CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          user: { login: "a-maintainer" },
          base: { sha: base, repo: { full_name: "o/trading-exile" } },
          head: { sha: head, repo: { full_name: "o/trading-exile" } },
        },
      }),
      RUNNER_TEMP: runnerTemp,
    },
  });

/**
 * Runs `runAiReview` on a pull request that edits `README.md`, and returns the run with the path of the review file
 * the gate hands to the comment step (which may not exist).
 */
export const runReviewOfOneChange = async (
  claude: Pick<FakeClaude, "path">,
): Promise<GateRun & { reviewFile: string }> => {
  const tree = plantTree({ "README.md": "fixture\n" });
  const { base, head } = commitOnTop(tree, {
    "README.md": "fixture, edited\n",
  });
  const runnerTemp = scratchDir("runner-temp-");
  const run = await runAiReview({ claude, tree, base, head, runnerTemp });
  return { ...run, reviewFile: join(runnerTemp, "ai-review.json") };
};
