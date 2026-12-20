# Sentinel — Install & Acceptance Test Checklist

**Purpose:** Verify the app is safe on a fresh/empty Atlassian site before any demo or production use.

---

## 1. Pre-Flight (Local Checks)

| Step | Command | Expected |
|------|---------|----------|
| 1.1  | `npm test` | 146 tests pass, 0 fail |
| 1.2  | `npm run lint` | Exit 0 |
| 1.3  | `node --check src/index.js src/benchmark.js src/fixtures.js src/deterministicHypotheses.js src/demoHypotheses.js src/postmortem.js src/confluenceFormat.js` | No syntax errors |
| 1.4  | `git diff --check` | No whitespace errors |

---

## 2. Fresh Site — First Load (Empty KVS)

**Prerequisites:** Clean Forge dev environment, app installed, no prior data.

| # | Action | Expected Resolver Response | UI State |
|---|--------|---------------------------|----------|
| 2.1 | Open app | — | Shows onboarding message: "Welcome to Sentinel… Click Load demo scenario" |
| 2.2 | Click **Load demo scenario** | `loadDemoScenario` → `SUCCESS`, `count: 6` | Facts table populates (6 facts) |
| 2.3 | Click **Run Hypothesis Engine** | `generateHypotheses` → `SUCCESS`, `source: "deterministic"`, `count: 3` | Hypotheses table shows 3 scored hypotheses with source "Deterministic" |
| 2.4 | Click **Get Remediation Proposal** | `getProposal` → `SUCCESS`, `proposal: {...}` | Proposal card renders with action/target/confidence |
| 2.5 | Click **Approve** | `recordDecision` → `SUCCESS`, `audit_id` | Audit log shows 1 entry |
| 2.6 | Click **Generate Postmortem** | `getPostmortem` → `SUCCESS`, `available: true` | Markdown displays in Postmortem tab |
| 2.7 | Click **Run Benchmark** | `runBenchmark` → `SUCCESS` (after 5 invocations) | Benchmark table shows 5 synthetic scenarios, metrics computed |
| 2.8 | Click **Reset demo data** | `resetDemoData` → `SUCCESS`, `cleared: 6; retained: count of imported facts` | Only seeded demo facts cleared; any imported facts remain |
| 2.9 | Click **Load demo scenario** again | `loadDemoScenario` → `SUCCESS`, `count: 6` | Repeatable, no duplicates |

**Pass criteria:** All steps succeed, no console errors, no partial writes.

---

## 3. Resilience — Empty State Guards

Each resolver must return a structured `SUCCESS` or `ERROR` (never throw) when its dependencies are missing.

| Resolver | Empty Dependency | Expected Behavior | Test |
|----------|------------------|-------------------|------|
| `getLedger` | No index | `SUCCESS`, `facts: [], count: 0` | `test/resolverEmptyStates.test.js` |
| `generateHypotheses` | No facts | `SUCCESS`, one insufficient-evidence hypothesis with confidence 0 (`source: "deterministic"`) | `test/resolverEmptyStates.test.js`, `test/deterministicHypotheses.test.js` |
| `getProposal` | No stored run | `SUCCESS`, `proposal: null, needs_run: true, reason: "Run the Hypothesis Engine first"` | `test/resolverEmptyStates.test.js` |
| `getAuditLog` | No audit index | `SUCCESS`, `audits: [], count: 0` | `test/resolverEmptyStates.test.js` |
| `getPostmortem` | No stored run | `SUCCESS`, `available: false, reason: "No scored run available"` | `test/resolverEmptyStates.test.js` |
| `runBenchmark` | — | Uses synthetic fixtures only, never reads/writes ledger/KVS | `test/resolverEmptyStates.test.js` |
| `getIncidentContext` | No ledger, no run | `SUCCESS`, `ledger: [], ledger_count: 0, stored_run: null` | `test/mcpTools.test.js` (existing) |
| `findSimilarIncidents` | — | Returns filtered synthetic scenarios, never touches KVS | `test/mcpTools.test.js` (existing) |
| `importJiraIssues` | Jira 404/403/empty | `SUCCESS`, `imported: 0` or `ERROR` with clear message | `test/import.test.js` (existing) |
| `importConfluenceRunbook` | Page 404/403/no steps | `SUCCESS`, `imported: 0` or `ERROR` with clear message | `test/import.test.js` (existing) |
| `publishPostmortemToConfluence` | No postmortem generated | `ERROR`, `message: "Generate a postmortem first"` | `test/resolverEmptyStates.test.js` |

---

## 4. Deterministic Engine — No Model Calls

| # | Check | Expected Resolver Response | Test |
|---|-------|---------------------------|------|
| 4.1 | No external model calls | `generateHypotheses` → `source: "deterministic"`, `model: "deterministic-rules-v1"`, `fallback_used: false`; runtime test fails if any `llm` fetch is attempted | `test/resolverRuntime.test.js` |
| 4.2 | Benchmark on deterministic generator | `runBenchmark` evaluates all 5 synthetic scenarios, `passed_count: 5`, `top1_accuracy: 1`, `source: "deterministic"` | `test/resolverRuntime.test.js`, `test/deterministicHypotheses.test.js` |
| 4.3 | Legacy fallback result shape | Result marked `source: "mock"` / `fallback_used: true` is shown as not evaluated and excluded from accuracy | `test/benchmark.test.js` |
| 4.4 | Generator error | Scenario recorded as evaluated failure (`source: "error"`), not a valid abstention | `test/benchmark.test.js` |

**Note:** The app makes no model calls and has no `llm` module or `@forge/llm` dependency, so it consumes no Forge LLM credits. The deterministic rules engine is the only hypothesis generator.

---

## 5. No Account / Seeded Jira Dependencies

| Feature | Requires Atlassian Account? | Requires Seeded Jira Data? | Verification |
|---------|----------------------------|----------------------------|--------------|
| Demo scenario | No | No | ✅ Load works on empty site |
| Hypothesis engine | No (deterministic rules) | No | ✅ Deterministic hypotheses generated, zero model calls |
| Remediation proposal | No | No | ✅ Derived from hypotheses |
| Audit log | No | No | ✅ Empty by default |
| Postmortem | No | No | ✅ Built from stored data |
| Benchmark | No (synthetic fixtures) | No | ✅ 5 built-in scenarios |
| Jira import | Yes (user's Jira) | No (reads user's projects) | Manual: test on second site |
| Confluence import | Yes (user's Confluence) | No (reads user's pages) | Manual: test on second site |
| Confluence publish | Yes (user's Confluence) | No (writes to user's space) | Manual: test on second site |
| MCP tools (Rovo) | Yes (admin enable) | No | Manual: admin enablement |

---

## 6. Benchmark Isolation

**Requirement:** Benchmark runs must never read/write production KVS data.

| Check | How Verified |
|-------|--------------|
| `runBenchmark` resolver only calls `buildBenchmarkScenarios()` (pure function) | Code review: `src/index.js:665` imports `buildBenchmarkScenarios` from `fixtures.js` |
| No `kvs.get/set/delete` in `runBenchmark` path | Code review |
| No `api.asUser().requestJira/Confluence` in benchmark | Code review |
| Synthetic scenarios explicitly labelled `synthetic: true` | `findSimilarIncidents` returns `synthetic: true` |
| Legacy fallback scenarios excluded from accuracy | `summarizeBenchmarkResults` ignores `evaluated: false` |

---

## 7. Resolver Empty-State Coverage (Implemented)

`test/resolverEmptyStates.test.js` covers resolver-level empty-state guards:

- `getLedger` with no index → `SUCCESS`, `facts: [], count: 0`
- `generateHypotheses` with empty ledger → structured success/error
- `getProposal` with no stored run → `SUCCESS`, `needs_run: true`
- `getAuditLog` with no audit index → `SUCCESS`, `audits: [], count: 0`
- `getPostmortem` with no stored run → `SUCCESS`, `available: false`
- `runBenchmark` → synthetic only, never reads/writes KVS
- `publishPostmortemToConfluence` without postmortem → structured `ERROR`

`test/resolverRuntime.test.js` additionally drives the real `src/index.js` with mocked Forge runtime/fetch, rejects any attempted `llm` fetch, verifies deterministic source on Hypothesis Engine and all 5 benchmark scenarios, and covers exported `getIncidentContext` and `findSimilarIncidents` action handlers.

`test/deterministicHypotheses.test.js` covers the seeded demo fixture, all five benchmark scenarios (5/5 pass, abstention on weak evidence), imported-ledger cluster grounding, remediation exclusion, blocked fact IDs, and empty causal evidence.

---

## 8. Manual Checks on a Second Atlassian Site

These require a different Atlassian cloud instance (different tenant) to verify no cross-account leakage or hidden dependencies.

| # | Check | Steps | Expected |
|---|-------|-------|----------|
| 8.1 | **Clean install** | `forge install` on fresh site | No errors, app appears in left nav |
| 8.2 | **First-load onboarding** | Open app before any action | Onboarding message visible |
| 8.3 | **Demo load repeatable** | Load → Reset → Load → Reset | Each cycle succeeds, fact count stable |
| 8.4 | **Jira import** | Enter valid project key, click Import Jira | Issues mapped to `jira_issue` facts, badge shows "Imported" |
| 8.5 | **Jira import — no perms** | Enter project key user cannot access | `ERROR` with "Access denied" (not crash) |
| 8.6 | **Confluence import** | Enter valid page ID, click Import Runbook | Steps mapped to `runbook_step` facts |
| 8.7 | **Confluence import — no perms** | Enter page ID user cannot access | `ERROR` with "Access denied" (not crash) |
| 8.8 | **Confluence publish** | Generate postmortem → Publish → select space → Create Page | Page created, link clickable, content matches Markdown |
| 8.9 | **Confluence publish — no perms** | Select space user cannot write to | `ERROR` with "Access denied" (not crash) |
| 8.10 | **MCP admin enablement** | In Forge Console → App → MCP → Enable | Tools visible in Rovo Studio |
| 8.11 | **Rovo agent "Sentinel"** | Create custom agent with Sentinel tools | Agent answers from ledger, cites fact IDs, says "insufficient evidence" when unsure |
| 8.12 | **Data isolation** | Run all above on Site A, then Site B | No data leaks between sites; KVS is per-installation |
| 8.13 | **Scope upgrade** | After adding `write:page:confluence`, run `forge install --upgrade` | Upgrade prompt appears, completes without error |
| 8.14 | **Runs on Atlassian eligibility** | Run `forge eligibility` after deploy | Badge preserved (no external egress declared) |

---

## 9. Sign-Off

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Developer | | | |
| QA / Reviewer | | | |
| Release Manager | | | |

---

## 10. Rollback Plan

If any check fails on the target site:

1. `forge uninstall` — removes app and all KVS data
2. Fix code, bump version in `manifest.yml`
3. `forge deploy --non-interactive -e development`
4. `forge install --upgrade` (if scope changed)
5. Re-run checklist from §2
## Teamwork Graph and tool acceptance

Open Incident → Teamwork Graph and enter a linked Jira issue key. Verify returned work item summaries and upstream/downstream groups against Jira. A blank or failed query is not proof. Run the Rovo active context tool with `incidentId=active`; the response must distinguish demo facts from imports. Refer to RELEASE_CHECKLIST.md.
