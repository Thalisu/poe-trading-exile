// @vitest-environment node
import { expect, test } from "vitest";

import {
  readWorkflow,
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
