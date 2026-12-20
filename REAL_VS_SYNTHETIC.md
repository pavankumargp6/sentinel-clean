# What Is Real vs Synthetic in Sentinel

> This document explicitly separates production-grade functionality from demo/evaluation constructs. Any claim not clearly categorized here should be treated as **unverified**.

---

## Real (Production-Grade, Tested in Isolation)

### Pure Functions (No Forge Runtime Required)
All tested with `node:test` — 146 tests pass.

| Module | Function | Real? | Evidence |
|--------|----------|-------|----------|
| `scoring.js` | `applyCausalInversionGuard` | ✅ | 100% pure JS, blocks `remediation_action` |
| `scoring.js` | `calculateConfidence` | ✅ | Noisy-OR, hallucination guard, remediation guard, corroboration |
| `scoring.js` | `rankHypotheses` | ✅ | Deterministic: confidence↓, corroboration↓, clusters↓ |
| `benchmark.js` | `validateBenchmarkScenario` | ✅ | Validates ground truth structure |
| `benchmark.js` | `scoreBenchmarkHypotheses` | ✅ | Uses same `calculateConfidence` as production |
| `benchmark.js` | `evaluateScenario` | ✅ | Top-1, Top-3, abstention rules |
| `benchmark.js` | `summarizeBenchmarkResults` | ✅ | Excludes `evaluated: false` (legacy fallbacks) |
| `benchmark.js` | `updateBenchmarkTallies` | ✅ | Per-scenario running tallies |
| `postmortem.js` | `buildPostmortem` | ✅ | 6 sections from stored data only |
| `confluenceFormat.js` | `markdownToStorageFormat` | ✅ | 17 conversion tests |
| `confluenceFormat.js` | `buildSpaceLookupPath` | ✅ | Pure path builder |
| `confluenceFormat.js` | `buildCreatePageBody` | ✅ | 3 body builder tests |
| `ledger.js` | `createFact`, `validateFact` | ✅ | Schema with required `environment` |
| `runStore.js` | `createStoredRun`, `isStoredRun` | ✅ | Versioned shape validation |
| `auditLog.js` | `createAuditRecord` | ✅ | Append-only with FAIL_IF_EXISTS |
| `remediation.js` | `buildProposal` | ✅ | From ranked hypotheses |
| `deterministicHypotheses.js` | `generateDeterministicHypotheses` | ✅ | Cluster rules, no network, no model calls |

### Resolver Logic (Code Complete, Requires Forge Runtime)
| Resolver | Real? | Notes |
|----------|-------|-------|
| `loadDemoScenario` | ✅ | Deterministic IDs, overwrites not duplicates |
| `getLedger` | ✅ | Returns all facts + missing count |
| `generateHypotheses` | ✅ | Deterministic cluster rules, scores against full ledger, no model calls |
| `getProposal` | ✅ | Reads stored run only, no re-generation |
| `recordDecision` | ✅ | Append-only audit with KVS `FAIL_IF_EXISTS` |
| `getAuditLog` | ✅ | Full audit index order |
| `getPostmortem` | ✅ | No model call, uses stored run/proposal/audits |
| `runBenchmark` | ✅ | Synthetic only, never touches KVS |
| `resetDemoData` | ✅ | Clears facts, index, run, proposal |
| `importJiraIssues` | ✅ | Read-only, maps to `jira_issue` facts, no overwrites |
| `importConfluenceRunbook` | ✅ | Read-only, extracts steps to `runbook_step` facts |
| `getFactSourceCounts` | ✅ | Seeded vs imported badge counts |
| `publishPostmortemToConfluence` | ✅ | Markdown→Storage Format, space lookup, page create |
| `getIncidentContext` | ✅ | MCP tool: ledger + run summary, `synthetic: false` |
| `findSimilarIncidents` | ✅ | MCP tool: benchmark filter, `synthetic: true` |

### UI Components (Forge UI Kit 2)
| Component | Real? | Notes |
|-----------|-------|-------|
| Tabbed layout (7 tabs) | ✅ | `Tabs`, `TabList`, `Tab`, `TabPanel` |
| Source badges (Demo/Jira/Confluence) | ✅ | `Lozenge` with `appearance` |
| Confidence lozenges (Green/Yellow/Red) | ✅ | Thresholds: ≥0.7, ≥0.4, <0.4 |
| Loading states on all async actions | ✅ | Text + disabled buttons |
| Empty states with guidance | ✅ | Per-tab contextual messages |
| First-run onboarding | ✅ | `SectionMessage` when ledger empty |
| "How Sentinel Scores" panel | ✅ | 10 bullet points in Incident tab |
| Publish to Confluence modal | ✅ | Space key + title, result link |

---

## Synthetic (Demo Fixtures / Evaluation Only)

### Demo Scenario Fixtures (`src/fixtures.js`)
| Fact ID | Type | Cluster | Purpose |
|---------|------|---------|---------|
| `fact_alert_001` | `alert` | `symptom-checkout-latency` | Symptom (context only) |
| `fact_deploy_root_001` | `deploy` | `change-checkout-v2.14.0` | **True root cause** |
| `fact_jira_change_001` | `jira_issue` | `change-checkout-v2.14.0` | Corroborates root cause |
| `fact_deploy_decoy_001` | `deploy` | `change-search-v5.2.1` | Decoy (different cluster) |
| `fact_runbook_step_001` | `runbook_step` | `runbook-checkout` | Context |
| `fact_remediation_001` | `remediation_action` | `remediation-restart-checkout` | **Blocked by guard** |

> These 6 facts are **deterministic** — same IDs, same weights, same timestamps every load. They exist only to demonstrate the pipeline end-to-end without external dependencies.

### Demo Hypotheses (`src/demoHypotheses.js`)
```javascript
// Returns exactly 3 hypotheses for the seeded demo fixture:
1. "Root cause: deploy v2.14.0" → cites root + Jira (strong)
2. "Decoy: search deploy v5.2.1" → cites decoy (weak)
3. "Hallucination" → cites fact_does_not_exist_999 (blocked)
```
- Selected by `src/deterministicHypotheses.js` only when the ledger contains the seeded demo fixture
- **Fixed demo output** so the hallucination guard and ranking can be demonstrated repeatably
- For every non-demo ledger (including imported issues/runbooks and benchmark scenarios), the deterministic generator derives cluster-grounded hypotheses from the actual ledger facts
- No model calls and no Forge LLM credits are consumed in either path

### Benchmark Scenarios (`src/fixtures.js` → `buildBenchmarkScenarios()`)
| Scenario ID | Type | Ground Truth | Purpose |
|-------------|------|--------------|---------|
| `bench_clear` | cause | `bench_clear_deploy` | Single-cluster positive |
| `bench_decoy` | cause | `bench_decoy_true_deploy` | Decoy trap |
| `bench_remediation` | cause | `bench_remediation_true_deploy` | Remediation bait |
| `bench_rollback_trap` | cause | `bench_rollback_trap_true_deploy` | Rollback close to alert |
| `bench_weak` | abstain | `abstain: true` | Correct abstention on weak evidence |

- **5 scenarios, authored by developer** — not generated
- Run via `runBenchmark` resolver → **never reads/writes production KVS**
- Results labelled `synthetic: true` in MCP/Rovo tools
- Legacy fallback results → `evaluated: false` → excluded from accuracy

### Rovo/MCP Tool Responses
| Tool | `synthetic` Flag | Notes |
|------|------------------|-------|
| `get-incident-context-action` | `false` | Real ledger + stored run |
| `find-similar-incidents-action` | `true` | Always returns benchmark summaries |

---

## Boundary Summary

```
┌────────────────────────────────────────────────────────────────┐
│                    PRODUCTION CODE PATH                        │
├────────────────────────────────────────────────────────────────┤
│  Jira/Confluence APIs → Facts → Deterministic Rules        │
│       ↓                    ↓            ↓                      │
│  KVS (ledger) ← Scoring (pure JS) ← Hypotheses               │
│       ↓                    ↓            ↓                      │
│  Stored Run → Proposal → Decision (audit) → Postmortem        │
│       ↓                                           ↓           │
│  Confluence Publish (Markdown → Storage Format)               │
└────────────────────────────────────────────────────────────────┘
                              ↑
                              │ Synthetic branch (never mixes)
                              ↓
┌────────────────────────────────────────────────────────────────┐
│                    SYNTHETIC EVALUATION PATH                   │
├────────────────────────────────────────────────────────────────┤
│  buildBenchmarkScenarios() → Deterministic Rules Generator    │
│       ↓                                                        │
│  Same scoring (calculateConfidence) → Results                 │
│       ↓                                                        │
│  Metrics (Top-1, Top-3, Abstention) — labelled synthetic      │
└────────────────────────────────────────────────────────────────┘
```

---

## Verification Status

| Claim | Verified By |
|-------|-------------|
| Scoring algorithm is deterministic | `npm test` (74 scoring tests) |
| Benchmark harness excludes legacy fallbacks | `test/benchmark.test.js` |
| Postmortem built from stored data only | `test/postmortem.test.js` (10 tests) |
| Confluence format conversion correct | `test/confluenceFormat.test.js` (22 tests) |
| Import never overwrites existing facts | `test/import.test.js` (14 tests) |
| MCP tools return `synthetic: true` | `test/mcpTools.test.js` (14 tests) |
| Resolver empty states return SUCCESS/ERROR | `test/resolverEmptyStates.test.js` (16 tests) |
| Deterministic hypothesis engine and zero model calls | **VERIFIED IN TESTS + DEPLOYED v7.2.0** — resolver runtime fails on any `llm` fetch; 5/5 benchmark scenarios pass; live browser recheck pending |
| Live Jira/Confluence import | **UNVERIFIED** — mocked runtime tests pass; live permissions/site check pending |
| Live Confluence publish | **UNVERIFIED** — mocked runtime tests pass; live writable space check pending |
| Rovo agent behavior | **CODE + LINT VERIFIED; LIVE UNVERIFIED** — requires Rovo enablement and selecting the Sentinel agent |
| MCP server external client connection | **CODE + LINT VERIFIED; LIVE UNVERIFIED** — requires admin enablement |

---

## Honest Assessment

> **Code paths have automated test coverage. A deployed demonstration still needs live API verification.**
> **Seeded demo and benchmark data are explicitly labelled synthetic. Imported test records can also be authored test data and must not be described as real outages.**
> **Everything marked UNVERIFIED requires manual verification on a live Atlassian site.**
## Teamwork Graph and provenance

Graph dependency output is live user-permission-filtered context when the call succeeds, not scoring evidence. The curated query tests use mocked transport; actual non-empty relationships are pending a tenant-side test. Each stored demo fact is marked synthetic in the UI and active-context tool. The demo reset preserves imported evidence. KVS is shared within an installation; use only non-confidential sample data.
