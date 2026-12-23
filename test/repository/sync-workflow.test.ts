// @vitest-environment node
import { expect, test } from "vitest";

import { readWorkflow, type WorkflowStep } from "@/test/helpers/workflows";

test("runs every 8 hours and on demand, with a 6 hour timeout, on the production branch's code, with the write role's URL from SYNC_DATABASE_URL", () => {
  const workflow = readWorkflow("sync.yml");
  const steps = workflow.jobs?.sync?.steps ?? [];
  const checkout = steps.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );
  const syncStep = steps.find((step) => /\bpnpm sync\b/.test(step.run ?? ""));

  expect({
    crons: workflow.on?.schedule?.map((entry) => entry.cron),
    runsOnDemand: workflow.on ? "workflow_dispatch" in workflow.on : false,
    timeoutMinutes: workflow.jobs?.sync?.["timeout-minutes"],
    checkedOutRef: checkout?.with?.ref,
    syncDatabaseUrl: syncStep?.env?.DATABASE_URL,
  }).toEqual({
    crons: ["7 */8 * * *"],
    runsOnDemand: true,
    timeoutMinutes: 360,
    checkedOutRef: "production",
    syncDatabaseUrl: "${{ secrets.SYNC_DATABASE_URL }}",
  });
});

test("never overlaps two sync runs nor cancels one in progress, on any ref", () => {
  const workflow = readWorkflow("sync.yml");

  expect(workflow.concurrency).toEqual({
    group: "sync",
    "cancel-in-progress": false,
  });
});

const jobToken = /\$\{\{\s*(?:github\.token|secrets\.GITHUB_TOKEN)\s*\}\}/;

const callsEnableWithJobToken = (step: WorkflowStep): boolean => {
  const run = step.run ?? "";
  const env = Object.values(step.env ?? {}).map(String);
  return (
    /(?:--method|--request|-X)[\s=]+PUT\b/.test(run) &&
    /repos\/(?:\$\{\{\s*github\.repository\s*\}\}|\$\{?GITHUB_REPOSITORY\}?)\/actions\/workflows\/sync\.yml\/enable\b/.test(
      run,
    ) &&
    [run, ...env].some((text) => jobToken.test(text))
  );
};

test("re-enables its own schedule through the GitHub API on every run, from an independent job that alone holds actions write", () => {
  const workflow = readWorkflow("sync.yml");
  const jobs = workflow.jobs ?? {};
  const keepEnabled = jobs["keep-enabled"];

  expect({
    topLevelPermissions: workflow.permissions,
    keepEnabledNeeds: keepEnabled?.needs,
    keepEnabledPermissions: keepEnabled?.permissions,
    keepEnabledCallsEnable: (keepEnabled?.steps ?? []).some(
      callsEnableWithJobToken,
    ),
    syncPermissions: jobs.sync?.permissions,
    jobsWithActionsWrite: Object.entries(jobs)
      .filter(
        ([, job]) =>
          job.permissions === "write-all" ||
          (typeof job.permissions === "object" &&
            job.permissions.actions === "write"),
      )
      .map(([name]) => name),
  }).toEqual({
    topLevelPermissions: {},
    keepEnabledNeeds: undefined,
    keepEnabledPermissions: { actions: "write" },
    keepEnabledCallsEnable: true,
    syncPermissions: { contents: "read" },
    jobsWithActionsWrite: ["keep-enabled"],
  });
});
