# Devpost Submission — Sentinel

## App Name
**Sentinel** — Evidence-First Incident Analysis for Software Teams

## Category
**Apps for Software Teams**

## Tagline
Stop guessing. Start citing.

## Problem Statement
Software teams waste hours during incidents guessing root causes, documenting decisions in ephemeral chat, and writing postmortems from memory. Sentinel enforces **evidence-first incident analysis** with a deterministic fact ledger, transparent scoring, audit trails, and generated postmortems — all within Atlassian Forge.

## Solution Overview
Sentinel provides a complete incident analysis pipeline:

1. **Fact Ledger** — Deterministic facts from demo fixtures, Jira issues and Confluence runbooks; a separate Teamwork Graph panel surfaces permission-filtered incident dependencies
2. **Deterministic Hypothesis Engine** — Pure-JS rules group causal ledger facts by evidence cluster and propose grounded candidates; the seeded demo uses three fixed fixture hypotheses. No external model call is made
3. **Deterministic Scoring** — Pure JS algorithm: noisy-OR per evidence cluster, hallucination guard, remediation guard, confidence = support × (1 − contradiction)
4. **Remediation Proposal** — Top hypothesis → human-executed action with blast radius
5. **Append-Only Audit Log** — Approve/reject with confidence, evidence, notes (KVS FAIL_IF_EXISTS)
6. **Postmortem Generation** — Markdown from stored data only (no model call)
7. **Confluence Publish** — Markdown → Storage Format → page creation
8. **Benchmark** — 5 synthetic scenarios with known ground truth, evaluated by the same deterministic generator
9. **Rovo Agent + MCP** — Natural language queries citing fact IDs, "insufficient evidence" fallback

## Forge Usage Explanation

### Modules Used
| Module | Key | Purpose |
|--------|-----|---------|
| `jira:globalPage` | `sentinel-clean-global-page` | Main UI (UI Kit 2) |
| `function` | `resolver` | Main backend resolver handler (17 resolvers) |
| `function` | `getIncidentContext` | Direct Rovo/MCP action handler |
| `function` | `findSimilarIncidents` | Direct Rovo/MCP action handler |
| `action` | `get-incident-context-action`, `find-similar-incidents-action` | Rovo/MCP tools |
| `rovo:mcp` | `sentinel-mcp` | MCP server exposing tools |
| `rovo:agent` | `sentinel-agent` | Custom Rovo agent "Sentinel" |

### Rovo App Metadata (`app.rovo`)
```yaml
app:
  rovo:
    tag: sentinel
    description: Evidence-first incident analysis, root-cause hypotheses, audit trails, and postmortems
    keywords:
      - incident-analysis
      - root-cause
      - postmortem
```

### Scopes Declared
| Scope | Purpose |
|-------|---------|
| `read:jira-work` | Jira issue search for import |
| `read:graph:issue:jira` | Teamwork Graph query |
| `read:page:confluence` | Confluence page read for runbook import |
| `read:space:confluence` | Resolve Confluence space key to numeric ID for publish |
| `write:page:confluence` | Postmortem page creation |
| `storage:app` | `@forge/kvs` for ledger, runs, audit |

### Product APIs Called (via `api.asUser()`)
- **Jira**: `POST /rest/api/3/search/jql` — issue search
- **Confluence**: `GET /wiki/api/v2/pages/{id}?body-format=storage` — page read
- **Confluence**: `GET /wiki/api/v2/spaces?keys={key}` — space lookup
- **Confluence**: `POST /wiki/api/v2/pages` — page create
- **Teamwork Graph**: `jiraWorkItemHierarchy` curated GraphQL query — upstream blockers/parents, downstream blocked work/children and linked issues; no effect on confidence score

### Egress
**None declared.** All product APIs are internal Atlassian endpoints via `api.asUser()`.

### UI Kit 2 Components
`Box`, `Button`, `CodeBlock`, `DynamicTable`, `Inline`, `Label`, `Link`, `Lozenge`, `SectionMessage`, `Stack`, `Strong`, `Tab`, `TabList`, `TabPanel`, `Tabs`, `Text`, `TextArea`, `Textfield` — no raw HTML elements in `src/frontend/index.jsx`.

## Bonus Category Selections with Proof

### Rovo Agent (live test pending)
**Manifest:** `rovo:agent` module `sentinel-agent`
```yaml
rovo:agent:
  - key: sentinel-agent
    name: Sentinel
    description: "Answers only from ledger and audit data; cites fact IDs; says 'insufficient evidence' when unsure."
    prompt: |
      You are Sentinel, an incident-analysis assistant...
      - Only answer using data returned by your actions. Never hallucinate.
      - Cite every fact ID you reference (e.g., "fact_deploy_root_001").
      - If the actions return no data or low confidence (< 0.5), say "insufficient evidence".
    actions:
      - get-incident-context-action
      - find-similar-incidents-action
```

**Exported Action Handlers (`src/index.js`):**
- `getIncidentContext(payload)` — returns active workspace ledger + stored run summary; accepts `incidentId=active` and labels each demo fact synthetic
- `findSimilarIncidents(payload)` — returns filtered benchmark scenarios, `synthetic: true`

The same logic is also registered as resolvers for UI/bridge callers. The
`action` manifest entries point at dedicated `function` modules
(`index.getIncidentContext`, `index.findSimilarIncidents`) so Rovo/MCP action
payloads bypass the `@forge/resolver` envelope.

### MCP Server (live test pending)
**Manifest:** `rovo:mcp` module `sentinel-mcp`
```yaml
rovo:mcp:
  - key: sentinel-mcp
    name: Sentinel MCP Tools
    tools:
      - get-incident-context-action
      - find-similar-incidents-action
```

Exposes the same two actions as MCP tools for custom agents in Rovo Studio and external clients. Tools return summaries, not raw KVS payloads.

### Teamwork Graph (live test pending)
**Resolver:** `getGraphDependencies` uses the Jira REST issue lookup and the documented Teamwork Graph `jiraWorkItemHierarchy` query. It filters into upstream, downstream and linked groups using the current user's authorization and does not cache graph data or introduce it as causal evidence. Jira issue ARIs are constructed from the trusted Forge context and Jira's returned ID.

**Scope:** `read:graph:issue:jira` declared. Tests cover the real Forge SDK response shape with mocked transport, invalid identifiers, HTTP and GraphQL errors, directional results and pagination warnings. Live relationship retrieval must be verified before claiming the bonus.

## Technical Highlights

### Pure Functions (No Forge Runtime)
- `deterministicHypotheses.js` — cluster-based deterministic hypothesis rules; no model calls
- `scoring.js` — Causal Inversion Guard, noisy-OR confidence, deterministic ranking
- `benchmark.js` — Scenario validation, evaluation, metrics
- `postmortem.js` — 6-section Markdown from stored data only
- `confluenceFormat.js` — Markdown → Storage Format converter
- `ledger.js` / `runStore.js` / `auditLog.js` / `remediation.js` — validated shapes

### Test Coverage
- **154 tests** (`node:test`, no network, no live Forge runtime)
- Pure logic: scoring, benchmark, postmortem, confluence format, ledger, run store, audit log
- Resolver empty states: 16 tests (all return SUCCESS/ERROR, never throw)
- Import/MCP: mocked `api.asUser()` + action-payload shapes
- **Runtime integration:** `test/resolverRuntime.test.js` drives the real `src/index.js` through the real `@forge/resolver` callback envelope and mocked Forge fetch bridge, including exported Rovo/MCP action functions

### Resilience
- Every resolver returns structured `SUCCESS` or `ERROR` — never throws unhandled
- Empty ledger, no stored run, no audit index → clear messages, not crashes
- Hypothesis generation and scoring are fully deterministic: no external model API, no `llm` module, no `@forge/llm` dependency, and no Forge LLM credits consumed
- Legacy fallback results remain excluded from accuracy (`evaluated: false`)
- KVS `FAIL_IF_EXISTS` for append-only audit log

## Live Verification Status
Deployed to the development environment (`one-atlas-zgkb.atlassian.net`, app v7.2.0, Runs on Atlassian eligible). v7.2.0 removes the `llm` module and `@forge/llm` dependency so the app consumes no Forge LLM credits. Prior version notes are tracked in `VERIFICATION.md`; the new dependency/provenance release candidate has not been deployed or retested live yet:
- Load demo scenario → 6 facts (Seeded 6 / Imported 0 / Total 6) — verified on v7.1.0; recheck pending on v7.2.0
- Hypothesis Engine → 3 scored hypotheses via deterministic rules (`deterministic-rules-v1`) — resolver tests pass; live browser recheck pending
- Proposal → rollback `checkout-service` with blast radius and instructions — verified on v7.1.0; recheck pending on v7.2.0
- Postmortem → generated from stored data — verified on v7.1.0; recheck pending on v7.2.0
- Benchmark → 5/5 scenarios via deterministic generator — resolver tests pass; live browser recheck pending

## Demo Video Link
[To be added after recording]

## Installation Instructions

Judge installation URL: **[Replace with actual production distribution link]**.

The judge should be an administrator of a test site with Jira and Confluence. Open the actual generated link, authorize the install, then open Sentinel in Jira's app navigation. Load the seeded demo and use Evidence → Hypotheses → Proposal → Audit → Postmortem → Benchmark. Follow `RELEASE_CHECKLIST.md` for live product and graph checks.

Use only non-confidential test records: the current KVS evidence workspace is shared per installation, not individually access-controlled. The confidence score is a heuristic, not a calibrated probability. The blast radius and five evaluation scenarios are authored test fixtures, and Sentinel never executes remediation.

## Repository
https://github.com/pavankumargp6/sentinel-clean

## License
MIT — see `LICENSE`.

---

## Honest Disclosure (Claims Not Fully Verified)

| Feature | Status | Verification Needed |
|---------|--------|---------------------|
| Rovo agent end-to-end | Code complete + lint clean | Admin enablement + Rovo Studio agent selection/chat |
| MCP external client | Code complete + lint clean | Admin enablement + third-party client connection |
| Confluence publish live | Code + runtime/unit tests | Live API call with a writable space on the installed site |
| Jira/Confluence import live | Code + runtime/unit tests | Live permissions, real project key/page ID, pagination |
| Benchmark accuracy | Synthetic only | Five developer-authored scenarios; deterministic generator passes 5/5 in resolver tests; live browser recheck pending |
| Data isolation | By design (per-install KVS) | Two-site test |

All UNVERIFIED items are documented in `VERIFICATION.md` and `INSTALL_TEST.md §8`.
