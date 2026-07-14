# Repo Keeper

Keep your repos alive. Old side projects and client repos die quietly — dependencies rot,
the runtime goes end-of-life, the README stops matching the code, and one day the thing
won't install, build, or deploy. Repo Keeper is a CLI that fights that rot.

Three agents over one cheap repo scan:

- **Keeper (freshness)** — is this repo still alive? Detects outdated, deprecated, or
  vulnerable dependencies, an end-of-life runtime, a broken/missing lockfile, and missing
  build/start scripts. Produces a vitality report and a *safe* update plan (patch → minor
  first, changelog-aware, tests after each step). It proposes changes on a local branch — it
  never pushes or publishes.
- **Doc-Sync** — has the code drifted from the docs? Flags README commands, scripts, paths,
  and badges that no longer match reality, and regenerates an accurate README.
- **Security Auditor** — the five-check audit (secrets, personal-data flow, pre-deploy
  hardening, deep logic, attacker's view), verified to keep false positives low.

## Status

**v0.1 — all five milestones shipped.** Every command runs and is self-tested.

- [x] **M1** — project scaffold + shared scanner core (`keeper scan`)
- [x] **M2** — Keeper freshness (`keeper freshen`): EOL runtime (floor vs pin), vulnerabilities, outdated deps, missing scaffolding → verdict + safe update plan
- [x] **M3** — Doc-Sync (`keeper docs`): README-drift detection + accurate README regeneration
- [x] **M4** — Security Auditor (`keeper audit`): hardcoded secrets, exposed .env, browser-leaked secrets, vulnerable deps — verified, low false-positive (test/fixture matches auto-downgraded)
- [x] **M5** — Integration (`keeper report`): all three agents + one overall vitality verdict

## Usage

```
node bin/keeper.js report [path]   # the whole picture: freshness + docs + security + verdict
node bin/keeper.js scan    [path]  # cheap vital-signs scan
node bin/keeper.js freshen [path]  # dependency rot + EOL runtime + safe update plan
node bin/keeper.js docs    [path]  # README drift ( --write regenerates README.generated.md )
node bin/keeper.js audit   [path]  # security findings, most severe first
```

Add `--offline` to skip the `npm outdated`/`npm audit` network calls, `--json` for raw output.
Requires Node ≥ 18. No runtime dependencies; the core runs offline.

## Example

`keeper report` on a real repo gives one verdict and three sections:

```
VITALITY REPORT: your-repo    OVERALL: AT RISK
  freshness: AT RISK  ·  docs: 2 drift issue(s)  ·  security: 1 finding (1 crit, 0 high)
```

## Run the tests

```
npm test
```

## Design notes

- Node ESM, `node:test` only — no test framework, no runtime dependencies for the core.
- Every capability starts from one deterministic `scanRepo()` pass (stack, structure,
  manifest, vital signs) so the agents share a single cheap view of the repo.
- Network/`npm`/`git` calls are injectable, so the test suite stays fully offline.
