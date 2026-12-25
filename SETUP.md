# Setup

## Local development

The project uses pnpm only (`preinstall` refuses npm and yarn).

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

| Command         | What it runs                     |
| --------------- | -------------------------------- |
| `pnpm test`     | Unit suite (Vitest)              |
| `pnpm test:e2e` | E2E flows (Playwright, chromium) |
| `pnpm lint`     | ESLint                           |
| `pnpm build`    | Production build                 |

## One-time setup

Do this once when you set the repository up.

1. Add the `CLAUDE_CODE_OAUTH_TOKEN` repository Actions secret. Make the token with `claude setup-token`. If you leave it empty, the next feature pull request shows "AI review gate COULD NOT RUN" and names the secret.
2. Apply the versioned rulesets (`.github/rulesets/`) and the repository settings (`.github/repository-settings.json`):

   ```bash
   GITHUB_TOKEN=<admin token> GITHUB_REPOSITORY=<owner>/<repo> pnpm rulesets:apply
   ```

   It prints one line per ruleset and one for the settings (created, updated or unchanged), and it asks no confirmation. It stops and names the cause when the token is missing or lacks admin rights. It also names any active ruleset that has no versioned file, so you can version or delete it by hand. Re-run it after a merged rule change.

3. Allow `pull_request_target` for the source guard only (ADR 0008). GitHub blocks that event by default in public repositories, and without it no Release can merge. In **Settings → Actions → Policies**, or through the API:

   ```bash
   gh api --method POST -H "X-GitHub-Api-Version: 2026-03-10" "repos/<owner>/<repo>/actions/policies" --input - <<'JSON'
   {
     "name": "Allow pull_request_target for production-source-guard only",
     "enforcement": "active",
     "conditions": {
       "workflow_path": {
         "include": [".github/workflows/production-source-guard.yml"],
         "exclude": []
       }
     },
     "rules": [
       {
         "type": "restrict_action_events",
         "parameters": { "allowed_events": ["pull_request_target"] }
       }
     ]
   }
   JSON
   ```

4. In Vercel's project settings, set the production branch to `production`, so `development` deploys previews only. Vercel does not deploy `production` from Git (`vercel.json`): the `migrate` workflow does, after the migrations. Add its `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` secrets to the `production` environment, as [docs/hosting.md](docs/hosting.md#production-deployment) describes.
5. After the first apply, check by hand:
   - A pull request from a feature branch into `production` is refused: its `production-source-guard` status fails.
   - A pull request from a fork's `development` into `production` is refused the same way, even when it edits the workflows.
   - `development` offers squash merge only.
   - `production` offers merge commit only.
   - A direct push to `production` from another account is refused.
