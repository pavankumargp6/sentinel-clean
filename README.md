# Sentinel — Incident Analysis for Atlassian Forge

**Codegeist 2026 Submission** — Apps for Software Teams

> "The most dangerous phrase in the language is 'we've always done it this way.'" — Grace Hopper

---

## Problem

Incident response in modern software teams is slow, inconsistent, and often based on tribal knowledge rather than evidence. When an alert fires:

- **Root cause is guessed** — engineers jump to the last deploy without checking if it's actually related
- **Remediation is undocumented** — approvals happen in Slack, decisions aren't auditable
- **Postmortems are written from memory** — after the incident, key facts are lost
- **Knowledge doesn't transfer** — the next incident repeats the same investigation

Sentinel addresses this by enforcing **evidence-first incident analysis** with deterministic scoring, audit trails, and generated postmortems — all within Atlassian Forge.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      ATlassian Forge Platform                   │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐   ┌─────────────┐   ┌─────────────────────┐   │
│  │  Jira       │   │ Confluence  │   │  Teamwork Graph     │   │
│  │  (issues,   │   │  (runbooks, │   │  (dependencies)   │   │
│  │   changes)  │   │   pages)    │   │                     │   │
│  └──────┬──────┘   └──────┬──────┘   └──────────┬──────────┘   │
│         │                 │                     │              │
│         └─────────────────┼─────────────────────┘              │
│                           ▼                                    │
│              ┌────────────────────────┐                         │
│              │   Sentinel Resolvers   │                         │
│              │   (src/index.js)       │                         │
│              └───────────┬────────────┘                         │
│                          │                                       │
│         ┌───────────────┼───────────────┐                       │
│         ▼               ▼               ▼                       │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐               │
│  │ Fact       │  │ Scoring    │  │ Run/Audit  │               │
│  │ Ledger     │  │ Engine     │  │ Store      │               │
│  │ (@forge/kvs)│  │ (pure JS)  │  │ (@forge/kvs)│               │
│  └────────────┘  └────────────┘  └────────────┘               │
│         │               │               │                       │
│         └───────────────┼───────────────┘                       │
│                         ▼                                       │
│              ┌────────────────────────┐                         │
│              │  UI Kit 2 Frontend     │                         │
│              │  (src/frontend/index.jsx)                         │
│              └───────────┬────────────┘                         │
│                          │                                       │
│         ┌───────────────┼───────────────┐                       │
│         ▼               ▼               ▼                       │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐               │
│  │ Rovo Agent │  │ MCP Server │  │ Confluence │               │
│  │ (rovo:agent)│  │ (rovo:mcp) │  │ Publish    │               │
│  └────────────┘  └────────────┘  └────────────┘               │
└─────────────────────────────────────────────────────────────────┘
```

### Data Flow

1. **Evidence Ingestion** — Facts loaded from demo fixtures, imported from Jira issues, or extracted from Confluence runbooks
2. **Deterministic Hypothesis Engine** — Pure-JS rules group causal facts by evidence cluster and propose grounded candidate root causes; no external model call and no Forge LLM credits are used
3. **Deterministic Scoring** — Pure-JS algorithm scores every hypothesis against the full ledger
4. **Proposal & Decision** — Top hypothesis → human-executed remediation proposal → approve/reject recorded in append-only audit log
5. **Postmortem Generation** — Markdown built from stored data only (no model call)
6. **Publish** — Postmortem converted to Confluence Storage Format and created as a page

---

## How Scoring Works (Deterministic, Transparent)

The hypothesis generator **only proposes candidate text and citations**. All scoring is pure JavaScript with explicit rules:

### Evidence Clusters
- Each fact belongs to a `cluster` (e.g., `change-checkout-v2.14.0`)
- Multiple facts in the same cluster (deploy + Jira ticket) represent the **same signal**
- **Noisy-OR** combines per-cluster weights: `1 - ∏(1 - weight)` — prevents double-counting

### Citation Roles
| Role | Fact Types | Contributes to Support? |
|------|------------|------------------------|
| `causal` | deploy, jira_issue, runbook_step, etc. | **Yes** — max weight per cluster via noisy-OR |
| `context` | `alert` | No — shown for completeness only |

### Citation Stances
| Stance | Effect |
|--------|--------|
| `supports` | Adds cluster weight (via noisy-OR) |
| `contradicts` | Subtracts cluster weight (via noisy-OR) |

### Remediation Guard (Causal Inversion Guard)
> A remediation action is a **response** to an incident, never a **cause**.
> Citations to `remediation_action` facts are **blocked** and reported separately.

### Hallucination Guard
Citations to fact IDs **not in the ledger** are rejected and reported as `rejected_citations`.

### Confidence Formula
```
support = noisy-OR of supporting causal clusters
contradiction = noisy-OR of contradicting causal clusters
confidence = clamp(support × (1 − contradiction), 0, 1)
```

### Insufficient Evidence Threshold
- If `support < 0.2` → `insufficient_evidence: true` (hypothesis abstains)

### Ranking (deterministic tie-breaking)
1. Confidence ↓
2. Corroboration (distinct `source_system` values among valid supporting citations) ↓
3. Causal cluster count ↓

### Benchmark Evaluation
- **Cause scenario passes** if rank-1 hypothesis cites a ground-truth cause fact ID (causal, supports)
- **Abstain scenario passes** if no hypothesis clears confidence ≥ 0.5
- **Legacy fallback scenarios** → `evaluated: false`, excluded from accuracy (current production runs always use deterministic rules)
- **Generator errors** → evaluated failure, not valid abstention

---

## Setup

### Prerequisites
- Atlassian Forge CLI (`npm install -g @forge/cli`)
- Node.js `^22.23.4 || ^24.22.1 || >=26.12.1`
- An Atlassian Cloud site (Jira + Confluence)

### Installation
```bash
# Clone and install
cd sentinel-clean
npm install

# Local verification (no Forge CLI auth needed)
npm test              # 154 tests pass
npm run lint          # ESLint passes
node --check src/index.js src/benchmark.js src/fixtures.js src/deterministicHypotheses.js src/demoHypotheses.js src/postmortem.js src/confluenceFormat.js
git diff --check      # No whitespace errors

# Forge deployment (requires auth)
forge login
forge lint
forge deploy --non-interactive -e development

# First install OR scope change (write:page:confluence is major version)
forge install --upgrade
```

### Required Scopes (manifest.yml)
| Scope | Purpose |
|-------|---------|
| `read:jira-work` | Read Jira issues for import |
| `read:graph:issue:jira` | Teamwork Graph query |
| `read:page:confluence` | Read Confluence pages for runbook import |
| `read:space:confluence` | Resolve Confluence space key to numeric space ID |
| `write:page:confluence` | Create postmortem pages |
| `storage:app` | `@forge/kvs` fact ledger, runs, audit log |

### Modules
| Module | Key | Purpose |
|--------|-----|---------|
| `jira:globalPage` | `sentinel-clean-global-page` | Main UI |
| `function` | `resolver` | Main backend resolver handler (17 resolvers) |
| `function` | `getIncidentContext`, `findSimilarIncidents` | Direct action handlers for Rovo/MCP |
| `action` | `get-incident-context-action`, `find-similar-incidents-action` | Rovo/MCP tools |
| `rovo:mcp` | `sentinel-mcp` | MCP server exposing tools |
| `rovo:agent` | `sentinel-agent` | Custom Rovo agent "Sentinel" |
| `app.rovo` | `tag: sentinel` | Rovo discovery metadata (required for `rovo:mcp`) |

---

## Limits & Known Constraints

| Area | Limitation | Status |
|------|------------|--------|
| **Model Calls** | None — deterministic generator and scoring; no `llm` module or `@forge/llm` dependency | ✅ $0 LLM cost |
| **KVS Limits** | 240 KiB per value, 25 MB total | ✅ Index validated on write |
| **Resolver Timeout** | 25 seconds | ✅ Benchmark runs one scenario per invocation |
| **Rovo/MCP** | Requires admin enablement in Forge Console | ⚠️ Manual step |
| **Confluence Publish** | Requires `write:page:confluence` (major version → upgrade) | ✅ Documented |
| **Jira Import** | Reads up to 100 issues per call (pagination not implemented) | ⚠️ Known limit |
| **Confluence Import** | Storage format parser handles `<li>` and numbered `<p>` only | ⚠️ Known limit |
| **Teamwork Graph** | User-permission-filtered dependency lookup; does not affect causal scores, max 25 per direction | Runtime mock tests pass; live test pending |
| **Data Isolation** | KVS is installation-wide, not per-user; use only non-confidential test data until a per-record authorization model is implemented | Known limitation |
| **Runs on Atlassian** | No external egress declared; badge preserved | ✅ Verified |

---

## What Is Real vs Synthetic

| Feature | Real (Production Data) | Synthetic (Demo/Evaluation) |
|---------|------------------------|----------------------------|
| **Fact Ledger** | Jira issues and Confluence runbook steps | Demo fixtures (6 facts), benchmark scenarios (5×) |
| **Incident context** | Teamwork Graph upstream/downstream/linked work (not persisted) | None |
| **Hypotheses** | Deterministic cluster rules over Jira/Confluence/ledger facts | Fixed 3-hypothesis demo fixture + cluster-derived benchmark hypotheses |
| **Scoring** | Pure JS algorithm — **always real** | Same algorithm on synthetic facts |
| **Proposals** | Derived from top-scored hypothesis | Derived from the deterministic demo hypotheses |
| **Audit Log** | Human decisions on real proposals | Human decisions on demo proposals |
| **Postmortem** | Built from stored run/proposal/audits | Built from demo run/proposal/audits |
| **Benchmark** | N/A — evaluation only | 5 developer-authored scenarios with known ground truth |
| **MCP/Rovo Tools** | Read active ledger + stored run, with per-fact provenance | Benchmark matches are explicitly synthetic |
| **Confluence Publish** | Creates real page with real content | N/A (no demo publish) |

> **Key principle:** The scoring algorithm, audit log, postmortem builder, and benchmark harness are **pure functions** tested with Node `node:test` — no Forge runtime required. They produce identical results whether inputs come from a real Atlassian site or synthetic fixtures.

---

## Demo Script (Under 5 Minutes)

**[Watch the public Codegeist 2026 demo (2:41)](https://youtu.be/Po_tkd0RXQs)** · [Devpost project](https://devpost.com/software/sentinel-evidence-first-incident-commander)

The recording shows the live development installation using clearly labelled synthetic incident data. For data handling, see [Privacy notice](PRIVACY.md).

| Time | Action | Judging Criteria |
|------|--------|------------------|
| **0:00–0:30** | **Open app** → shows onboarding message → click **Load demo scenario** | *First-run experience, empty-state handling* |
| **0:30–1:00** | **Evidence tab** → 6 demo facts with source badges (Demo/Jira/Confluence) → click cluster links | *Fact-ledger, deterministic IDs, evidence clusters* |
| **1:00–1:45** | **Hypotheses tab** → click **Run Hypothesis Engine** → scored hypotheses with confidence, evidence, status | *Deterministic cluster rules + scoring, hallucination guard, remediation guard* |
| **1:45–2:30** | **Proposal tab** → click **Get Remediation Proposal** → shows rollback/restart with blast radius → **Approve** | *Proposal from top hypothesis, human-in-the-loop, blast radius* |
| **2:30–3:00** | **Audit tab** → append-only decision with confidence, evidence, note | *Audit trail, accountability* |
| **3:00–3:30** | **Postmortem tab** → click **Generate Postmortem** → Markdown with 6 sections → **Publish to Confluence** | *Postmortem from stored data only, Confluence Storage Format* |
| **3:30–4:00** | **Benchmark tab** → click **Run Benchmark** → 5 synthetic scenarios, metrics (Top-1, Top-3, abstention) | *Synthetic eval, same deterministic generator, deterministic metrics* |
| **4:00–4:30** | **Incident tab** → **Import Jira Issues** (enter project key) → facts appear with "Jira" badge → **Import Confluence Runbook** → steps with "Confluence" badge | *Read-only import, source badges, no overwrites* |
| **4:30–5:00** | **Rovo Agent** (if enabled) → Ask "What caused the checkout latency?" → Agent cites fact IDs, says "insufficient evidence" when unsure | *Rovo agent with tools, evidence-only answers, citation discipline* |

---


## Devpost Submission Text


### Explanation of Forge Usage


Sentinel is built entirely on **Forge UI Kit 2** and **Forge Functions** with the following platform features:

| Forge Feature | Usage in Sentinel |
|---------------|-------------------|
| **UI Kit 2** | `jira:globalPage` module with `Tabs`, `DynamicTable`, `Lozenge`, `SectionMessage`, `CodeBlock`, `TextArea`, `Button`, `Textfield`, `Label`, `Stack`, `Inline`, `Box` — no raw HTML elements in `src/frontend/index.jsx` |
| **Forge Functions (Resolvers)** | All backend logic in `src/index.js` — 16 resolvers including `loadDemoScenario`, `generateHypotheses`, `getProposal`, `recordDecision`, `getPostmortem`, `runBenchmark`, `importJiraIssues`, `importConfluenceRunbook`, `getFactSourceCounts`, `publishPostmortemToConfluence`, `getIncidentContext`, `findSimilarIncidents`, `resetDemoData` |
| **Forge KVS (`@forge/kvs`)** | Fact ledger (deterministic keys), index, stored run, proposal pointer, audit log — versioned index, orphan sweep, FAIL_IF_EXISTS for append-only |
| **Deterministic Hypothesis Engine** | `src/deterministicHypotheses.js` — groups causal ledger facts by evidence cluster, ranks clusters, and emits grounded candidates; demo fixture uses three fixed hypotheses. No `llm` module or `@forge/llm` dependency |
| **Forge API (`@forge/api`)** | `api.asUser().requestJira()` for Jira Search, `api.asUser().requestConfluence()` for page read/create, `api.asUser().requestTeamworkGraph()` for GraphQL |
| **Action Module** | `get-incident-context-action` and `find-similar-incidents-action` — read-only tools for Rovo/MCP, backed by exported `getIncidentContext` / `findSimilarIncidents` function handlers |
| **Rovo MCP (`rovo:mcp`)** | Exposes the two actions as MCP tools for external clients; `app.rovo` metadata declares tag/description/keywords |
| **Rovo Agent (`rovo:agent`)** | Custom agent "Sentinel" with strict prompt: only answer from tools, cite fact IDs, say "insufficient evidence" when unsure |
| **Storage Scope** | `storage:app` for KVS |
| **Egress** | **None declared** — all product APIs via `api.asUser()` (internal Atlassian endpoints) |

### Category: Apps for Software Teams

Sentinel targets **software engineering teams** running incident response in Jira/Confluence:
- On-call engineers → evidence-first hypotheses, not guesses
- Incident commanders → audit trail for decisions, generated postmortems
- Platform teams → benchmark to measure detection accuracy over time

### Bonus Selections with Proof

| Bonus Category | Proof in Repo |
|----------------|---------------|
| **Rovo Agent** | `manifest.yml` → `rovo:agent` module `sentinel-agent` with prompt enforcing citation discipline and "insufficient evidence" fallback; `src/index.js` exports `getIncidentContext` and `findSimilarIncidents` action handlers backed by dedicated function modules |
| **MCP Server** | `manifest.yml` → `rovo:mcp` module `sentinel-mcp` exposing the same two actions plus `app.rovo` discovery metadata; tools return summaries (not raw payloads) with `synthetic: true` labels |
| **Teamwork Graph** | `src/teamworkGraph.js` and `getGraphDependencies` — documented `jiraWorkItemHierarchy` curated query with upstream, downstream and linked results from `api.asUser().requestTeamworkGraph()`; mock transport tests pass, live tenant verification pending |

---

## Screenshot Shot-List

| # | View | Key Elements to Capture |
|---|------|------------------------|
| 1 | **Onboarding / Empty State** | Welcome message, "Load demo scenario" button, empty facts table |
| 2 | **Incident Tab** | Quick actions, Import Jira/Confluence forms, "How Sentinel Scores" panel |
| 3 | **Evidence Tab** | 6 demo facts in `DynamicTable`, source badges (Demo/Jira/Confluence), cluster/environment columns |
| 4 | **Hypotheses Tab** | Scored hypotheses, confidence lozenges (green/yellow/red), evidence citations with "Blocked: X hallucinated" |
| 5 | **Hypotheses Tab (Source Badge)** | Source badge "Deterministic" with model `deterministic-rules-v1`, scored hypotheses, confidence lozenges |
| 6 | **Proposal Tab** | Remediation card: action/target, confidence lozenge, blast radius table, instructions/diff code blocks |
| 7 | **Proposal Decision** | Approve/Reject buttons, note textarea, success toast with audit ID |
| 8 | **Audit Tab** | Append-only table: decision, decided_at, decided_by, confidence, evidence fact IDs, note |
| 9 | **Postmortem Tab** | Full Markdown with 6 sections: Summary, Timeline, Root Cause, Rejected Hypotheses, Decision Lineage, Action Items |
| 10 | **Publish to Confluence Modal** | Space key input, page title input, success state with clickable page link |
| 11 | **Benchmark Tab** | Summary metrics (Top-1, Top-3, abstention), results table with Source/Tally columns |
| 12 | **Fact Source Badges** | Header showing "Seeded: N, Imported: M, Total: X" lozenges |
| 13 | **Rovo Agent Chat** (if enabled) | Agent response citing fact IDs, "insufficient evidence" fallback |

---

## Steps for "Start Sharing Your App" (Produce Install Link)

> **Note:** This requires a Forge CLI login and a target Atlassian site. The commands below assume you have completed `forge login`.

```bash
# 1. Ensure local checks pass
cd ~/sentinel-clean
npm test
npm run lint
node --check src/index.js src/benchmark.js src/fixtures.js src/deterministicHypotheses.js src/demoHypotheses.js src/postmortem.js src/confluenceFormat.js
git diff --check

# 2. Deploy to development environment
forge deploy --non-interactive -e development

# 3. Install on the target site (major version due to new Confluence scopes)
forge install --upgrade
# → Follow prompts: select site URL, select product (Jira/Confluence), confirm scope upgrade

# 4. Get the install link (for sharing)
forge install --upgrade --site <YOUR_SITE_URL> --product jira --environment development --non-interactive
# The output will include the installation URL, or visit:
# https://<YOUR_SITE_URL>/plugins/servlet/ac/<APP_KEY>/sentinel-clean-global-page

# Alternative: In Forge Console → Your App → Environments → Development → "Share" button
# Generates a link like: https://forge.atlassian.com/install/<APP_ID>/<ENVIRONMENT_ID>
```

### Verification After Install
1. Open the app in Jira left nav → "Sentinel"
2. Verify onboarding message appears
3. Click **Load demo scenario** → 6 demo facts load
4. Click **Run Hypothesis Engine** → hypotheses are scored
5. Complete the demo script above

---

## Claims Not Backed by Repo (Honest Disclosure)

| Claim | Status | Evidence Gap |
|-------|--------|--------------|
| "Rovo agent answers from ledger and cites fact IDs" | **CODE + LINT VERIFIED; LIVE CHAT UNVERIFIED** | Action handlers are exported and `forge lint` reports no issues; requires Rovo admin enablement + selecting the Sentinel agent in Rovo Studio to verify live chat |
| "MCP tools return summaries, not raw payloads" | **CODE + LINT VERIFIED; LIVE CLIENT UNVERIFIED** | `src/index.js` exported action handlers return the summary shapes; live Rovo MCP / third-party client connection not yet exercised |
| "Confluence publish creates correctly formatted page" | **CODE + UNIT TESTS; LIVE UNVERIFIED** | `src/confluenceFormat.js` and resolver mock tests pass; live API call with a writable space not verified |
| "Jira/Confluence import works with real data" | **CODE + MOCK TESTS; LIVE UNVERIFIED** | `test/import.test.js` and `test/resolverRuntime.test.js` mock product APIs; live permissions/pagination not verified |
| "Benchmark accuracy" | **SYNTHETIC FIXTURES ONLY; RESOLVER TESTS PASS 5/5** | Five developer-authored synthetic scenarios pass with the deterministic generator; fixtures are not production incidents |
| "Data isolation between sites" | **BY DESIGN** | Forge KVS is per-installation; not empirically tested on two sites |
| "Runs on Atlassian eligibility preserved" | **VERIFIED** | `forge lint` reports no issues and `forge eligibility` reports v7.2.0 eligible for Runs on Atlassian |

> All **UNVERIFIED** items are explicitly marked in `VERIFICATION.md` and `INSTALL_TEST.md §8` requiring a second Atlassian site for manual verification.

---

## License

MIT — See `LICENSE` for details.

---

*Built for Atlassian Codegeist 2026. Sentinel: evidence over ego.*

### Release verification
See [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) for live test fixtures, acceptance gates, demo timing and known limitations. Follow [SHARING_STEPS.md](SHARING_STEPS.md) for judge access.
