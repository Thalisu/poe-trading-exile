// @vitest-environment node
import { expect, test } from "vitest";

import {
  commitOnTop,
  plantFakeClaude,
  reviewerResult,
  runAiReview,
  withoutOAuthToken,
} from "@/test/helpers/ai-review";
import { plantTree } from "@/test/helpers/gate-cli";

const sourceOfLines = (count: number) =>
  Array.from(
    { length: count },
    (_, index) => `export const entry${index + 1} = ${index + 1};\n`,
  ).join("");

test("pnpm gate ai-review asks the split-responsibility reviewer, handing it the diff, on a diff that grows a touched file from 390 to 410 lines", async () => {
  withoutOAuthToken();
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const tree = plantTree({ "lib/ledger.ts": sourceOfLines(390) });
  const { base, head } = commitOnTop(tree, {
    "lib/ledger.ts": sourceOfLines(410),
  });

  const { code, lines } = await runAiReview({ claude, tree, base, head });

  const [deployReadiness = "", splitResponsibility = ""] =
    claude.receivedStdins();
  expect({
    code,
    lastLine: lines.at(-1),
    reviewersAsked: claude.receivedStdins().length,
    deployReadinessFirst: /supabase migration/i.test(deployReadiness),
    secondIsAnotherReviewer:
      splitResponsibility.trim() !== "" &&
      !/supabase migration/i.test(splitResponsibility),
    diffHandedOver:
      splitResponsibility.includes("diff --git") &&
      splitResponsibility.includes("export const entry410 = 410;"),
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    reviewersAsked: 2,
    deployReadinessFirst: true,
    secondIsAnotherReviewer: true,
    diffHandedOver: true,
  });
}, 60_000);

test.each([
  {
    situation: "ends at exactly 400 lines, grown from 390",
    path: "lib/ledger.ts",
    before: sourceOfLines(390),
    after: sourceOfLines(400),
  },
  {
    situation: "stays at 450 lines with one line edited in place",
    path: "lib/ledger.ts",
    before: sourceOfLines(450),
    after: sourceOfLines(450).replace(
      "export const entry1 = 1;",
      "export const entry1 = 100;",
    ),
  },
  {
    situation: "shrinks from 450 to 440 lines",
    path: "lib/ledger.ts",
    before: sourceOfLines(450),
    after: sourceOfLines(440),
  },
  {
    situation: "is vendored agent tooling, grown from 390 to 410 lines",
    path: ".claude/skills/impeccable/scripts/impeccable",
    before: sourceOfLines(390),
    after: sourceOfLines(410),
  },
])(
  "pnpm gate ai-review asks only the deploy-readiness reviewer, not the split-responsibility one, on a diff where the touched file $situation",
  async ({ path, before, after }) => {
    withoutOAuthToken();
    const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
    const tree = plantTree({ [path]: before });
    const { base, head } = commitOnTop(tree, { [path]: after });

    const { code, lines } = await runAiReview({ claude, tree, base, head });

    expect({
      code,
      lastLine: lines.at(-1),
      reviewerPrompts: claude.receivedStdins(),
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewerPrompts: [expect.stringMatching(/supabase migration/i)],
    });
  },
  60_000,
);

test("pnpm gate ai-review hands the split-responsibility reviewer the project file's diff and nothing of the vendored file's, on a diff that grows both from 390 to 410 lines", async () => {
  withoutOAuthToken();
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const vendoredPath = ".claude/skills/impeccable/scripts/impeccable";
  const vendoredSourceOfLines = (count: number) =>
    sourceOfLines(count).replaceAll("entry", "vendoredEntry");
  const tree = plantTree({
    [vendoredPath]: vendoredSourceOfLines(390),
    "lib/ledger.ts": sourceOfLines(390),
  });
  const { base, head } = commitOnTop(tree, {
    [vendoredPath]: vendoredSourceOfLines(410),
    "lib/ledger.ts": sourceOfLines(410),
  });

  const { code } = await runAiReview({ claude, tree, base, head });

  const [, splitResponsibility = ""] = claude.receivedStdins();
  expect({
    code,
    projectDiffHandedOver:
      splitResponsibility.includes("diff --git a/lib/ledger.ts") &&
      splitResponsibility.includes("export const entry410 = 410;"),
    vendoredPathHandedOver: splitResponsibility.includes(vendoredPath),
    vendoredLinesHandedOver: splitResponsibility.includes("vendoredEntry"),
  }).toEqual({
    code: 0,
    projectDiffHandedOver: true,
    vendoredPathHandedOver: false,
    vendoredLinesHandedOver: false,
  });
}, 60_000);
