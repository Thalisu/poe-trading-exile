// @vitest-environment node
import { expect, test } from "vitest";

import { readJsonAtRoot } from "@/test/helpers/repository-root";
import {
  readWorkflow,
  stepRun,
  type WorkflowJob,
  type WorkflowStep,
} from "@/test/helpers/workflows";

const migrationsSecret = /\$\{\{\s*secrets\.MIGRATIONS_DATABASE_URL\s*\}\}/;

const pushesMigrationsToHostedDatabase = (step: WorkflowStep): boolean => {
  const run = step.run ?? "";
  if (!/(?:^|[\s;&|])(?:pnpm exec )?supabase db push\b/m.test(run)) {
    return false;
  }
  const inlineUrl = new RegExp(`--remote=["']?${migrationsSecret.source}`).test(
    run,
  );
  const envUrl =
    /--remote="?\$\{?MIGRATIONS_DATABASE_URL\}?"?/.test(run) &&
    migrationsSecret.test(String(step.env?.MIGRATIONS_DATABASE_URL ?? ""));
  const confirmsWithoutTerminal =
    /(?:^|\s)--yes\b/.test(run) ||
    /^(?:1|true)$/i.test(String(step.env?.SUPABASE_YES ?? ""));
  return (inlineUrl || envUrl) && confirmsWithoutTerminal;
};

const environmentName = (job: WorkflowJob | undefined): string | undefined =>
  typeof job?.environment === "object"
    ? job.environment.name
    : job?.environment;

test("applies the migrations to the hosted database on every push to production, from the production environment's secret, in a concurrency group of its own", () => {
  const workflow = readWorkflow("migrate.yml");
  const migrate = workflow.jobs?.migrate;
  const steps = migrate?.steps ?? [];
  const checkout = steps.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );

  expect({
    triggers: Object.keys(workflow.on ?? {}),
    pushBranches: workflow.on?.push?.branches,
    concurrency: workflow.concurrency,
    environment: environmentName(migrate),
    checksOutPushedCommit:
      checkout !== undefined && checkout.with?.ref === undefined,
    pushesMigrations: steps.some(pushesMigrationsToHostedDatabase),
  }).toEqual({
    triggers: ["push"],
    pushBranches: ["production"],
    concurrency: { group: "migrate", "cancel-in-progress": false },
    environment: "production",
    checksOutPushedCommit: true,
    pushesMigrations: true,
  });
});

const vercelDeploy = /\bvercel(?:@\S+)?\s+deploy\b/;

const deploysToProductionWithPinnedCli = (step: WorkflowStep): boolean =>
  /\bvercel@\d+\.\d+\.\d+\s+deploy\b(?=.*\s--prod(?:\s|$))(?=.*\s--yes(?:\s|$))/m.test(
    stepRun(step),
  );

test("starts the site's production deploy only after the migrations were applied", () => {
  const steps = readWorkflow("migrate.yml").jobs?.migrate?.steps ?? [];
  const pushIndex = steps.findIndex(pushesMigrationsToHostedDatabase);
  const deployIndex = steps.findIndex((step) =>
    vercelDeploy.test(stepRun(step)),
  );
  const push = steps[pushIndex] ?? {};
  const deploy = steps[deployIndex] ?? {};

  expect({
    vercelConfig: readJsonAtRoot("vercel.json"),
    deploysToProduction: deploysToProductionWithPinnedCli(deploy),
    deployEnv: deploy.env,
    deploysAfterMigrations: pushIndex !== -1 && deployIndex > pushIndex,
    deployCondition: deploy.if,
    failedMigrationsStopTheJob: !("continue-on-error" in push),
  }).toMatchObject({
    vercelConfig: { git: { deploymentEnabled: { production: false } } },
    deploysToProduction: true,
    deployEnv: {
      VERCEL_TOKEN: "${{ secrets.VERCEL_TOKEN }}",
      VERCEL_ORG_ID: "${{ secrets.VERCEL_ORG_ID }}",
      VERCEL_PROJECT_ID: "${{ secrets.VERCEL_PROJECT_ID }}",
    },
    deploysAfterMigrations: true,
    deployCondition: undefined,
    failedMigrationsStopTheJob: true,
  });
});
