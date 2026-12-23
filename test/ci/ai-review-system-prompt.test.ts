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

test("pnpm gate ai-review replaces the CLI's default system prompt with one saying there are no tools, for each of the four reviewers a diff asks", async () => {
  withoutOAuthToken();
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const tree = plantTree({ "src/sync/worker.test.ts": "fixture\n" });
  const { base, head } = commitOnTop(tree, {
    "src/sync/worker.test.ts": "fixture\n".repeat(410),
  });

  const { code, lines } = await runAiReview({ claude, tree, base, head });

  const saysNoTools = expect.stringMatching(/\bno tools\b/i);
  expect({
    code,
    lastLine: lines.at(-1),
    systemPrompts: claude.receivedSystemPrompts(),
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    systemPrompts: [saysNoTools, saysNoTools, saysNoTools, saysNoTools],
  });
}, 60_000);
