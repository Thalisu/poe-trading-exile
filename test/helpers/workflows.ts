import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

export type WorkflowStep = {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
};

export type WorkflowPermissions = Record<string, string> | string;

export type WorkflowJob = {
  if?: string;
  environment?: string | { name?: string; url?: string };
  "runs-on"?: unknown;
  "timeout-minutes"?: number;
  needs?: string | string[];
  permissions?: WorkflowPermissions;
  env?: Record<string, string>;
  steps?: WorkflowStep[];
};

export type WorkflowConcurrency =
  string | { group?: string; "cancel-in-progress"?: unknown };

export type WorkflowEventFilter = {
  branches?: string[];
  types?: string[];
} | null;

export type WorkflowTriggers = {
  schedule?: { cron?: string }[];
  workflow_dispatch?: WorkflowEventFilter;
  pull_request?: WorkflowEventFilter;
  pull_request_target?: WorkflowEventFilter;
  push?: WorkflowEventFilter;
};

export type Workflow = {
  concurrency?: WorkflowConcurrency;
  permissions?: WorkflowPermissions;
  on?: WorkflowTriggers;
  env?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
};

/** Parses a GitHub Actions workflow under `.github/workflows/`, for tests that read CI configuration as data. */
export const readWorkflow = (fileName: string): Workflow =>
  parse(
    readFileSync(atRepositoryRoot(`.github/workflows/${fileName}`), "utf8"),
  );

export type CompositeAction = {
  runs?: { using?: string; steps?: WorkflowStep[] };
};

/** Parses a local action's `action.yml` under `.github/actions/<name>/`, or returns `undefined` when the action does not exist. */
export const readLocalAction = (name: string): CompositeAction | undefined => {
  const path = atRepositoryRoot(`.github/actions/${name}/action.yml`);

  return existsSync(path) ? parse(readFileSync(path, "utf8")) : undefined;
};

/** Lists the workflow file names under `.github/workflows/`, so a test covers every workflow without naming them. */
export const listWorkflowFiles = (): string[] =>
  readdirSync(atRepositoryRoot(".github/workflows"))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();

/** Returns a step's `run` text trimmed, or `""` for a step that runs no shell command. */
export const stepRun = (step: WorkflowStep): string => (step.run ?? "").trim();

const unitSuiteRuns = new Set([
  "pnpm test",
  "pnpm test:coverage",
  "pnpm gate mutation-testing",
]);

/**
 * Tells whether a step runs the unit suite: `pnpm test`, `pnpm test:coverage`, or
 * `pnpm gate mutation-testing`, whose Stryker initial run executes the whole suite.
 */
export const runsUnitSuite = (step: WorkflowStep): boolean =>
  unitSuiteRuns.has(stepRun(step));

/** Lists, sorted, the ids of the workflow's jobs that have a step running the unit suite. */
export const jobsRunningUnitSuite = (workflow: Workflow): string[] =>
  Object.entries(workflow.jobs ?? {})
    .filter(([, job]) => (job.steps ?? []).some(runsUnitSuite))
    .map(([id]) => id)
    .sort();

/** Reads the `fetch-depth` input of a job's `actions/checkout` step, or `undefined` when it sets none. */
export const checkoutFetchDepth = (steps: WorkflowStep[]): unknown =>
  steps.find((step) => step.uses?.startsWith("actions/checkout@"))?.with?.[
    "fetch-depth"
  ];

/** Finds the first step whose `uses` is a local action GitHub resolves (`$/.github/actions/<name>`, the self-repository syntax workflow-lint requires, or `./.github/actions/<name>`), with its index and the action name. */
export const localActionStep = (
  steps: WorkflowStep[],
): { index: number; name: string } | undefined => {
  for (const [index, step] of steps.entries()) {
    const match = /^(?:\.|\$)\/\.github\/actions\/([^/\s]+)\/?$/.exec(
      step.uses ?? "",
    );
    if (match) return { index, name: match[1] };
  }
  return undefined;
};
