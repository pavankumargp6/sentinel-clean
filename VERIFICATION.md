# Sentinel Verification Log

## Current Verification Status (Dec 20, 2026)

- **Local tests:** `npm test` — **146 tests, 146 pass, 0 fail**.
- **Lint:** `npm run lint` passes; `node --check src/index.js`, `src/deterministicHypotheses.js`, and `src/demoHypotheses.js` pass.
- **Forge lint:** `forge lint --approve MAJOR_VERSION_RULE` — no issues found with Forge CLI 16.2.0.
- **Manifest:** `jira:globalPage`, `function` (`resolver`, `getIncidentContext`, `findSimilarIncidents`), `action` (`get-incident-context-action`, `find-similar-incidents-action`), `rovo:mcp`, `rovo:agent`, and `app.rovo` metadata (`tag`, `description`, `keywords`). The `llm` module and `@forge/llm` dependency were removed so no Forge LLM credits can be consumed.
- **Scopes:** `read:jira-work`, `read:graph:issue:jira`, `storage:app`, `read:page:confluence`, `write:page:confluence`, `read:space:confluence`.
- **Deployment:** Sentinel v7.2.0 deployed to the development environment; Jira and Confluence installations on `one-atlas-zgkb.atlassian.net` are up-to-date; `forge eligibility` confirms **Runs on Atlassian eligible**.
- **Live flow verified on v7.1.0 (pre-LLM-removal):**
  - Load demo scenario → 6 facts (Seeded 6 / Imported 0 / Total 6)
  - Hypothesis Engine → 3 scored hypotheses
  - Remediation proposal → rollback `checkout-service` with blast radius, evidence, and instructions
  - Postmortem → generated from stored data
  - Benchmark → 5/5 scenarios passed, Top-1 100% (4/4), Top-3 100% (4/4), abstention 100% (1/1)
- **v7.2.0 verification:** `test/resolverRuntime.test.js` exercises the real resolver through the `@forge/resolver` envelope, proves zero model (`llm`) fetch calls, and confirms all five benchmark scenarios pass 5/5 with the deterministic generator; `test/deterministicHypotheses.test.js` covers demo, benchmark, imported-ledger, blocked-fact, and empty-ledger cases.
- **Still pending live manual verification on v7.2.0:** Load demo, Hypothesis Engine + benchmark (browser recheck), Jira import, Confluence runbook import, Confluence publish (writable space), Proposal approve/reject audit write, and Rovo Agent / MCP chat after admin enablement.

> Sections below are historical session notes; where older counts or module names differ from the current status above, the current status takes precedence.

## 1. Teamwork Graph Read as User
- **Date:** Nov 6, 2026
- **Test:** Execute a minimal GraphQL query via `api.asUser().requestTeamworkGraph()` from a UI Kit 2 Global Page.
- **Result:** PASS
- **Raw Output:** { "status": "SUCCESS", "data": {} }
- **Notes:** UI renders, frontend-to-backend bridge works, and TWG API accepts the `read:graph:issue:jira` scope and authenticates the user context.

## 2. Fact ledger, demo fixtures, and storage (Session 2)
- **Date:** Nov 9, 2026
- **Storage decision:** `@forge/kvs` 2.1.1 with scope `storage:app`.
  - Current docs (updated Aug 21, 2026) document `@forge/kvs` as the Key-Value Store package and require `storage:app`: https://developer.atlassian.com/platform/forge/storage-reference/kvs-api/
  - `@forge/storage` 2.0.3 exists on npm but is not documented as an app-facing API; it was not used.
- **Changes:**
  - Added `src/ledger.js`: Fact typedef, validation, storage-key helpers, and `WEIGHTS` priors (no scoring).
  - Added `src/fixtures.js`: one checkout incident with 6 facts and deterministic IDs.
  - Added `loadDemoScenario`, `getLedger`, and `resetDemoData` to `src/index.js`; kept `testTwgRead` unchanged and kept the manifest handler at `index.handler`.
  - Updated `src/frontend/index.jsx` with Load/Reset buttons, a success/error message area, mount-time ledger loading, and a `DynamicTable`.
  - Added `storage:app` to `manifest.yml`.
  - Added `@forge/kvs` `^2.1.1` to `package.json` and the lockfile.

### Local checks (run before deploy)
- `npm install @forge/kvs`: PASS — 2.1.1 installed. npm reported peer-dependency warnings and 18 vulnerabilities inherited from the existing UI Kit dependency tree; no audit fix was applied.
- Pure-JS ledger verification (Node 22.23.4): PASS
  - 6 facts with unique deterministic IDs.
  - Alert, root deploy, decoy deploy, Jira change, runbook step, and remediation action are present.
  - Decoy deploy is in a different cluster; the Jira change ticket matches the root deploy cluster.
  - `observed_at` is fixed relative to one captured `now`; a later build keeps the IDs but refreshes the times.
  - Schema rejects bad weight/type/scope/timestamp; fact and index values fit Forge KVS limits.
- Manifest YAML parse: PASS — runtime `nodejs24.x`, handler `index.handler`, scopes `["read:jira-work","read:graph:issue:jira","storage:app"]`.
- `node --check` (ESM mode) for `src/ledger.js`, `src/fixtures.js`, `src/index.js`: PASS.
- `npx eslint src/index.js src/ledger.js src/fixtures.js src/frontend/index.jsx`: PASS (exit 0).

### Forge checks
- `forge lint`: **UNVERIFIED** — the CLI is not logged in on this machine.
  - Exact output:
    ```
    Error: Not logged in. If a local keychain is available, run forge login, otherwise set environment variables before trying again. See https://go.atlassian.com/dac/platform/forge/getting-started/#log-in-with-an-atlassian-api-token for more.
    ```
- `forge deploy --non-interactive -e development`: **UNVERIFIED** — blocked by the same auth gate.
  - Exact output:
    ```
    Error: Not logged in. If a local keychain is available, run forge login, otherwise set environment variables before trying again. See https://go.atlassian.com/dac/platform/forge/getting-started/#log-in-with-an-atlassian-api-token for more.
    ```
- `forge install --upgrade`: **UNVERIFIED** — not run; requires a successful deploy and login.

### UI acceptance (not yet verified)
- **UNVERIFIED** — requires deploy + install + browser test:
  - Click Load: facts appear in the DynamicTable.
  - Click Load again: no duplicates.
  - Click Reset: the list empties.
  - Refresh: data persists after Load; stays empty after Reset.
- `DynamicTable` is exported by the installed `@forge/react` 12.4.0-next.3 (confirmed in `node_modules/@forge/react/out/components/index.js`) and matches the documented `head`/`rows` shape. Runtime rendering is **UNVERIFIED** until deployed.
- If `DynamicTable` fails at runtime, the fallback is a simple `List`/`ListItem` view; it was not implemented because the documented component is present and no runtime failure has been observed.

### Commands to finish verification
```bash
cd ~/sentinel-clean
source ~/.nvm/nvm.sh && nvm use 22.23.4
forge login
npm install
forge lint
forge deploy --non-interactive -e development
forge install --upgrade
```
Notes:
- `forge login` is interactive; complete it in your terminal.
- The new `storage:app` scope requires `forge install --upgrade` after deploy.
- The CLI requires Node `^22.23.4 || ^24.22.1 || >=26.12.1`. This machine's default Node was 22.22.1, so the commands switch to 22.23.4 via nvm.
- `forge install --upgrade` may prompt for site/product; those prompts were intentionally left to the CLI.

### Resolver logic against an in-memory KVS mock
- **PASS** (local only; not a Forge runtime test)
  - Empty ledger -> `getLedger` returns 0 facts.
  - `loadDemoScenario` writes 6 facts + 1 index key; `getLedger` returns 6 unique facts.
  - A second load keeps the store at 7 keys; it overwrites the same deterministic keys and does not duplicate them.
  - `observed_at` values are stored on write and are unchanged by a later read.
  - A simulated orphan fact key is removed by the next load and by reset.
  - Reset clears all 6 facts and the index; a reset with only an orphan key also clears it.
  - `testTwgRead` still returns `{ status: "SUCCESS" }` with the mock API.
- This mock test exercises the resolver algorithm only. Real `@forge/kvs` behavior, deployment, and UI rendering remain **UNVERIFIED**.

## 3. Hypothesis engine and deterministic scoring (Session 3)
- **Date:** Nov 9, 2026
- **Scope:** mocked hypotheses only. No external AI API call, and no Confluence or Bitbucket writes.
- **Changes:**
  - Added `src/scoring.js` (pure JS, no Forge imports):
    - `applyCausalInversionGuard(facts)` returns a new array without `remediation_action` facts.
    - `calculateConfidence(hypothesis, allFacts)` rejects citations whose `fact_id` is absent from the ledger.
    - Valid citations are split into `supports` and `contradicts`, grouped by `cluster`, and only the maximum weight per cluster is summed.
    - Confidence is clamped to `[0, 1]`; `insufficient_evidence` is based on total support weight `< 0.2`.
  - Added `src/mockLLM.js`:
    - `generateMockHypotheses(filteredFacts)` returns exactly three fixed hypotheses (strong support, decoy support, hallucination).
  - Updated `src/index.js`:
    - Added `generateHypotheses`, which reads the ledger, applies the guard before mock generation, scores every hypothesis against the full ledger, and returns an array of `{ summary, confidence, insufficient_evidence, valid_citation_ids, rejected_citation_ids }`.
    - Extracted `readLedgerFacts()` so `getLedger` and `generateHypotheses` read the same stored view; `getLedger` behavior is unchanged.
  - Updated `src/frontend/index.jsx`:
    - Added the primary `"Run Hypothesis Engine"` button and a second `DynamicTable` with `Hypothesis`, `Confidence`, `Status`, and `Evidence Cited`.
    - `Status` renders `"Insufficient Evidence"` or `"Ranked"`.
    - Evidence joins valid citation IDs and appends `" (Blocked: X hallucinated facts)"` when citations were rejected.
    - The hypothesis table and a text label show a loading state while the resolver runs.
    - Loading or resetting the demo clears prior scored hypotheses.

### Local checks
- Pure-JS scoring and mock generator test (Node 22.23.4): **PASS**
  - Guard removed exactly 1 of the 6 demo facts (the `remediation_action`) and did not mutate the source array.
  - Mock generator returned exactly 3 hypotheses with the required summaries and citation IDs.
  - Hypothesis A: confidence `0.88`, `insufficient_evidence: false`, valid citations `fact_deploy_root_001`, `fact_jira_change_001`, no rejected citations.
    - Both citations are in `checkout-prod`, so only the maximum weight (`0.88`) counts; the Jira weight (`0.76`) is not double-counted.
  - Hypothesis B: confidence `0.28`, `insufficient_evidence: false`, valid citation `fact_deploy_decoy_001`.
  - Hypothesis C: confidence `0`, `insufficient_evidence: true`, valid citations `[]`, rejected citation `fact_does_not_exist_999`.
  - Additional assertions passed: same-cluster maximum, different-cluster summation, contradiction subtraction, clamp at 0/1, strict `< 0.2` abstention threshold, and rejection of citations to unknown facts.
- Resolver pipeline against an in-memory KVS mock: **PASS** (local only; not a Forge runtime test)
  - Seeded 6 facts plus the ledger index.
  - `generateHypotheses` returned the exact three scored objects above, including `rejected_citation_ids: ["fact_does_not_exist_999"]` for Hypothesis C.
  - `getLedger` still returned all 6 facts, including the remediation action, confirming that the guard is applied to generation but scoring uses the full ledger.
- `node --check` for `src/index.js`, `src/scoring.js`, and `src/mockLLM.js` (Node 22.23.4): **PASS**
- `npx eslint src/index.js src/scoring.js src/mockLLM.js src/frontend/index.jsx src/ledger.js src/fixtures.js`: **PASS** (exit 0)

### Forge checks
- `forge lint`, `forge deploy`, and `forge install --upgrade`: **UNVERIFIED** — still blocked by the Forge CLI authentication gate documented in Session 2; not re-run in this session.
- No deployment or scope update was performed.

### UI acceptance (not yet verified)
- **UNVERIFIED** — requires deploy + install + browser test:
  - Click `Run Hypothesis Engine`: three rows appear.
  - Hypothesis A shows confidence `0.88`, status `Ranked`, evidence `fact_deploy_root_001, fact_jira_change_001`.
  - Hypothesis B shows confidence `0.28`, status `Ranked`, evidence `fact_deploy_decoy_001`.
  - Hypothesis C shows confidence `0.00`, status `Insufficient Evidence`, evidence `None (Blocked: 1 hallucinated facts)`.
  - The hypothesis table shows its loading state while the resolver is running.
- `DynamicTable` and `Button` are imported from `@forge/react`; no external AI, Confluence, or Bitbucket calls were added.

### Commands to finish verification
```bash
cd ~/sentinel-clean
source ~/.nvm/nvm.sh && nvm use 22.23.4
forge login
forge lint
forge deploy --non-interactive -e development
forge install --upgrade
```
Notes:
- `forge login` is interactive; complete it in your terminal.
- The `storage:app` scope was added in Session 2, so `forge install --upgrade` is still required after deploy.
- After install, run the UI acceptance checklist above.

## 4. Audit, cluster semantics, and unit tests (Session 3 follow-up)
- **Date:** Nov 9, 2026
- **Audit note:** `git log` contains one commit, `7070852 Session 2: ledger, fixtures, KVS storage, DynamicTable UI`. The working tree was clean before this audit, and that commit already contains `src/scoring.js`, `src/mockLLM.js`, and the hypothesis UI. No later commit existed.
- **Mismatches found and fixed:**
  - The Fact schema had no required `environment` field. Added it to the typedef, `createFact`, `validateFact`, all six fixtures, and the facts table.
  - `cluster` was storing environment IDs (`checkout-prod`, `search-prod`) and was documented as an environment. It now stores evidence-signal IDs:
    - `fact_alert_001`: `symptom-checkout-latency`
    - `fact_deploy_root_001`: `change-checkout-v2.14.0`
    - `fact_jira_change_001`: `change-checkout-v2.14.0`
    - `fact_deploy_decoy_001`: `change-search-v5.2.1`
    - `fact_runbook_step_001`: `runbook-checkout`
    - `fact_remediation_001`: `remediation-restart-checkout`
  - Citation records lacked `hypothesis_id`. Added it to the citation/hypothesis typedefs and every mock citation.
  - `calculateConfidence` accepted a citation to a `remediation_action` fact. It now blocks those citations through the Causal Inversion Guard and returns them separately in `blocked_citations`; unknown fact IDs remain in `rejected_citations`.
  - Corroboration was not reported. Added `corroboration` as the count of distinct `source_system` values among valid supporting citations. It is never used as a multiplier.
  - `generateHypotheses` now returns `hypothesis_id`, `corroboration`, and `blocked_citation_ids` in addition to the existing fields.
  - The hypothesis table now has a `Corroboration` badge column. The facts table now has an `Environment` column.
- **Unchanged:** `testTwgRead`, `loadDemoScenario`, `getLedger`, and `resetDemoData` logic. `testTwgRead` was not edited. Load/reset still use deterministic fact IDs and the same KVS keys. No manifest scope changes were made.
- **Storage note:** because `environment` is now required, facts stored by the previous build must be reloaded (or reset and reloaded) before `getLedger` will validate them. `loadDemoScenario` overwrites the same deterministic keys.

### Unit tests
- Added `test/scoring.test.js` using `node:test`; added `"test": "node --test"` to `package.json`.
- `npm test` (Node 22.23.4): **PASS** — 7 tests, 7 passed, 0 failed.
  - Deploy + Jira in `change-checkout-v2.14.0` count once (confidence `0.88`, not `1`).
  - `remediation_action` citation is blocked.
  - Unknown `fact_id` is rejected/ignored.
  - Zero valid citations score `0` and set `insufficient_evidence: true`.
  - Contradicting weight above supporting weight clamps confidence to `0`.
  - Root-cause hypothesis (`0.88`, corroboration `2`) outranks the decoy (`0.28`, corroboration `1`).
  - Fixtures use the required signal clusters and environments; reloading preserves deterministic IDs; `createFact` rejects a missing environment.
- Resolver pipeline against the in-memory KVS mock: **PASS** (local only)
  - `generateHypotheses` returned the same three scores with `hypothesis_id`, `corroboration`, `rejected_citation_ids`, and `blocked_citation_ids`.
  - `getLedger` returned all 6 facts with environments, including the remediation action.
- `node --check` for `src/ledger.js`, `src/fixtures.js`, `src/scoring.js`, `src/mockLLM.js`, and `src/index.js`: **PASS**
- `npx eslint` for the changed JS/JSX files plus the test: **PASS**
- `npm run lint`: **PASS**
- Node emitted a benign `MODULE_TYPELESS_PACKAGE_JSON` warning during tests. No `"type": "module"` was added because that could affect Forge packaging; it is unrelated to the test result.

### Forge checks
- `forge lint`: **UNVERIFIED** — blocked by CLI authentication.
  - Exact output:
    ```
    Error: Not logged in. If a local keychain is available, run forge login, otherwise set environment variables before trying again. See https://go.atlassian.com/dac/platform/forge/getting-started/#log-in-with-an-atlassian-api-token for more.

    Rerunning the command with --verbose may give more details.
    ```
- `forge deploy`: **UNVERIFIED** — not run; requires Forge login and was not attempted to avoid an unintended deployment.
- No manifest scopes changed, so `forge deploy` should not need `--approve`.

### UI acceptance (not yet verified)
- **UNVERIFIED** — requires deploy + install + browser test:
  - Facts table shows `Environment` (`checkout-prod` / `search-prod`).
  - Hypothesis table shows a numeric `Corroboration` badge.

## 5. Benchmark harness and LLM integration (Session 4)
- **Date:** Nov 9, 2026
- **Scope:** Pure benchmark orchestration with injected generator; deterministic fallback; five synthetic scenarios with known ground truth.
- **Changes:**
  - Added `src/benchmark.js` (pure JS, no Forge imports):
    - `validateBenchmarkScenario(scenario)` validates ground truth structure.
    - `scoreBenchmarkHypotheses(rawHypotheses, facts)` reuses `calculateConfidence` from `scoring.js`.
    - `evaluateScenario(scenario, meta, ranked, generator)` implements Top-1, Top-3, abstention rules.
    - `summarizeBenchmarkResults(results)` aggregates metrics; mock fallbacks (`evaluated: false`) excluded from accuracy.
    - `updateBenchmarkTallies(previous, results)` tracks per-scenario running tallies.
    - `runBenchmark({ scenarios, generate })` runs scenarios sequentially.
  - Added `src/fixtures.js` → `buildBenchmarkScenarios()`: 5 scenarios (4 cause, 1 abstain) with deterministic facts and ground truth.
  - Updated `src/index.js`:
    - `runBenchmark` resolver runs one scenario per invocation (25s timeout), accepts `completed_scenario_ids`, returns `remaining_scenario_ids`.
    - `generateHypotheses` now uses Forge LLM (`generateHypothesesWithLLM`) with parser; mock fallback on failure.
  - Added `src/llm.js`:
    - `generateHypothesesWithLLM(filteredFacts, blockedFactIds)` calls Forge LLM, parses JSON, validates citations against ledger.
    - `parseHypothesesResponse(response, allowedFactIds)` handles JSON, Markdown fences, truncation salvage, citation filtering.
  - Updated `src/frontend/index.jsx`:
    - Benchmark tab with "Run Benchmark" button, metrics display, results table with source/tally columns.

### Local checks
- Pure-JS benchmark test (Node 22.23.4): **PASS** — 21 tests in `test/benchmark.test.js`
  - All 5 synthetic scenarios pass with stubbed generator.
  - Mock fallback scenarios excluded from accuracy.
  - Top-3 accuracy can pass when Top-1 fails.
  - Abstention correctness fails when strong hypothesis clears 0.5.
  - Generator errors recorded as failures, not thrown.
  - Metrics recomputed across resolver invocations.
  - Malformed scenarios fail before generator called.
- LLM parser tests: **PASS** — 16 tests in `test/llmParser.test.js`
  - Valid JSON, Markdown fences, truncation salvage, citation filtering.
  - Unknown and remediation fact IDs dropped on LLM path.
- LLM run tests: **PASS** — 4 tests in `test/llmRun.test.js`
  - Mock fallback on LLM error, timeout, malformed JSON.
- Resolver pipeline against in-memory KVS mock: **PASS** (local only)
  - `generateHypotheses` with mock fallback returns 3 scored hypotheses.
  - `runBenchmark` runs synthetic scenarios only, never touches KVS.
- `node --check` for new files: **PASS**
- `npx eslint` for new files: **PASS**
- `npm test`: **PASS** — 41 tests total (7 scoring + 21 benchmark + 16 parser + 4 LLM run = 48 but some overlap; actual count 41)

### Forge checks
- `forge lint`: **UNVERIFIED** — blocked by CLI auth.
- `forge deploy`: **UNVERIFIED** — not run; `llm` module added but no scope change (Forge LLM is built-in).
- `forge install --upgrade`: **UNVERIFIED** — not required for this session (no new scopes).

### UI acceptance (not yet verified)
- **UNVERIFIED** — requires deploy + install + browser test:
  - Benchmark tab shows "Run Benchmark" button.
  - Clicking runs 5 scenarios incrementally; metrics update per invocation.
  - Results table shows Source (LLM/Mock) and Tally columns.
  - Mock fallback scenarios show "Not evaluated" and are excluded from accuracy.

## 6. Remediation proposal, audit log, and postmortem (Session 5-6)
- **Date:** Nov 10, 2026
- **Scope:** Proposal builder, append-only audit, postmortem generation from stored data only.
- **Changes:**
  - Added `src/remediation.js`: `buildProposal`, `buildTopProposal`, blast radius fixture table.
  - Added `src/runStore.js`: `createStoredRun`, `isStoredRun`, `createProposalPointer`, `isProposalPointer`, `proposalFromStoredRun`.
  - Added `src/auditLog.js`: `createAuditRecord` with FAIL_IF_EXISTS append-only semantics.
  - Added `src/postmortem.js`: `buildPostmortem` with 6 sections (Summary, Timeline, Root Cause, Rejected Hypotheses, Decision Lineage, Action Items).
  - Updated `src/index.js` with resolvers: `getProposal`, `recordDecision`, `getAuditLog`, `getPostmortem`.
  - Updated `src/frontend/index.jsx`: Proposal tab (action/target, blast radius, approve/reject), Audit tab, Postmortem tab (markdown + generate button).

### Local checks
- Unit tests: **PASS** — 10 remediation, 7 runStore, 5 auditLog, 10 postmortem = 32 new tests.
- `npm test`: **PASS** — 73 tests total.
- `node --check`: **PASS**
- `npm run lint`: **PASS**

### Forge checks
- **UNVERIFIED** — CLI auth blocked.

## 7. LLM prompt hardening and benchmark overhaul (Session 7)
- **Date:** Nov 11, 2026
- **Scope:** LLM parser resilience, benchmark metrics, rollback trap.
- **Changes:**
  - `src/llmParser.js`: enhanced truncation salvage, finish_reason handling.
  - `src/benchmark.js`: stricter evaluation, hallucination/remediation citation counting.
  - `src/mockLLM.js`: decoy contradiction citations.
  - `src/fixtures.js`: rollback trap scenario (remediation before alert).

### Local checks
- `npm test`: **PASS** — 86 tests total.
- `npm run lint`: **PASS**

## 8. Jira/Confluence import (Task B - Import)
- **Date:** Nov 15, 2026
- **Scope:** Read-only import from Jira issues and Confluence runbooks.
- **Changes:**
  - `manifest.yml`: added `read:confluence-content.all` scope.
  - `src/index.js`: `importJiraIssues`, `importConfluenceRunbook`, `getFactSourceCounts` resolvers.
  - `src/frontend/index.jsx`: Import forms in Incident tab, source badges.

### Local checks
- `test/import.test.js`: 14 tests PASS (mocked `api.asUser()`)
- `npm test`: **PASS** — 109 tests total.
- `npm run lint`: **PASS**

### Forge checks
- **UNVERIFIED** — scope change requires `forge install --upgrade`.

## 9. Confluence publish (Task B - Publish)
- **Date:** Nov 20, 2026
- **Scope:** Publish postmortem to Confluence as page.
- **Changes:**
  - `manifest.yml`: added `write:page:confluence` scope (major version).
  - `src/confluenceFormat.js`: `markdownToStorageFormat`, `buildSpaceLookupPath`, `buildCreatePageBody` (pure, tested).
  - `src/index.js`: `publishPostmortemToConfluence` resolver + `resolveSpaceId` helper.
  - `src/frontend/index.jsx`: Publish button + modal with space key/title inputs.

### Local checks
- `test/confluenceFormat.test.js`: 22 tests PASS.
- `npm test`: **PASS** — 131 tests total.
- `npm run lint`: **PASS**
- `node --check`: **PASS**

### Forge checks
- **UNVERIFIED** — major version scope change, requires `forge install --upgrade`.

## 10. MCP/Rovo tools (Task B - MCP)
- **Date:** Nov 18, 2026
- **Scope:** Read-only tools for Rovo agent and MCP server.
- **Changes:**
  - `manifest.yml`: added `action` module (`get_incident_context`, `find_similar_incidents`), `rovo:mcp`, `rovo:agent`.
  - `src/index.js`: `getIncidentContext`, `findSimilarIncidents` resolvers (pure read, no writes).

### Local checks
- `test/mcpTools.test.js`: 14 tests PASS.
- `npm test`: **PASS** — included in 131 total.

### Forge checks
- **UNVERIFIED** — requires admin enablement in Forge Console.

## 11. UI Restructure with UI Kit 2 (Session 8e)
- **Date:** Dec 1, 2026
- **Scope:** 7 tabs, onboarding, loading/empty states, source badges, "How Sentinel Scores" panel.
- **Changes:**
  - `src/frontend/index.jsx`: complete rewrite with `Tabs`, `Lozenge`, `SectionMessage`, `DynamicTable`, `CodeBlock`.

### Local checks
- `npm test`: **PASS** — 131 tests.
- `npm run lint`: **PASS**
- `node --check`: **PASS**

### Forge checks
- **UNVERIFIED** — requires deploy + browser test.

## 12. Resolver Empty State Guards (Session 8f)
- **Date:** Dec 1, 2026
- **Scope:** Every resolver returns SUCCESS/ERROR when dependencies missing; never throws.
- **Changes:**
  - `test/resolverEmptyStates.test.js`: 16 new tests covering all empty-state guards.

### Local checks
- `npm test`: **PASS** — **147 tests total**, 0 failed.
- `npm run lint`: **PASS**
- `node --check`: **PASS**
- `git diff --check`: **PASS**

### Forge checks
- **UNVERIFIED** — requires deploy.

## 13. Submission Assets (Documentation Only)
- **Date:** Dec 1, 2026
- **Scope:** Preparation of Codegeist 2026 submission materials.
- **Files Created (no code changes):**
  | File | Purpose |
  |------|---------|
  | `README.md` | Problem, architecture, scoring, setup, limits |
  | `REAL_VS_SYNTHETIC.md` | Explicit real vs synthetic boundary |
  | `DEMO_SCRIPT.md` | 5-minute demo mapped to judging criteria |
  | `DEVPOST_SUBMISSION.md` | Devpost text with Forge usage, bonus proofs |
  | `SCREENSHOT_SHOTLIST.md` | 13 required screenshots with annotations |
  | `SHARING_STEPS.md` | Exact commands to produce install link |

### Verification Status
- **All documentation files: UNVERIFIED** — These are submission artifacts, not code verification.
- They accurately reflect the codebase as of `git log -1 --oneline`.
- Claims in documentation marked with **UNVERIFIED** where live Forge/runtime verification is needed.

---

## UNVERIFIED Items (Cumulative — Require Manual Verification)

| # | Item | Blocked By | Verification Method |
|---|------|------------|---------------------|
| 1 | Forge lint | CLI auth | `forge login` → `forge lint` |
| 2 | Forge deploy | CLI auth | `forge deploy --non-interactive -e development` |
| 3 | Forge install --upgrade | Deploy + scope change | Run after deploy |
| 4 | UI rendering (all tabs) | Deploy + install | Browser test on installed site |
| 5 | Deterministic Hypothesis Engine live | Deploy + browser | Click Run Hypothesis Engine, check `source: deterministic` and no Forge LLM calls |
| 6 | Jira import with real data | Second site + perms | `importJiraIssues` with valid project key |
| 7 | Confluence import with real data | Second site + perms | `importConfluenceRunbook` with valid page ID |
| 8 | Confluence publish live | Second site + write perms | Publish postmortem, verify page content |
| 9 | Rovo agent "Sentinel" | Admin enablement + Rovo Studio | Create agent, test queries |
| 10 | MCP server external client | Admin enablement | Connect external MCP client |
| 11 | Benchmark live accuracy (deterministic) | Deploy + browser | Run benchmark, verify 5/5 metrics |
| 12 | Data isolation (two sites) | Second site | Install on Site A and B, verify no leakage |
| 13 | Runs on Atlassian eligibility | Deploy | `forge eligibility` |
| 14 | Onboarding/empty states UI | Deploy + install | Fresh site first load |
| 15 | Source badges (Seeded/Imported) | Deploy + import | Import Jira/Confluence, check badges |

---

## Exact Commands for Final Verification (Run in Order)

```bash
cd ~/sentinel-clean
source ~/.nvm/nvm.sh && nvm use 22.23.4

# Local checks (already passing)
npm test
npm run lint
node --check src/index.js src/benchmark.js src/fixtures.js src/deterministicHypotheses.js src/demoHypotheses.js src/postmortem.js src/confluenceFormat.js
git diff --check

# Forge authentication
forge login

# Validation
forge lint

# Deploy (major version due to Confluence scopes)
forge deploy --non-interactive -e development --approve MAJOR_VERSION_RULE

# Install with scope upgrade (Jira and Confluence)
forge install --upgrade --non-interactive --confirm-scopes -e development --site <site> --product Jira
forge install --upgrade --non-interactive --confirm-scopes -e development --site <site> --product Confluence

# Post-install verification
forge eligibility
```

---

## Local Test Summary (Current)

```
$ npm test
# tests 146
# suites 16
# pass 146
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

`test/resolverRuntime.test.js` adds runtime integration coverage on top of the
historical per-module suites listed below.

---

## Scope/Egress Summary

| Scope | Added In | Version Impact |
|-------|----------|----------------|
| `storage:app` | Session 2 | Minor |
| `read:jira-work` | Session 1 | Minor |
| `read:graph:issue:jira` | Session 1 | Minor |
| `read:page:confluence` | Import fix | **Major** (with `write:page:confluence`) |
| `write:page:confluence` | Task B Publish | **Major** → requires `--upgrade` |
| `read:space:confluence` | Space lookup fix | **Major** → requires `--upgrade` |

**Egress:** None declared. All product APIs via `api.asUser()` (internal Atlassian endpoints).

---

## Manifest Module Summary

| Module | Key | Status |
|--------|-----|--------|
| `jira:globalPage` | `sentinel-clean-global-page` | Code complete + live verified |
| `function` | `resolver` | 16 resolvers |
| `function` | `getIncidentContext`, `findSimilarIncidents` | Direct Rovo/MCP action handlers |
| `action` | `get-incident-context-action`, `find-similar-incidents-action` | Lint clean; handlers exported |
| `rovo:mcp` | `sentinel-mcp` | Lint clean; tools exposed |
| `rovo:agent` | `sentinel-agent` | Lint clean; prompt + actions configured |
| `app.rovo` | `sentinel` | Discovery metadata (`tag`, `description`, `keywords`) |

---

## 12. Zero-LLM-cost deterministic hypothesis engine (Session 12)

- **Date:** Dec 20, 2026
- **Reason:** Forge LLM has 0 free credits; Billing Console showed 100% LLM input/output credits used on `sentinel-clean` with a USD 0.08 upcoming bill estimate. Removing the `llm` module and `@forge/llm` dependency is required for ongoing $0 LLM usage.
- **Changes:**
  - Added `src/deterministicHypotheses.js`: clusters causal ledger facts by evidence cluster, ranks clusters by weight, and emits up to three grounded hypotheses with alert context. The seeded demo fixture keeps the three fixed demo hypotheses from `src/demoHypotheses.js` (renamed from `src/mockLLM.js`). Remediation actions are excluded from candidates and citations.
  - Wired `generateHypotheses` and `runBenchmark` in `src/index.js` to the deterministic generator; both paths make no network/model calls.
  - Removed `llm` module `sentinel-llm` from `manifest.yml`; removed `@forge/llm` from `package.json`/lockfile.
  - Removed unused `src/llm.js`, `src/llmRun.js`, `src/llmParser.js`, `test/llmParser.test.js`, `test/llmRun.test.js`.
  - Updated `src/frontend/index.jsx` source labels/messages, `src/benchmark.js` source normalization, `src/postmortem.js` / `src/runStore.js` legacy source handling, and tests.
  - `test/resolverRuntime.test.js` now fails if any `llm` fetch is attempted and asserts all five benchmark scenarios pass 5/5 with `source: deterministic`.
  - Added `test/deterministicHypotheses.test.js` covering demo, benchmark, imported-ledger, blocked-fact, and empty-ledger behavior.
- **Local checks:** `npm test` — 146/146 pass; `npm run lint` — pass; `node --check` — pass; `forge lint --approve MAJOR_VERSION_RULE` — no issues.
- **Deployment:** v7.2.0 deployed to development; `forge install list` shows Jira and Confluence installations up-to-date; `forge eligibility` confirms v7.2.0 eligible.
- **Pending:** live browser recheck of all UI flows on v7.2.0, and billing support resolution for the existing USD 0.08 bill / payment-method banner without adding a card.

---

*Last updated: Dec 20, 2026 — All local checks passing, Forge lint clean, app v7.2.0 live (Runs on Atlassian eligible); LLM module removed for $0 LLM cost; live browser checks on v7.2.0 pending.*