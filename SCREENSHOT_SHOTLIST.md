# Sentinel — Screenshot Shot-List

**For Codegeist 2026 submission gallery and demo video thumbnails**

---

## Required Screenshots (13)

| # | Filename | View | Key Elements |
|---|----------|------|--------------|
| 01 | `01-onboarding-empty-state.png` | Onboarding / Empty State | Welcome `SectionMessage`, "Load demo scenario" button, empty facts table with guidance text |
| 02 | `02-incident-tab.png` | Incident Tab | Quick actions (Load/Reset), Jira import form, Confluence import form, "How Sentinel Scores" panel (10 rules) |
| 03 | `03-evidence-tab.png` | Evidence Tab | `DynamicTable` with 11 facts, columns: Fact ID, Type, Cluster, Environment, Source, Summary; source badges (Demo/Jira/Confluence) |
| 04 | `04-hypotheses-tab.png` | Hypotheses Tab | 5 scored hypotheses, confidence lozenges (green/yellow/red), evidence citations, source badge "LLM" |
| 05 | `05-hypotheses-mock-fallback.png` | Hypotheses Tab (Mock) | Warning `SectionMessage`: "This run used the deterministic mock instead of Forge LLM", source badge "Mock fallback" (warning) |
| 06 | `06-proposal-tab.png` | Proposal Tab | Remediation card: action/target, confidence lozenge, blast radius table, instructions + diff code blocks |
| 07 | `07-proposal-decision.png` | Proposal Decision | Approve/Reject buttons, note `TextArea`, success toast with audit ID |
| 08 | `08-audit-tab.png` | Audit Tab | `DynamicTable` with audit entries: decision, decided_at, decided_by, confidence, evidence fact IDs, note |
| 09 | `09-postmortem-tab.png` | Postmortem Tab | Full Markdown in `CodeBlock` with 6 sections: Summary, Timeline, Root Cause, Rejected Hypotheses, Decision Lineage, Action Items |
| 10 | `10-publish-modal.png` | Publish to Confluence Modal | Space key input, page title input, "Create Page" button, success state with clickable page link |
| 11 | `11-benchmark-tab.png` | Benchmark Tab | Summary metrics (Top-1, Top-3, Abstention), results table with Source (LLM/Mock) and Tally columns, "Label: synthetic scenarios authored by the developer" |
| 12 | `12-source-badges.png` | Header / Incident Tab | "Fact sources:" lozenges: "Seeded: N", "Imported: M", "Total: X" |
| 13 | `13-rovo-agent.png` | Rovo Agent Chat | Agent response citing fact IDs (e.g., "fact_deploy_root_001"), "insufficient evidence" fallback |

---

## Capture Specifications

| Spec | Value |
|------|-------|
| Resolution | 1920×1080 minimum (Devpost gallery) |
| Format | PNG (lossless) or high-quality JPG |
| Browser | Chrome/Edge latest (Forge UI Kit 2 rendering) |
| Theme | Light mode (default) |
| Zoom | 100% (no browser zoom) |

---

## Annotation Guidelines

For each screenshot, consider adding subtle annotations (in post-processing):

| # | Annotation |
|---|------------|
| 01 | Arrow → "Load demo scenario" |
| 02 | Box around "How Sentinel Scores" panel |
| 03 | Highlight source badge column |
| 04 | Highlight confidence lozenge colors |
| 05 | Highlight mock fallback warning |
| 06 | Highlight blast radius + confidence |
| 07 | Highlight audit ID in toast |
| 08 | Highlight append-only nature |
| 09 | Label 6 sections in Markdown |
| 10 | Highlight page link |
| 11 | Highlight "synthetic" label + mock exclusion |
| 12 | Highlight Seeded vs Imported |
| 13 | Highlight fact ID citation |

---

## Optional / Bonus Shots

| View | Why |
|------|-----|
| Loading states (spinner/text) | Shows UX polish |
| Error messages (SectionMessage error) | Shows graceful failure |
| Empty states in each tab | Shows guidance |
| Jira import success (with facts) | Shows read-only import |
| Confluence import success (with steps) | Shows runbook extraction |
| Benchmark partial run | Shows incremental results |

---

## File Organization for Submission

```
screenshots/
├── 01-onboarding-empty-state.png
├── 02-incident-tab.png
├── 03-evidence-tab.png
├── 04-hypotheses-tab.png
├── 05-hypotheses-mock-fallback.png
├── 06-proposal-tab.png
├── 07-proposal-decision.png
├── 08-audit-tab.png
├── 09-postmortem-tab.png
├── 10-publish-modal.png
├── 11-benchmark-tab.png
├── 12-source-badges.png
└── 13-rovo-agent.png
```

---

## Devpost Gallery Order

1. **Hero**: `03-evidence-tab.png` (most data-dense, shows core value)
2. **Flow**: `04-hypotheses-tab.png` → `06-proposal-tab.png` → `09-postmortem-tab.png`
3. **Innovation**: `11-benchmark-tab.png` → `13-rovo-agent.png`
4. **UX**: `01-onboarding-empty-state.png` → `12-source-badges.png`
5. **Technical**: `08-audit-tab.png` → `10-publish-modal.png`
6. **Resilience**: `05-hypotheses-mock-fallback.png`

---

## Thumbnail for Devpost

- Use `03-evidence-tab.png` cropped to 16:9
- Add overlay: "Sentinel — Evidence-First Incident Analysis"
- Ensure text readable at 200px width

---

## Video Thumbnail (if recording demo)

- Frame at 1:15 (Hypotheses tab with 5 scored results)
- Or 3:15 (Postmortem with full Markdown)
- Title overlay: "Sentinel Demo — 5 Minutes"