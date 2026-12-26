import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { GateContext } from "../gates/types.ts";

const execFileAsync = promisify(execFile);

type Range = { readonly base: string; readonly head: string };

async function git(
  ctx: Pick<GateContext, "cwd">,
  args: readonly string[],
): Promise<string> {
  const { stdout } = await execFileAsync("git", [...args], {
    cwd: ctx.cwd,
    maxBuffer: 256 * 1024 * 1024,
  });
  return stdout;
}

/** Returns the unified diff from `base` to `head` (`git diff base...head`) without the files under `ignoredPrefixes`, each relative to the repository root; rejects when git fails. */
export function readPullRequestDiff(
  ctx: Pick<GateContext, "cwd">,
  {
    base,
    head,
    ignoredPrefixes = [],
  }: Range & { readonly ignoredPrefixes?: readonly string[] },
): Promise<string> {
  return git(ctx, [
    "diff",
    `${base}...${head}`,
    "--",
    ":(top)",
    ...ignoredPrefixes.map((prefix) => `:(top,exclude)${prefix}`),
  ]);
}

/** Lines of one changed file at the merge base and at head; an added file is 0 at base, a deleted one 0 at head. */
export type LineCounts =
  | { readonly kind: "text"; readonly atBase: number; readonly atHead: number }
  | { readonly kind: "binary" };

export type ReviewedFile = {
  readonly path: string;
  readonly lines: LineCounts;
};

function countLines(content: string): number {
  if (content === "") return 0;
  const newlines = content.split("\n").length - 1;
  return content.endsWith("\n") ? newlines : newlines + 1;
}

async function linesAtHead(
  ctx: Pick<GateContext, "cwd">,
  head: string,
  path: string,
): Promise<number> {
  try {
    return countLines(await git(ctx, ["show", `${head}:${path}`]));
  } catch {
    // `git show` fails when the path is absent at head, which is a deleted file.
    return 0;
  }
}

/** Returns each file changed from the merge base of `base` and `head` to `head`, with its line counts at both ends; rejects when git fails. */
export async function readChangedFiles(
  ctx: Pick<GateContext, "cwd">,
  { base, head }: Range,
): Promise<readonly ReviewedFile[]> {
  const stdout = await git(ctx, [
    "diff",
    "--numstat",
    "-z",
    "--no-renames",
    `${base}...${head}`,
  ]);
  return Promise.all(
    stdout
      .split("\0")
      .filter((entry) => entry !== "")
      .map(async (entry): Promise<ReviewedFile> => {
        const [added, deleted, ...rest] = entry.split("\t");
        const path = rest.join("\t");
        if (added === "-" || deleted === "-") {
          return { path, lines: { kind: "binary" } };
        }
        const atHead = await linesAtHead(ctx, head, path);
        return {
          path,
          lines: {
            kind: "text",
            atBase: atHead - Number(added) + Number(deleted),
            atHead,
          },
        };
      }),
  );
}
