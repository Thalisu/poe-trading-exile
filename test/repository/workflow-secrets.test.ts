// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { atRepositoryRoot } from "@/test/helpers/repository-root";
import { listWorkflowFiles, readWorkflow } from "@/test/helpers/workflows";

// GitHub provides GITHUB_TOKEN to every run, so nobody sets it up.
const secretsReadBy = (fileName: string): string[] =>
  [
    ...JSON.stringify(readWorkflow(fileName)).matchAll(
      /\bsecrets\.(?!GITHUB_TOKEN\b)(\w+)/g,
    ),
  ].map(([, name]) => name);

test("every secret a workflow reads is named in docs/hosting.md or SETUP.md, so a fresh setup provides it before the workflow runs", () => {
  const secrets = [...new Set(listWorkflowFiles().flatMap(secretsReadBy))];
  const documentedNames = new Set(
    ["docs/hosting.md", "SETUP.md"].flatMap(
      (name) =>
        readFileSync(atRepositoryRoot(name), "utf8").match(/\w+/g) ?? [],
    ),
  );

  const undocumentedSecrets = secrets.filter(
    (name) => !documentedNames.has(name),
  );

  expect(secrets).not.toHaveLength(0);
  expect(undocumentedSecrets).toEqual([]);
});
