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

1. **Fact Ledger** — Deterministic facts from demo fixtures, Jira issues, Confluence runbooks, or Teamwork Graph
2. **Hypothesis Engine** — Forge LLM (Claude) generates candidates; deterministic mock fallback when unavailable
3. **Deterministic Scoring** — Pure JS algorithm: noisy-OR per evidence cluster, hallucination guard, remediation guard, confidence = support × (1 − contradiction)
4. **Remediation Proposal** — Top hypothesis → human-executed action with blast radius
5. **Append-Only Audit Log** — Approve/reject with confidence, evidence, notes (KVS FAIL_IF_EXISTS)
6. **Postmortem Generation** — Markdown from stored data only (no model call)
7. **Confluence Publish** — Markdown → Storage Format → page creation
8. **Benchmark** — 5 synthetic scenarios with known ground truth; mock fallbacks excluded from accuracy
9. **Rovo Agent + MCP** — Natural language queries citing fact IDs, "insufficient evidence" fallback

## Forge Usage Explanation

### Modules Used
| Module | Key | Purpose |
|--------|-----|---------|
| `jira:globalPage` | `sentinel-clean-global-page` | Main UI (UI Kit 2) |
| `function` | `resolver` | 14 backend resolvers |
| `llm` | `sentinel-llm` | Forge LLM (Claude) for hypothesis generation |
| `action` | `get_incident_context`, `find_similar_incidents` | Rovo/MCP tools |
| `rovo:mcp` | `sentinel-mcp` | MCP server exposing tools |
| `rovo:agent` | `sentinel-agent` | Custom Rovo agent "Sentinel" |

### Scopes Declared
| Scope | Purpose |
|-------|---------|
| `read:jira-work` | Jira issue search for import |
| `read:graph:issue:jira` | Teamwork Graph query |
| `read:confluence-content.all` | Confluence page read for runbook import |
| `write:page:confluence` | Postmortem page creation |
| `storage:app` | `@forge/kvs` for ledger, runs, audit |

### Product APIs Called (via `api.asUser()`)
- **Jira**: `POST /rest/api/3/search/jql` — issue search
- **Confluence**: `GET /wiki/api/v2/pages/{id}?body-format=storage` — page read
- **Confluence**: `GET /wiki/api/v2/spaces?keys={key}` — space lookup
- **Confluence**: `POST /wiki/api/v2/pages` — page create
- **Teamwork Graph**: GraphQL `query { __typename }` — minimal verification

### Egress
**None declared.** All product APIs are internal Atlassian endpoints via `api.asUser()`.

### UI Kit 2 Components
`Tabs`, `TabList`, `Tab`, `TabPanel`, `Stack`, `Box`, `Inline`, `Lozenge`, `SectionMessage`, `Badge`, `DynamicTable`, `CodeBlock`, `Text`, `Strong`, `TextField`, `TextArea`, `Button`, `Link`

## Bonus Category Selections with Proof

### ✅ Rovo Agent
**Manifest:** `rovo:agent` module `sentinel-agent`
```yaml
rovo:agent:
  - key: sentinel-agent
    name: "Sentinel"
    description: "Answers only from ledger and audit data; cites fact IDs; says 'insufficient evidence' when unsure."
    prompt: |
      You are Sentinel, an incident-analysis assistant...
      - Only answer using data returned by your tools. Never hallucinate.
      - Cite every fact ID you reference (e.g., "fact_deploy_root_001").
      - If the tools return no data or low confidence (< 0.5), say "insufficient evidence".
    actions:
      - get_incident_context
      - find_similar_incidents
```

**Resolver Tools (src/index.js:770-840):**
- `getIncidentContext` — returns ledger facts + stored run summary, `synthetic: false`
- `findSimilarIncidents` — returns filtered benchmark scenarios, `synthetic: true`

### ✅ MCP Server
**Manifest:** `rovo:mcp` module `sentinel-mcp`
```yaml
rovo:mcp:
  - key: sentinel-mcp
    name: "Sentinel MCP"
    tools:
      - get_incident_context
      - find_similar_incidents
```

Exposes the same two actions as MCP tools for external clients (Cursor, Claude Desktop, etc.). Tools return summaries, not raw KVS payloads.

### ✅ Teamwork Graph
**Resolver:** `testTwgRead` (src/index.js:100)
```javascript
resolver.define('testTwgRead', async () => {
  const response = await api.asUser().requestTeamworkGraph({
    query: `query { __typename }`
  });
  return { status: 'SUCCESS', data: response };
});
```

**Scope:** `read:graph:issue:jira` declared in manifest.
**Test:** Returns `{ status: "SUCCESS" }` in unit tests.

## Technical Highlights

### Pure Functions (No Forge Runtime)
- `scoring.js` — Causal Inversion Guard, noisy-OR confidence, deterministic ranking
- `benchmark.js` — Scenario validation, evaluation, metrics (mock fallback exclusion)
- `postmortem.js` — 6-section Markdown from stored data only
- `confluenceFormat.js` — Markdown → Storage Format converter (17 features)
- `ledger.js` / `runStore.js` / `auditLog.js` / `remediation.js` — validated shapes

### Test Coverage
- **147 tests** (`node:test`, no network, no Forge runtime)
- Pure logic: 74 scoring tests, 21 benchmark tests, 10 postmortem tests, 22 confluence format tests
- Resolver empty states: 16 tests (all return SUCCESS/ERROR, never throw)
- Import/MCP: 28 tests with mocked `api.asUser()`

### Resilience
- Every resolver returns structured `SUCCESS` or `ERROR` — never throws unhandled
- Empty ledger, no stored run, no audit index → clear messages, not crashes
- LLM failure → deterministic mock fallback (`fallback_used: true`)
- Benchmark mock fallback → `evaluated: false` → excluded from accuracy
- KVS `FAIL_IF_EXISTS` for append-only audit log

## Demo Video Link
[To be added after recording]

## Installation Instructions
```bash
forge login
forge deploy --non-interactive -e development
forge install --upgrade  # major version due to write:page:confluence
```

## Repository
https://github.com/[username]/sentinel-clean

## License
MIT

---

## Honest Disclosure (Claims Not Fully Verified)

| Feature | Status | Verification Needed |
|---------|--------|---------------------|
| Rovo agent end-to-end | Code complete | Admin enablement + Rovo Studio agent creation |
| MCP external client | Code complete | Admin enablement + third-party client |
| Confluence publish live | Code + unit tests | Live API call on second site |
| Jira/Confluence import live | Code + mock tests | Live permissions, pagination |
| Benchmark live LLM accuracy | Synthetic only | Deploy + real LLM runs |
| Data isolation | By design (per-install KVS) | Two-site test |

All UNVERIFIED items documented in `VERIFICATION.md` and `INSTALL_TEST.md §8`.