// @vitest-environment node
import { expect, test } from "vitest";

import {
  readChangedFiles,
  type ReviewedFile,
} from "@/scripts/ci/ai-review/diff";
import { commitOnTop } from "@/test/helpers/ai-review";
import { commitFile, plantTree } from "@/test/helpers/gate-cli";

const byPath = (files: readonly ReviewedFile[]) =>
  files.toSorted((a, b) => (a.path < b.path ? -1 : 1));

test("lists exactly the files changed between base and head, each with its path and its line counts at both ends", async () => {
  const tree = plantTree({
    "grown.ts": "one\ntwo\n",
    "deleted.ts": "red\ngreen\nblue\nblack\n",
    "emptied.ts": "left\nright\n",
    "image.bin": "\0\u0001\nbefore\n",
    "docs/release notes.md": "draft\n",
    "unchanged.ts": "same\n",
  });
  const { base } = commitOnTop(tree, {
    "grown.ts": "one\ntwo\nthree\nfour\nfive\n",
    "added.ts": "north\nsouth\neast",
    "emptied.ts": "",
    "image.bin": "\0\u0002\nafter\nafter\n",
    "docs/release notes.md": "draft\nfinal\n",
  });
  const head = commitFile(tree, "deleted.ts", null);

  const changed = await readChangedFiles({ cwd: tree }, { base, head });

  expect(byPath(changed)).toEqual(
    byPath([
      { path: "grown.ts", lines: { kind: "text", atBase: 2, atHead: 5 } },
      { path: "added.ts", lines: { kind: "text", atBase: 0, atHead: 3 } },
      { path: "deleted.ts", lines: { kind: "text", atBase: 4, atHead: 0 } },
      { path: "emptied.ts", lines: { kind: "text", atBase: 2, atHead: 0 } },
      { path: "image.bin", lines: { kind: "binary" } },
      {
        path: "docs/release notes.md",
        lines: { kind: "text", atBase: 1, atHead: 2 },
      },
    ]),
  );
});
