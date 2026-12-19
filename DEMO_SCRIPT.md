# Sentinel Demo Script — Under 5 Minutes

**Mapped to Codegeist 2026 Judging Criteria**

| Criteria | Weight | Demo Coverage |
|----------|--------|---------------|
| Technical Implementation | 30% | Forge modules, KVS, LLM, API, pure JS scoring |
| Problem Solving | 25% | Evidence-first incident analysis, no guessing |
| User Experience | 20% | UI Kit 2 tabs, loading/empty states, onboarding |
| Innovation | 15% | Deterministic scoring, Rovo agent, MCP, benchmark |
| Presentation | 10% | Clear narrative, honest real vs synthetic |

---

## Demo Flow (5 Minutes)

### 0:00–0:30 — Onboarding & Empty State (Problem Solving, UX)
**Action:** Open app → observe welcome message
**Say:** "Sentinel starts with an empty ledger. No hidden data, no assumptions. The onboarding tells you exactly what to do."
**Show:** `SectionMessage` with "Welcome to Sentinel", "Load demo scenario" button

### 0:30–1:00 — Load Demo Scenario (Technical Implementation)
**Action:** Click **Load demo scenario**
**Say:** "Deterministic fact IDs — loading twice overwrites the same keys, no duplicates. 6 demo facts: alert, root deploy, Jira change, decoy deploy, runbook step, remediation action. Imported Jira/Confluence facts appear alongside them with their own source badges."
**Show:** Evidence tab → 6 demo rows in `DynamicTable`, source badges (Seeded/Imported/Total)

### 1:00–1:45 — Run Hypothesis Engine (Innovation, Technical)
**Action:** Click **Run Hypothesis Engine** → wait for 3 scored hypotheses
**Say:** "Forge LLM (Claude) generates hypotheses when available. If it fails — network, timeout, malformed JSON — we fall back to a deterministic mock. The mock is NOT the product; it's the safety net. Scoring is ALWAYS pure JavaScript."
**Show:** 
- Hypotheses tab → 3 scored hypotheses
- Confidence lozenges (Green ≥0.7, Yellow ≥0.4, Red <0.4)
- Evidence citations with "Blocked: X hallucinated facts"
- Source badge: "LLM" (green) or "Mock fallback" (warning)

### 1:45–2:30 — Remediation Proposal (Problem Solving, UX)
**Action:** Click **Get Remediation Proposal** → shows rollback with blast radius → Click **Approve** with note
**Say:** "Proposal comes from the TOP-RANKED hypothesis only. No re-generation. Human executes — Sentinel never rolls back or restarts. Blast radius from seeded fixture table. Decision recorded in append-only audit log with confidence, evidence, note."
**Show:**
- Proposal card: action, target, confidence lozenge
- Blast radius table (services, owners, dependents)
- Instructions + diff code blocks
- Approve/Reject buttons → success toast with audit ID

### 2:30–3:00 — Audit Log (Technical Implementation)
**Action:** Navigate to Audit tab
**Say:** "Append-only. Every decision immutable. FAIL_IF_EXISTS on KVS guarantees no overwrites. Full lineage: decision, timestamp, decider, confidence at decision, evidence fact IDs, note."
**Show:** Audit table with 1+ entries

### 3:00–3:30 — Postmortem Generation (Problem Solving, Innovation)
**Action:** Click **Generate Postmortem** → scroll through Markdown
**Say:** "ZERO model calls. Built entirely from stored run, proposal, audit log, and ledger. 6 sections: Summary, Timeline (all facts sorted by observed_at), Root Cause (top hypothesis + valid citations), Rejected Hypotheses (with reasons), Decision Lineage (audit records), Action Items (suggestions only)."
**Show:** Full Markdown in `CodeBlock`

### 3:30–4:00 — Publish to Confluence (Technical, Innovation)
**Action:** Click **Publish to Confluence** → enter space key "OPS", title "Postmortem: 2026-01-15" → Create Page
**Say:** "Markdown → Confluence Storage Format (XHTML) via pure JS converter. Space key → numeric ID lookup. Page created as invoking user. Stored postmortem unchanged — publish is side-effect only."
**Show:** Modal → success state with clickable page link

### 4:00–4:30 — Benchmark (Innovation, Technical)
**Action:** Click **Run Benchmark** → wait for 5 scenarios → show metrics
**Say:** "5 developer-authored synthetic scenarios with KNOWN ground truth. Not production data. Runs one scenario per resolver invocation (25s timeout). Mock fallback scenarios marked `evaluated: false` and EXCLUDED from accuracy. Metrics: Top-1, Top-3, Abstention correctness. Running tallies persist across runs."
**Show:** 
- Summary metrics (Top-1 accuracy, Top-3, Abstention)
- Results table with Source (LLM/Mock) and Tally columns
- "Label: synthetic scenarios authored by the developer"

### 4:30–5:00 — Import & Rovo (Innovation, Problem Solving)
**Action:** Incident tab → Enter Jira project key → Import → Enter Confluence page ID → Import
**Say:** "Read-only import. Jira issues → `jira_issue` facts with deterministic IDs. Confluence page → `runbook_step` facts from `<li>` and numbered `<p>`. Never overwrites existing facts. Source badges update: Seeded/Imported/Total."
**Show:** Evidence tab → new facts with "Jira" and "Confluence" badges

**If Rovo enabled:** Ask agent "What caused the checkout latency?"
**Say:** "Rovo agent 'Sentinel' with strict prompt: only answer from tools, cite fact IDs, say 'insufficient evidence' when unsure. MCP server exposes same tools for external clients."

---

## Key Talking Points (If Asked)

| Question | Answer |
|----------|--------|
| "Why not just use the LLM for everything?" | LLM generates text; scoring is deterministic. We don't trust probabilistic models for confidence calculations. |
| "What if the LLM is wrong?" | Hallucination guard rejects unknown fact IDs. Remediation guard blocks response actions as causes. Scoring validates every citation. |
| "Is the benchmark realistic?" | It's synthetic — 5 scenarios with known answers. Measures whether the PIPELINE (generation + scoring) recovers the ground truth. Mock fallbacks excluded. |
| "Can this run without Forge LLM?" | Yes. Deterministic mock fallback is the default path if LLM unavailable. App is fully functional without it. |
| "How does this differ from Jira Automation?" | Evidence-first, not trigger-first. Audit trail. Generated postmortems. Benchmark for accuracy. Rovo agent for natural language queries. |
| "What about data privacy?" | All data in your site's KVS. `api.asUser()` for product APIs — your permissions. No external egress declared. |

---

## Demo Checklist (Pre-Flight)

- [ ] `npm test` passes (158 tests)
- [ ] `npm run lint` passes
- [ ] `forge deploy` completed
- [ ] `forge install --upgrade` completed
- [ ] App opens in Jira left nav
- [ ] Onboarding message visible
- [ ] Demo scenario loads 6 facts
- [ ] Hypothesis engine runs (LLM or mock)
- [ ] Proposal generates and can be approved
- [ ] Audit log shows decision
- [ ] Postmortem generates with 6 sections
- [ ] Publish to Confluence works (if perms)
- [ ] Benchmark completes 5 scenarios
- [ ] Import Jira/Confluence works (if perms)

---

## Fallback Plan (If Live Demo Fails)

| Failure | Fallback |
|---------|----------|
| Forge LLM unavailable | Mock fallback — shows "LLM fallback used" notice, still scores 3 hypotheses |
| Confluence publish 403 | Show error message — "Access denied: you do not have permission" (graceful) |
| Jira import 404 | Show "No issues found" — not a crash |
| Benchmark times out | Show partial results — "X scenario(s) still pending" |
| Rovo not enabled | Skip agent demo — show MCP tools in manifest |

---

## Timekeeper Notes

| Segment | Target | Hard Limit |
|---------|--------|------------|
| Onboarding + Load | 0:30 | 0:45 |
| Hypotheses | 0:45 | 1:00 |
| Proposal + Decision | 0:45 | 1:00 |
| Audit | 0:15 | 0:30 |
| Postmortem | 0:30 | 0:45 |
| Confluence Publish | 0:30 | 0:45 |
| Benchmark | 0:30 | 0:45 |
| Import + Rovo | 0:30 | 0:45 |
| **Total** | **4:15** | **5:00** |

**Buffer:** 45 seconds for transitions, questions, or retries.