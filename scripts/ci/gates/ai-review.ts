import { parseAnswer } from "../ai-review/answer.ts";
import { askReviewer } from "../ai-review/claude.ts";
import { readChangedFiles, readPullRequestDiff } from "../ai-review/diff.ts";
import type { Finding } from "../ai-review/review.ts";
import { reviewFilePath, writeReviewRecord } from "../ai-review/review-file.ts";
import { mandatoryPathWarnings, reviewersFor } from "../ai-review/reviewers.ts";
import {
  readPullRequestCommits,
  readPullRequestOrigin,
  type PullRequestOrigin,
} from "../lib/pull-request-event.ts";
import type { Gate, SkippedOutcome } from "./types.ts";

const SKIP_REASONS: {
  readonly [
    K in Exclude<PullRequestOrigin, { kind: "repository" }>["kind"]
  ]: string;
} = {
  fork: "skipped for a fork pull request; push the branch to the repository to get it reviewed",
  dependabot: "skipped for a Dependabot pull request",
};

export const gate: Gate<"ai-review"> = {
  id: "ai-review",
  title: "AI review",
  requires: [],
  async check(ctx) {
    const origin = await readPullRequestOrigin(ctx);
    if (origin.kind !== "repository") {
      const skipped: SkippedOutcome = {
        kind: "skipped",
        reason: SKIP_REASONS[origin.kind],
      };
      await writeReviewRecord({
        path: reviewFilePath(ctx.env),
        record: skipped,
      });
      return skipped;
    }
    const oauthToken = ctx.env.CLAUDE_CODE_OAUTH_TOKEN;
    if (!oauthToken) {
      return { kind: "cannot-run", cause: "CLAUDE_CODE_OAUTH_TOKEN is empty" };
    }
    const reviewPath = reviewFilePath(ctx.env);
    const { number, base, head } = await readPullRequestCommits(ctx);
    const changed = await readChangedFiles(ctx, { base, head });
    const warnings = mandatoryPathWarnings(await ctx.files([]));
    const findings: Finding[] = [];
    for (const reviewer of reviewersFor(changed)) {
      const diff = await readPullRequestDiff(ctx, {
        base,
        head,
        ignoredPrefixes: reviewer.ignoredPrefixes,
      });
      const stdout = await askReviewer(ctx, { reviewer, diff, oauthToken });
      findings.push(...parseAnswer({ reviewer: reviewer.id, stdout }));
    }
    await writeReviewRecord({
      path: reviewPath,
      record: {
        kind: "reviewed",
        review: { pullRequest: number, base, head, findings },
      },
    });
    return { kind: "clean", warnings };
  },
};
