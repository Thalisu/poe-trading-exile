import { matchesGlob } from "node:path";

import { VENDORED_PREFIXES } from "../lib/vendored.ts";
import type { ReviewedFile } from "./diff.ts";

/** Reviewer ids in run order. */
const REVIEWER_IDS = [
  "deploy-readiness",
  "testing-policy",
  "split-responsibility",
  "sync-resumability",
] as const;
export type ReviewerId = (typeof REVIEWER_IDS)[number];

/** Narrows an unknown value read back from the Review file to a ReviewerId. */
export function isReviewerId(value: unknown): value is ReviewerId {
  return REVIEWER_IDS.some((id) => id === value);
}

export type ReviewerScope =
  | { readonly kind: "every-pull-request" }
  | {
      readonly kind: "mandatory-paths";
      readonly paths: readonly [string, ...string[]];
    }
  | { readonly kind: "file-grows-past"; readonly lines: number };

export type Reviewer = {
  readonly id: ReviewerId;
  readonly prompt: string;
  /** Repository files appended to stdin after the prompt; the reviewer runs with --tools "" and can read nothing itself. */
  readonly references: readonly string[];
  readonly scope: ReviewerScope;
  /** Path prefixes this reviewer does not judge: their files are left out of the diff it is handed. */
  readonly ignoredPrefixes?: readonly string[];
};

const REVIEWERS: { readonly [Id in ReviewerId]: Omit<Reviewer, "id"> } = {
  "deploy-readiness": {
    prompt: "scripts/ci/ai-review/reviewers/deploy-readiness.md",
    references: ["docs/hosting.md", "SETUP.md"],
    scope: { kind: "every-pull-request" },
  },
  "testing-policy": {
    prompt: "scripts/ci/ai-review/reviewers/testing-policy.md",
    references: [".claude/testing-policy/policy.md"],
    scope: {
      kind: "mandatory-paths",
      paths: [
        "**/*.test.ts",
        "**/*.test.tsx",
        "test/helpers/**",
        "test/mocks/**",
        "test/factories/**",
        "test/fixtures/**",
        "e2e/*.spec.ts",
        "e2e/pages/**",
        "e2e/data/**",
        "e2e/backend/**",
        "e2e/fixtures/**",
      ],
    },
  },
  "split-responsibility": {
    prompt: "scripts/ci/ai-review/reviewers/split-responsibility.md",
    references: [],
    scope: { kind: "file-grows-past", lines: 400 },
    ignoredPrefixes: VENDORED_PREFIXES,
  },
  "sync-resumability": {
    prompt: "scripts/ci/ai-review/reviewers/sync-resumability.md",
    references: [],
    scope: {
      kind: "mandatory-paths",
      paths: ["src/sync/**", ".github/workflows/sync.yml"],
    },
  },
};

function matches(path: string, pattern: string): boolean {
  return matchesGlob(path, pattern);
}

function meetsScope(
  scope: ReviewerScope,
  changed: readonly ReviewedFile[],
): boolean {
  switch (scope.kind) {
    case "every-pull-request":
      return true;
    case "mandatory-paths":
      return changed.some((file) =>
        scope.paths.some((pattern) => matches(file.path, pattern)),
      );
    case "file-grows-past":
      return changed.some(
        ({ lines }) =>
          lines.kind === "text" &&
          lines.atHead > lines.atBase &&
          lines.atHead > scope.lines,
      );
    default: {
      const _exhaustive: never = scope;
      return _exhaustive;
    }
  }
}

/** Returns, in REVIEWER_IDS order, every reviewer whose scope the change meets: every-pull-request always; mandatory-paths when a changed path matches one of its paths; file-grows-past when a text file has more lines at head than at base and more than `lines` at head. A file under a reviewer's `ignoredPrefixes` does not count towards its scope. */
export function reviewersFor(
  changed: readonly ReviewedFile[],
): readonly Reviewer[] {
  return REVIEWER_IDS.filter((id) => {
    const { scope, ignoredPrefixes = [] } = REVIEWERS[id];
    const judged = changed.filter(
      ({ path }) => !ignoredPrefixes.some((prefix) => path.startsWith(prefix)),
    );
    return meetsScope(scope, judged);
  }).map((id) => ({ id, ...REVIEWERS[id] }));
}

/** Returns one line per mandatory path, across every reviewer, that matches none of `trackedFiles`, naming the reviewer and the path, e.g. `testing-policy: mandatory path e2e/pages/** matches no tracked file`. Uses the same matcher as reviewersFor. */
export function mandatoryPathWarnings(
  trackedFiles: readonly string[],
): readonly string[] {
  return REVIEWER_IDS.flatMap((id) => {
    const { scope } = REVIEWERS[id];
    if (scope.kind !== "mandatory-paths") return [];
    return scope.paths
      .filter((pattern) => !trackedFiles.some((file) => matches(file, pattern)))
      .map(
        (pattern) => `${id}: mandatory path ${pattern} matches no tracked file`,
      );
  });
}
