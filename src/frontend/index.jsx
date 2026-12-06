import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  CodeBlock,
  DynamicTable,
  Inline,
  Label,
  Link,
  Lozenge,
  SectionMessage,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import ForgeReconciler from '@forge/react';
import { invoke } from '@forge/bridge';

import {
  BENCHMARK_LABEL,
  summarizeBenchmarkResults,
  updateBenchmarkTallies,
} from '../benchmark.js';

const TABLE_HEAD = {
  cells: [
    { key: 'type', content: 'Type', isSortable: true },
    { key: 'summary', content: 'Summary', isSortable: true, shouldTruncate: true },
    { key: 'weight', content: 'Weight', isSortable: true },
    { key: 'cluster', content: 'Cluster', isSortable: true },
    { key: 'environment', content: 'Environment', isSortable: true },
  ],
};

const HYPOTHESIS_TABLE_HEAD = {
  cells: [
    { key: 'rank', content: 'Rank', isSortable: true },
    { key: 'hypothesis', content: 'Hypothesis', isSortable: true },
    { key: 'confidence', content: 'Confidence', isSortable: true },
    { key: 'corroboration', content: 'Corroboration', isSortable: true },
    { key: 'status', content: 'Status', isSortable: true },
    {
      key: 'evidence',
      content: 'Evidence Cited',
      isSortable: true,
      shouldTruncate: true,
    },
  ],
};

const EVIDENCE_HEAD = {
  cells: [
    { key: 'fact', content: 'Fact', isSortable: true },
    { key: 'stance', content: 'Stance', isSortable: true },
    { key: 'role', content: 'Role', isSortable: true },
  ],
};

const BLAST_RADIUS_HEAD = {
  cells: [
    { key: 'service', content: 'Service', isSortable: true },
    { key: 'owner', content: 'Owner', isSortable: true },
    {
      key: 'dependents',
      content: 'Dependents',
      isSortable: true,
      shouldTruncate: true,
    },
  ],
};

const AUDIT_HEAD = {
  cells: [
    { key: 'decision', content: 'Decision', isSortable: true },
    { key: 'proposal', content: 'Proposal', isSortable: true },
    { key: 'confidence', content: 'Confidence', isSortable: true },
    { key: 'corroboration', content: 'Corroboration', isSortable: true },
    { key: 'note', content: 'Note', isSortable: true, shouldTruncate: true },
    { key: 'decided_by', content: 'Decided By', isSortable: true },
    { key: 'decided_at', content: 'Decided At', isSortable: true },
  ],
};

function messageFor(error) {
  return error?.message || String(error);
}

function evidenceRows(citations) {
  if (!Array.isArray(citations) || citations.length === 0) {
    return [];
  }
  return citations.map((c, i) => ({
    key: `evidence:${c.fact_id}:${i}`,
    cells: [
      { key: `evidence:${c.fact_id}:${i}:fact`, content: c.fact_id },
      { key: `evidence:${c.fact_id}:${i}:stance`, content: c.stance },
      { key: `evidence:${c.fact_id}:${i}:role`, content: c.role },
    ],
  }));
}

function blastRadiusRows(blastRadius) {
  if (!Array.isArray(blastRadius) || blastRadius.length === 0) {
    return [];
  }
  return blastRadius.map((b, i) => ({
    key: `blast:${b.service}:${i}`,
    cells: [
      { key: `blast:${b.service}:${i}:service`, content: b.service },
      { key: `blast:${b.service}:${i}:owner`, content: b.owner || 'unknown' },
      {
        key: `blast:${b.service}:${i}:dependents`,
        content: Array.isArray(b.dependents) ? b.dependents.join(', ') : 'none',
      },
    ],
  }));
}

function sourceLabel(run) {
  if (!run) {
    return null;
  }
  return run.fallback_used || run.source === 'mock' ? 'Mock (fallback)' : 'LLM';
}

function SourceBadge({ source, fallback }) {
  if (fallback) {
    return <Lozenge appearance="warning">Mock (fallback)</Lozenge>;
  }
  return source === 'llm' ? (
    <Lozenge appearance="success">LLM</Lozenge>
  ) : (
    <Lozenge appearance="default">Mock</Lozenge>
  );
}

function FactSourceBadge({ sourceSystem }) {
  if (sourceSystem === 'jira') {
    return <Lozenge appearance="default">Jira</Lozenge>;
  }
  if (sourceSystem === 'confluence') {
    return <Lozenge appearance="default">Confluence</Lozenge>;
  }
  return <Lozenge appearance="default">Demo</Lozenge>;
}

function ConfidenceLozenge({ confidence }) {
  if (!Number.isFinite(confidence)) {
    return <Lozenge appearance="default">n/a</Lozenge>;
  }
  if (confidence >= 0.7) {
    return <Lozenge appearance="success">{confidence.toFixed(2)}</Lozenge>;
  }
  if (confidence >= 0.4) {
    return <Lozenge appearance="warning">{confidence.toFixed(2)}</Lozenge>;
  }
  return <Lozenge appearance="removed">{confidence.toFixed(2)}</Lozenge>;
}

function benchmarkTallyLabel(tallies, scenarioId) {
  if (!tallies || !tallies[scenarioId]) {
    return '—';
  }
  const t = tallies[scenarioId];
  return `Pass: ${t.pass_count}, Fail: ${t.fail_count}, Errors: ${t.error_count}, Skipped: ${t.skipped_count}`;
}

const App = () => {
  const [facts, setFacts] = useState([]);
  const [hypotheses, setHypotheses] = useState([]);
  const [engineRun, setEngineRun] = useState(null);
  const [proposalRun, setProposalRun] = useState(null);
  const [auditLog, setAuditLog] = useState([]);
  const [postmortem, setPostmortem] = useState(null);
  const [benchmarkResults, setBenchmarkResults] = useState([]);
  const [benchmarkMetrics, setBenchmarkMetrics] = useState(null);
  const [showOnboarding, setShowOnboarding] = useState(true);
  const [message, setMessage] = useState(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isEngineLoading, setIsEngineLoading] = useState(false);
  const [isProposalLoading, setIsProposalLoading] = useState(false);
  const [isDecisionLoading, setIsDecisionLoading] = useState(false);
  const [isPostmortemLoading, setIsPostmortemLoading] = useState(false);
  const [isBenchmarkLoading, setIsBenchmarkLoading] = useState(false);
  const [isImportLoading, setIsImportLoading] = useState(false);
  const [isPublishLoading, setIsPublishLoading] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [publishResult, setPublishResult] = useState(null);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [jiraProjectKey, setJiraProjectKey] = useState('');
  const [jiraJql, setJiraJql] = useState('project = OPS AND created >= -30d');
  const [jiraMaxResults, setJiraMaxResults] = useState('50');
  const [confluencePageId, setConfluencePageId] = useState('');
  const [confluenceSpaceKey, setConfluenceSpaceKey] = useState('');
  const [confluencePageTitle, setConfluencePageTitle] = useState('');
  const [decision, setDecision] = useState(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [benchmarkState, setBenchmarkState] = useState({ pending: [], completed: [], tallies: {} });

  const sourceCounts = React.useMemo(() => {
    const counts = { seeded: 0, imported: 0, total: 0 };
    for (const f of facts) {
      counts.total++;
      if (f.source_system === 'jira' || f.source_system === 'confluence') {
        counts.imported++;
      } else {
        counts.seeded++;
      }
    }
    return counts;
  }, [facts]);

  const isLoading =
    isEngineLoading ||
    isProposalLoading ||
    isDecisionLoading ||
    isPostmortemLoading ||
    isBenchmarkLoading ||
    isImportLoading ||
    isPublishLoading;

  const [active, setActive] = useState(true);

  useEffect(() => {
    setActive(true);
    return () => setActive(false);
  }, []);

  useEffect(() => {
    if (active) {
      invoke('getAuditLog').then((result) => {
        if (result.status === 'SUCCESS' && Array.isArray(result.audits)) {
          setAuditLog(result.audits);
        }
      });
    }
  }, [active]);

  useEffect(() => {
    if (active) {
      handleLoadPostmortem();
    }
  }, [active]);

  useEffect(() => {
    if (active) {
      invoke('getLedger').then((result) => {
        if (result.status === 'SUCCESS' && Array.isArray(result.facts)) {
          setFacts(result.facts);
        }
      });
    }
  }, [active]);

  return (
    <>
      {/* Header with onboarding */}
      <Stack space="space.200">
        <Box>
          <Inline alignBlock="center" space="space.300">
            <Strong>Sentinel Fact Ledger</Strong>
            <Lozenge appearance="information">Codegeist 2026</Lozenge>
          </Inline>
        </Box>

        {showOnboarding && (
          <SectionMessage appearance="information" title="Welcome to Sentinel">
            <Text>
              This app demonstrates incident analysis with a fact-ledger, deterministic scoring,
              and optional Forge LLM. To get started, click <Strong>Load demo scenario</Strong>
              below. It will populate the ledger with deterministic facts for a checkout incident.
            </Text>
            <Text>
              After loading, use the tabs to explore: <Strong>Evidence</Strong> (facts),
              <Strong>Hypotheses</Strong> (scored causes), <Strong>Proposal</Strong> (remediation),
              <Strong>Audit</Strong> (decisions), <Strong>Postmortem</Strong> (Markdown export),
              and <Strong>Benchmark</Strong> (synthetic evaluation).
            </Text>
            <Button
              appearance="link"
              onClick={() => setShowOnboarding(false)}
            >
              Dismiss
            </Button>
          </SectionMessage>
        )}

        {message && (
          <SectionMessage appearance={message.appearance} title={message.title}>
            <Text>{message.text}</Text>
          </SectionMessage>
        )}

        {/* Fact source badge */}
        {sourceCounts.total > 0 && (
          <Box>
            <Inline alignBlock="center" space="space.200">
              <Text weight="bold">Fact sources:</Text>
              <Lozenge appearance="default">{`Seeded: ${sourceCounts.seeded}`}</Lozenge>
              <Lozenge appearance="default">{`Imported: ${sourceCounts.imported}`}</Lozenge>
              <Lozenge appearance="information">{`Total: ${sourceCounts.total}`}</Lozenge>
            </Inline>
          </Box>
        )}

        {/* Main content tabs */}
        <Tabs id="sentinel-tabs">
          <TabList>
            <Tab>Incident</Tab>
            <Tab>Evidence</Tab>
            <Tab>Hypotheses</Tab>
            <Tab>Proposal</Tab>
            <Tab>Audit</Tab>
            <Tab>Postmortem</Tab>
            <Tab>Benchmark</Tab>
          </TabList>

          {/* Incident Tab - Controls */}
          <TabPanel>
            <Stack space="space.300">
              <Box>
                <Strong>Quick Actions</Strong>
                <Text>
                  Demo-only evidence for a checkout incident. Loading the scenario writes
                  deterministic fact IDs, so loading it again overwrites the same keys
                  instead of creating duplicates.
                </Text>
                <Inline space="space.200">
                  <Button
                    appearance="primary"
                    onClick={handleLoad}
                    isDisabled={isBusy}
                  >
                    Load demo scenario
                  </Button>
                  <Button
                    appearance="danger"
                    onClick={handleReset}
                    isDisabled={isBusy}
                  >
                    Reset demo data
                  </Button>
                </Inline>
              </Box>

              <Box>
                <Strong>Import from Jira / Confluence</Strong>
                <Text>
                  Read-only import: fetches recent Jira issues from a project and/or a Confluence
                  runbook page, maps them to facts, and stores them alongside the demo facts.
                  Imported facts are labelled with their source (jira/confluence) and never
                  overwrite existing facts.
                </Text>
                <Stack space="space.200">
                  <Label labelFor="jira-project-key">Jira Project Key</Label>
                  <Textfield
                    id="jira-project-key"
                    name="jira-project-key"
                    placeholder="e.g., OPS, PROJ"
                    value={jiraProjectKey}
                    onChange={(e) => setJiraProjectKey(e.target?.value || '')}
                    isDisabled={isBusy}
                  />
                  <Label labelFor="jira-jql">Optional JQL Filter</Label>
                  <Textfield
                    id="jira-jql"
                    name="jira-jql"
                    placeholder="project = OPS AND created >= -30d"
                    value={jiraJql}
                    onChange={(e) => setJiraJql(e.target?.value || '')}
                    isDisabled={isBusy}
                  />
                  <Label labelFor="jira-max-results">Max Results</Label>
                  <Textfield
                    id="jira-max-results"
                    name="jira-max-results"
                    type="number"
                    value={jiraMaxResults}
                    onChange={(e) => setJiraMaxResults(e.target?.value || '50')}
                    isDisabled={isBusy}
                  />
                  <Button
                    appearance="primary"
                    onClick={handleImportJira}
                    isDisabled={isBusy || !jiraProjectKey.trim()}
                  >
                    Import Jira Issues
                  </Button>
                </Stack>
                <Stack space="space.200">
                  <Label labelFor="confluence-page-id">Confluence Page ID</Label>
                  <Textfield
                    id="confluence-page-id"
                    name="confluence-page-id"
                    placeholder="e.g., 123456"
                    value={confluencePageId}
                    onChange={(e) => setConfluencePageId(e.target?.value || '')}
                    isDisabled={isBusy}
                  />
                  <Button
                    appearance="primary"
                    onClick={handleImportConfluence}
                    isDisabled={isBusy || !confluencePageId.trim()}
                  >
                    Import Confluence Runbook
                  </Button>
                </Stack>
                {importResult && (
                  <SectionMessage
                    appearance="information"
                    title={`Imported ${importResult.imported} fact(s) from ${importResult.type === 'jira' ? 'Jira' : 'Confluence'}`}
                  >
                    <Text>{importResult.message || ''}</Text>
                    {importResult.errors && importResult.errors.length > 0 && (
                      <Text>{`Skipped: ${importResult.errors.slice(0, 3).join('; ')}${importResult.errors.length > 3 ? '...' : ''}`}</Text>
                    )}
                  </SectionMessage>
                )}
              </Box>

              <Box>
                <Strong>How Sentinel Scores</Strong>
                <Text>
                  Sentinel uses a deterministic, transparent scoring algorithm. No model is involved
                  in scoring — the LLM only generates hypothesis text. The rules:
                </Text>
                <Stack space="space.100">
                  <Text>• <Strong>Evidence clusters:</Strong> Each fact belongs to a cluster (e.g., a deploy, a Jira ticket). Multiple facts in the same cluster count once (noisy-OR).</Text>
                  <Text>• <Strong>Support:</Strong> Facts cited as <Strong>supports</Strong> add weight. Facts cited as <Strong>contradicts</Strong> subtract weight.</Text>
                  <Text>• <Strong>Context:</Strong> Alerts and neutral facts cited as <Strong>context</Strong> add no causal support.</Text>
                  <Text>• <Strong>Remediation guard:</Strong> Citations to <Strong>remediation_action</Strong> facts are always rejected as root causes.</Text>
                  <Text>• <Strong>Hallucination guard:</Strong> Citations to non-existent fact IDs are rejected (hallucinated).</Text>
                  <Text>• <Strong>Confidence:</Strong> <CodeBlock language="text" text="confidence = support × (1 − contradiction)" /> — bounded [0, 1].</Text>
                  <Text>• <Strong>Insufficient evidence:</Strong> Support &lt; 0.2 → hypothesis marked "Insufficient Evidence" (abstains).</Text>
                  <Text>• <Strong>Ranking:</Strong> Confidence ↓, then corroboration count ↓, then causal cluster count ↓.</Text>
                  <Text>• <Strong>Benchmark:</Strong> 5 synthetic scenarios with known ground truth. Mock fallback runs are excluded from accuracy.</Text>
                </Stack>
              </Box>
            </Stack>
          </TabPanel>

          {/* Evidence Tab */}
          <TabPanel>
            <Stack space="space.300">
              <Box>
                <Inline alignBlock="center" space="space.300">
                  <Strong>Sentinel Facts</Strong>
                  <Text color="color.text.subtle">
                    {facts.length} fact{facts.length === 1 ? '' : 's'} in ledger
                  </Text>
                </Inline>
              </Box>
              <DynamicTable
                caption="Fact Ledger"
                head={TABLE_HEAD}
                rows={facts.map((f) => ({
                  key: f.fact_id,
                  cells: [
                    { key: `${f.fact_id}:type`, content: f.type },
                    { key: `${f.fact_id}:summary`, content: f.summary, shouldTruncate: true },
                    { key: `${f.fact_id}:weight`, content: String(f.weight) },
                    { key: `${f.fact_id}:cluster`, content: f.cluster },
                    { key: `${f.fact_id}:environment`, content: f.environment },
                  ],
                }))}
                emptyView={
                  <>
                    <Text>No facts loaded yet.</Text>
                    <Text color="color.text.subtle">Go to the Incident tab and click "Load demo scenario" or import from Jira/Confluence.</Text>
                  </>
                }
              />
            </Stack>
          </TabPanel>

          {/* Hypotheses Tab */}
          <TabPanel>
            <Stack space="space.300">
              <Box>
                <Inline alignBlock="center" space="space.300">
                  <Strong>Scored Hypotheses</Strong>
                  {engineRun && (
                    <Inline alignBlock="center" space="space.100">
                      <Text>Run source:</Text>
                      <SourceBadge source={engineRun.source} fallback={engineRun.fallback_used} />
                      {engineRun.source === 'llm' && engineRun.model && (
                        <Text color="color.text.subtle">({engineRun.model})</Text>
                      )}
                    </Inline>
                  )}
                </Inline>
              </Box>
              <DynamicTable
                caption="Hypothesis Rankings"
                head={HYPOTHESIS_TABLE_HEAD}
                rows={hypotheses.map((h) => ({
                  key: h.id || `hyp:${h.hypothesis}`,
                  cells: [
                    { key: `${h.id || h.hypothesis}:rank`, content: String(h.rank) },
                    { key: `${h.id || h.hypothesis}:hypothesis`, content: h.hypothesis },
                    { key: `${h.id || h.hypothesis}:confidence`, content: typeof h.confidence === 'number' ? h.confidence.toFixed(2) : 'n/a' },
                    { key: `${h.id || h.hypothesis}:corroboration`, content: String(h.corroboration) },
                    { key: `${h.id || h.hypothesis}:status`, content: (
                      <Lozenge appearance={
                        h.insufficient_evidence ? 'warning' :
                        h.confidence >= 0.7 ? 'success' :
                        h.confidence >= 0.4 ? 'information' : 'default'
                      }>
                        {h.insufficient_evidence ? 'Insufficient Evidence' :
                         h.confidence >= 0.7 ? 'High Confidence' :
                         h.confidence >= 0.4 ? 'Moderate' : 'Low Confidence'}
                      </Lozenge>
                    )},
                    {
                      key: `${h.id || h.hypothesis}:evidence`,
                      content: Array.isArray(h.citations) && h.citations.length > 0
                        ? h.citations.map((c) => `${c.fact_id} (${c.stance})`).join('; ')
                        : 'none',
                      shouldTruncate: true,
                    },
                  ],
                }))}
                emptyView={
                  <>
                    <Text>No hypotheses scored yet.</Text>
                    <Text color="color.text.subtle">Click "Run Hypothesis Engine" above.</Text>
                  </>
                }
              />
            </Stack>
          </TabPanel>

          {/* Proposal Tab */}
          <TabPanel>
            <Stack space="space.300">
              {proposalRun && proposalRun.top_hypothesis ? (
                <>
                  <Box>
                    <Inline alignBlock="center" space="space.300">
                      <Strong>Remediation Proposal</Strong>
                      <Inline alignBlock="center" space="space.100">
                        <Text>Run source: </Text>
                        <SourceBadge source={proposalRun.source} fallback={proposalRun.fallback_used} />
                        {proposalRun.source === 'llm' && proposalRun.model && (
                          <Text color="color.text.subtle">({proposalRun.model})</Text>
                        )}
                      </Inline>
                      {proposalRun.fallback_used && (
                        <Text color="color.text.subtle">
                           Fallback reason: {proposalRun.fallback_reason || 'unknown'}
                        </Text>
                      )}
                    </Inline>
                    {proposalRun.run_created_at && (
                      <Text color="color.text.subtle">Run scored at: {proposalRun.run_created_at}</Text>
                    )}
                    <Text>
                      {proposalRun.top_hypothesis.insufficient_evidence
                        ? 'Top hypothesis has insufficient evidence — no automated proposal generated.'
                        : 'Based on the highest-confidence hypothesis, Sentinel proposes a rollback action.'
                      }
                    </Text>
                  </Box>

                  <Box>
                    <Strong>Top Hypothesis (Rank {proposalRun.top_hypothesis.rank})</Strong>
                    <Text>{proposalRun.top_hypothesis.hypothesis}</Text>
                    <Text>Confidence: <ConfidenceLozenge confidence={proposalRun.top_hypothesis.confidence} /></Text>
                    <Text>Corroboration: {proposalRun.top_hypothesis.corroboration}</Text>
                  </Box>

                  <Box>
                    <Strong>Evidence Cited</Strong>
                    <DynamicTable
                      head={EVIDENCE_HEAD}
                      rows={evidenceRows(
                        proposalRun.top_hypothesis
                          ? proposalRun.top_hypothesis.citations
                          : [],
                      )}
                      emptyView="No evidence cited."
                    />
                    <Text>Blast radius (seeded demo data):</Text>
                    <DynamicTable
                      caption="Blast radius"
                      head={BLAST_RADIUS_HEAD}
                      rows={blastRadiusRows(proposalRun.proposal.blast_radius)}
                      emptyView="No blast radius data for this target."
                    />
                    <Text>Human-executed instructions:</Text>
                    <CodeBlock
                      text={proposalRun.proposal.instructions || ''}
                      language="text"
                    />
                    <Text>Text diff / rollback instructions:</Text>
                    <CodeBlock text={proposalRun.proposal.diff || ''} language="text" />
                    <Label labelFor="decision-note">Note (optional)</Label>
                    <TextArea
                      id="decision-note"
                      name="decision-note"
                      placeholder="Add a note for the audit log"
                      value={decisionNote}
                      onChange={(event) =>
                        setDecisionNote(event && event.target ? event.target.value : '')
                      }
                      isDisabled={decision !== null || isDecisionLoading}
                      minimumRows={3}
                    />
                    <Inline space="space.200">
                      <Button
                        appearance="success"
                        onClick={() => handleDecision('approve')}
                        isDisabled={decision !== null || isDecisionLoading}
                      >
                        Approve
                      </Button>
                      <Button
                        appearance="danger"
                        onClick={() => handleDecision('reject')}
                        isDisabled={decision !== null || isDecisionLoading}
                      >
                        Reject
                      </Button>
                    </Inline>
                    {decision && (
                      <SectionMessage
                        appearance={decision === 'approve' ? 'success' : 'error'}
                        title={decision === 'approve' ? 'Proposal approved' : 'Proposal rejected'}
                      >
                        <Text>
                          {decision === 'approve'
                            ? 'Proposal recorded in audit log. Ready for execution.'
                            : 'Proposal rejected. No audit entry created for this run.'}
                        </Text>
                      </SectionMessage>
                    )}
                  </Box>
                </>
              ) : (
                <Box>
                  <Text>No proposal available.</Text>
                  <Text color="color.text.subtle">Run the Hypothesis Engine first, then load the proposal.</Text>
                </Box>
              )}
            </Stack>
          </TabPanel>

          {/* Audit Tab */}
          <TabPanel>
            <Stack space="space.300">
              <Box>
                <Strong>Audit Log</Strong>
                <Text color="color.text.subtle">
                  Append-only record of all proposal decisions (approve/reject) with confidence,
                  evidence, and notes.
                </Text>
              </Box>
              <DynamicTable
                caption="Audit Records"
                head={AUDIT_HEAD}
                rows={auditLog.map((a) => ({
                  key: a.audit_id,
                  cells: [
                    { key: `${a.audit_id}:decision`, content: (
                      <Lozenge appearance={a.decision === 'approve' ? 'success' : 'danger'}>
                        {a.decision}
                      </Lozenge>
                    )},
                    { key: `${a.audit_id}:proposal`, content: a.proposal?.top_hypothesis?.hypothesis || 'unknown' },
                    { key: `${a.audit_id}:confidence`, content: a.proposal?.top_hypothesis?.confidence ? a.proposal.top_hypothesis.confidence.toFixed(2) : 'n/a' },
                    { key: `${a.audit_id}:corroboration`, content: String(a.proposal?.top_hypothesis?.corroboration || 0) },
                    { key: `${a.audit_id}:note`, content: a.note || '—', shouldTruncate: true },
                    { key: `${a.audit_id}:decided_by`, content: a.decided_by },
                    { key: `${a.audit_id}:decided_at`, content: a.decided_at },
                  ],
                }))}
                emptyView={
                  <>
                    <Text>No decisions recorded yet.</Text>
                    <Text color="color.text.subtle">Approve or reject a proposal to create an audit entry.</Text>
                  </>
                }
              />
            </Stack>
          </TabPanel>

          {/* Postmortem Tab */}
          <TabPanel>
            <Stack space="space.300">
              <Box>
                <Inline alignBlock="center" space="space.300">
                  <Strong>Postmortem</Strong>
                  {postmortem && postmortem.available && (
                    <Inline space="space.200">
                      <Button
                        appearance="primary"
                        onClick={() => setShowPublishModal(true)}
                        isDisabled={isPublishLoading}
                      >
                        Publish to Confluence
                      </Button>
                    </Inline>
                  )}
                </Inline>
              </Box>

              {postmortem && !postmortem.available && (
                <SectionMessage appearance="warning" title="No postmortem available">
                  <Text>{postmortem.reason || 'Run the Hypothesis Engine first.'}</Text>
                </SectionMessage>
              )}

              {/* Publish to Confluence Modal */}
              {showPublishModal && (
                <SectionMessage appearance="information" title="Publish to Confluence">
                  <Stack space="space.200">
                    <Text>Enter the Confluence space key and page title.</Text>
                    <Label labelFor="confluence-space-key">Space Key</Label>
                    <Textfield
                      id="confluence-space-key"
                      name="confluence-space-key"
                      placeholder="e.g., OPS, SRE, TEAM"
                      value={confluenceSpaceKey}
                      onChange={(e) => setConfluenceSpaceKey(e.target?.value || '')}
                      isDisabled={isPublishLoading}
                      isRequired
                    />
                    <Label labelFor="confluence-page-title">Page Title</Label>
                    <Textfield
                      id="confluence-page-title"
                      name="confluence-page-title"
                      placeholder="Postmortem: 2026-01-15"
                      value={confluencePageTitle}
                      onChange={(e) => setConfluencePageTitle(e.target?.value || '')}
                      isDisabled={isPublishLoading}
                      isRequired
                    />
                    <Inline space="space.200">
                      <Button
                        appearance="primary"
                        onClick={handlePublishToConfluence}
                        isDisabled={isPublishLoading || !confluenceSpaceKey.trim() || !confluencePageTitle.trim()}
                      >
                        {isPublishLoading ? 'Publishing…' : 'Create Page'}
                      </Button>
                      <Button
                        appearance="link"
                        onClick={handleClosePublishModal}
                        isDisabled={isPublishLoading}
                      >
                        Cancel
                      </Button>
                    </Inline>
                    {publishResult && publishResult.status === 'SUCCESS' && (
                      <Text color="color.text.success">
                        <Strong>Published successfully!</Strong> Page:{' '}
                        <Link href={publishResult.pageUrl} openNewTab>
                          {publishResult.pageTitle}
                        </Link>
                      </Text>
                    )}
                    {publishResult && publishResult.status === 'ERROR' && (
                      <Text color="color.text.danger">Error: {publishResult.message}</Text>
                    )}
                  </Stack>
                </SectionMessage>
              )}

              {postmortem && postmortem.available && (
                <Box>
                  <Strong>Markdown Export</Strong>
                  <CodeBlock text={postmortem.markdown} language="text" />
                </Box>
              )}
            </Stack>
          </TabPanel>

          {/* Benchmark Tab */}
          <TabPanel>
            <Stack space="space.300">
              <Box>
                <Inline alignBlock="center" space="space.300">
                  <Strong>Benchmark</Strong>
                  <Text color="color.text.subtle">Label: {BENCHMARK_LABEL}.</Text>
                </Inline>
              </Box>

              {benchmarkMetrics && (
                <Box>
                  <Strong>Aggregate Metrics</Strong>
                  <Inline space="space.300">
                    <Box>
                      <Text weight="bold">Accuracy (top-1)</Text>
                      <Text>{benchmarkMetrics.top1_accuracy !== null ? (benchmarkMetrics.top1_accuracy * 100).toFixed(1) + '%' : 'n/a'}</Text>
                    </Box>
                    <Box>
                      <Text weight="bold">Accuracy (top-3)</Text>
                      <Text>{benchmarkMetrics.top3_accuracy !== null ? (benchmarkMetrics.top3_accuracy * 100).toFixed(1) + '%' : 'n/a'}</Text>
                    </Box>
                    <Box>
                      <Text weight="bold">Abstention Rate</Text>
                      <Text>{benchmarkMetrics.abstention_rate !== null ? (benchmarkMetrics.abstention_rate * 100).toFixed(1) + '%' : 'n/a'}</Text>
                    </Box>
                  </Inline>
                  <Inline space="space.300">
                    <Box>
                      <Text weight="bold">Evaluated</Text>
                      <Text>{benchmarkMetrics.evaluated_scenario_count}</Text>
                    </Box>
                    <Box>
                      <Text weight="bold">Passed</Text>
                      <Text>{benchmarkMetrics.passed_count}</Text>
                    </Box>
                    <Box>
                      <Text weight="bold">Failed</Text>
                      <Text>{benchmarkMetrics.failed_count}</Text>
                    </Box>
                    <Box>
                      <Text weight="bold">Errors</Text>
                      <Text>{benchmarkMetrics.error_count}</Text>
                    </Box>
                    <Box>
                      <Text weight="bold">Remediation Citations Blocked</Text>
                      <Text>{benchmarkMetrics.remediation_citations_blocked}</Text>
                    </Box>
                  </Inline>
                  {benchmarkMetrics.not_evaluated_count > 0 && (
                    <Text color="color.text.subtle">
                       Not evaluated (mock fallback): {benchmarkMetrics.not_evaluated_count}
                    </Text>
                  )}
                </Box>
              )}

              <Inline space="space.200">
                <Button
                  appearance="primary"
                  onClick={handleRunBenchmark}
                  isDisabled={isBenchmarkLoading}
                >
                  {isBenchmarkLoading ? 'Running…' : 'Run Benchmark'}
                </Button>
                <Button
                  appearance="link"
                  onClick={handleResetBenchmark}
                  isDisabled={isBenchmarkLoading}
                >
                  Reset
                </Button>
              </Inline>

              <DynamicTable
                caption="Scenario Results"
                head={{
                  cells: [
                    { key: 'scenario', content: 'Scenario', isSortable: true },
                    { key: 'source', content: 'Source', isSortable: true },
                    { key: 'expected', content: 'Expected', isSortable: true },
                    { key: 'predicted', content: 'Predicted', isSortable: true },
                    { key: 'confidence', content: 'Confidence', isSortable: true },
                    { key: 'result', content: 'Result', isSortable: true },
                    { key: 'tally', content: 'Tally', isSortable: true },
                  ],
                }}
                rows={benchmarkResults.map((r, i) => {
                  const sourceLabel = r.source === 'llm' ? 'LLM' : 'Mock (fallback)';
                  const evaluated = r.predicted_label !== 'not_evaluated' && !r.error;
                  const passed = evaluated ? r.predicted_label === r.expected_label : false;
                  return {
                    key: `benchmark:${r.scenario_id ?? i}`,
                    cells: [
                      { key: `benchmark:${i}:scenario`, content: r.scenario_id },
                      { key: `benchmark:${i}:source`, content: sourceLabel },
                      { key: `benchmark:${i}:expected`, content: r.expected_label },
                      {
                        key: `benchmark:${i}:predicted`,
                        content: r.error
                          ? `${r.predicted_label} (${r.error})`
                          : r.predicted_label,
                      },
                      {
                        key: `benchmark:${i}:confidence`,
                        content:
                          typeof r.confidence === 'number'
                            ? r.confidence.toFixed(2)
                            : 'n/a',
                      },
                      {
                        key: `benchmark:${i}:result`,
                        content: evaluated ? (
                          <Lozenge appearance={passed ? 'success' : 'removed'}>
                            {passed ? 'Pass' : 'Fail'}
                          </Lozenge>
                        ) : (
                          <Lozenge appearance="default">Not evaluated</Lozenge>
                        ),
                      },
                      {
                        key: `benchmark:${i}:tally`,
                        content: benchmarkTallyLabel(benchmarkState.tallies, r.scenario_id),
                      },
                    ],
                  };
                })}
                emptyView={
                  <>
                    <Text>No benchmark results yet.</Text>
                    <Text color="color.text.subtle">Click "Run Benchmark" above.</Text>
                  </>
                }
              />
            </Stack>
          </TabPanel>
        </Tabs>
      </Stack>
    </>
  );


  // Handlers
  async function handleLoad() {
    setIsBusy(true);
    setMessage(null);
    try {
      const result = await invoke('loadDemoScenario');
      if (result.status === 'SUCCESS') {
        const nextFacts = Array.isArray(result.facts) ? result.facts : [];
        setFacts(nextFacts);
        setMessage(
          nextFacts.length > 0
            ? {
                appearance: 'information',
                title: 'Ledger loaded',
                text: `${nextFacts.length} fact${
                  nextFacts.length === 1 ? '' : 's'
                } loaded from storage.`,
              }
            : {
                appearance: 'information',
                title: 'Ledger is empty',
                text: 'Click "Load demo scenario" to write the demo facts.',
              },
        );
      } else {
        throw new Error(result.message || 'loadDemoScenario failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setMessage({
        appearance: 'error',
        title: 'Could not load the ledger',
        text: messageFor(error),
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function handleReset() {
    setIsBusy(true);
    setMessage(null);
    try {
      const result = await invoke('resetDemoData');
      if (result.status === 'SUCCESS') {
        setFacts([]);
        setHypotheses([]);
        setEngineRun(null);
        setProposalRun(null);
        setAuditLog([]);
        setPostmortem(null);
        setMessage({
          appearance: 'success',
          title: 'Demo data reset',
          text: 'All facts and runs cleared. Click "Load demo scenario" to start fresh.',
        });
      } else {
        throw new Error(result.message || 'resetDemoData failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setMessage({
        appearance: 'error',
        title: 'Could not reset demo data',
        text: messageFor(error),
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRunEngine() {
    setIsEngineLoading(true);
    setMessage(null);
    try {
      const result = await invoke('generateHypotheses');
      if (result.status === 'SUCCESS') {
        const nextHypotheses = Array.isArray(result.hypotheses) ? result.hypotheses : [];
        setHypotheses(nextHypotheses);
        setEngineRun(result.run);
        setMessage(
          nextHypotheses.length > 0
            ? {
                appearance: result.run.fallback_used ? 'warning' : 'success',
                title: 'Hypotheses generated',
                text: `${nextHypotheses.length} hypotheses scored (${result.run.source}${result.run.fallback_used ? ' (fallback)' : ''}).`,
              }
            : {
                appearance: 'warning',
                title: 'No hypotheses generated',
                text: 'The ledger may be empty. Load the demo scenario first.',
              },
        );
      } else {
        throw new Error(result.message || 'generateHypotheses failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setMessage({
        appearance: 'error',
        title: 'Could not generate hypotheses',
        text: messageFor(error),
      });
    } finally {
      setIsEngineLoading(false);
    }
  }

  async function handleLoadProposal() {
    setIsProposalLoading(true);
    setMessage(null);
    try {
      const result = await invoke('getProposal');
      if (result.status === 'SUCCESS') {
        if (result.proposal) {
          setProposalRun(result);
          setMessage({
            appearance: 'success',
            title: 'Proposal loaded',
            text: 'Top hypothesis selected. Review the remediation proposal below.',
          });
        } else if (result.needs_run) {
          setMessage({
            appearance: 'warning',
            title: 'No stored run',
            text: 'Run the Hypothesis Engine first to generate a proposal.',
          });
        } else {
          setMessage({
            appearance: 'warning',
            title: 'No qualifying hypothesis',
            text: 'The stored run has no hypothesis with sufficient evidence for a proposal.',
          });
        }
      } else {
        throw new Error(result.message || 'getProposal failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setMessage({
        appearance: 'error',
        title: 'Could not load proposal',
        text: messageFor(error),
      });
    } finally {
      setIsProposalLoading(false);
    }
  }

  async function handleDecision(decisionValue) {
    setIsDecisionLoading(true);
    setMessage(null);
    try {
      const result = await invoke('createAuditRecord', {
        decision: decisionValue,
        note: decisionNote || null,
      });
      if (result.status === 'SUCCESS') {
        setDecision(decisionValue);
        setAuditLog((prev) => [result.audit, ...prev]);
        setMessage({
          appearance: 'success',
          title: `Proposal ${decisionValue}d`,
          text: `Audit entry created (${result.audit.audit_id}).`,
        });
      } else {
        throw new Error(result.message || 'createAuditRecord failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setMessage({
        appearance: 'error',
        title: `Could not ${decisionValue} proposal`,
        text: messageFor(error),
      });
    } finally {
      setIsDecisionLoading(false);
    }
  }

  async function handleLoadPostmortem() {
    setIsPostmortemLoading(true);
    setMessage(null);
    try {
      const result = await invoke('getPostmortem');
      if (result.status === 'SUCCESS') {
        setPostmortem(result);
        if (!result.available) {
          setMessage({
            appearance: 'warning',
            title: 'No postmortem available',
            text: result.reason || 'Run the Hypothesis Engine first to generate a postmortem.',
          });
        } else {
          setMessage({
            appearance: 'success',
            title: 'Postmortem loaded',
            text: 'Markdown generated. Use "Publish to Confluence" to create a page.',
          });
        }
      } else {
        throw new Error(result.message || 'getPostmortem failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setMessage({
        appearance: 'error',
        title: 'Could not load postmortem',
        text: messageFor(error),
      });
    } finally {
      setIsPostmortemLoading(false);
    }
  }

  async function handleRunBenchmark() {
    setIsBenchmarkLoading(true);
    setMessage(null);
    try {
      const result = await invoke('runBenchmark');
      if (result.status === 'SUCCESS') {
        const merged = mergeBenchmarkResults(benchmarkResults, result.results || []);
        const updatedTallies = updateBenchmarkTallies(benchmarkState.tallies, result.results || []);
        setBenchmarkResults(merged);
        setBenchmarkState({
          pending: result.remaining_scenario_ids || [],
          completed: merged.filter((r) => r.predicted_label !== 'not_evaluated' && !r.error).map((r) => r.scenario_id),
          tallies: updatedTallies,
        });
        setBenchmarkMetrics(summarizeBenchmarkResults(merged, updatedTallies));
        if (result.done) {
          setMessage({
            appearance: 'success',
            title: 'Benchmark complete',
            text: `All scenarios evaluated. ${merged.length} results stored.`,
          });
        } else {
          setMessage({
            appearance: 'information',
            title: 'Benchmark progress',
            text: `${result.remaining_scenario_ids?.length ?? 0} scenario(s) remaining. Click "Run Benchmark" to continue.`,
          });
        }
      } else {
        throw new Error(result.message || 'runBenchmark failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setMessage({
        appearance: 'error',
        title: 'Could not run benchmark',
        text: messageFor(error),
      });
    } finally {
      setIsBenchmarkLoading(false);
    }
  }

  function mergeBenchmarkResults(existing, incoming) {
    const byScenario = new Map();
    for (const result of Array.isArray(existing) ? existing : []) {
      if (result && typeof result.scenario_id === 'string') {
        byScenario.set(result.scenario_id, result);
      }
    }
    for (const result of Array.isArray(incoming) ? incoming : []) {
      if (result && typeof result.scenario_id === 'string') {
        byScenario.set(result.scenario_id, result);
      }
    }
    return Array.from(byScenario.values());
  }

  async function handleResetBenchmark() {
    setIsBenchmarkLoading(true);
    setMessage(null);
    try {
      setBenchmarkResults([]);
      setBenchmarkState({ pending: [], completed: [], tallies: {} });
      setBenchmarkMetrics(null);
      setMessage({
        appearance: 'success',
        title: 'Benchmark reset',
        text: 'All results cleared. Click "Run Benchmark" to start fresh.',
      });
    } finally {
      setIsBenchmarkLoading(false);
    }
  }

  async function handleImportJira() {
    setIsImportLoading(true);
    setImportResult(null);
    setMessage(null);
    try {
      const result = await invoke('importJiraIssues', {
        projectKey: jiraProjectKey,
        jql: jiraJql || undefined,
        maxResults: parseInt(jiraMaxResults, 10) || 50,
      });
      setImportResult(result);
      if (result.status === 'SUCCESS') {
        const updated = Array.isArray(result.facts) ? [...facts, ...result.facts] : facts;
        setFacts(updated);
        setMessage({
          appearance: 'success',
          title: `Imported ${result.imported} fact(s) from Jira`,
          text: result.message || '',
        });
      } else {
        throw new Error(result.message || 'importJiraIssues failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setImportResult({ status: 'ERROR', message: messageFor(error), imported: 0, type: 'jira' });
      setMessage({
        appearance: 'error',
        title: 'Jira import failed',
        text: messageFor(error),
      });
    } finally {
      setIsImportLoading(false);
    }
  }

  async function handleImportConfluence() {
    setIsImportLoading(true);
    setImportResult(null);
    setMessage(null);
    try {
      const result = await invoke('importConfluenceRunbook', {
        pageId: confluencePageId,
      });
      setImportResult(result);
      if (result.status === 'SUCCESS') {
        const updated = Array.isArray(result.facts) ? [...facts, ...result.facts] : facts;
        setFacts(updated);
        setMessage({
          appearance: 'success',
          title: `Imported ${result.imported} fact(s) from Confluence`,
          text: result.message || '',
        });
      } else {
        throw new Error(result.message || 'importConfluenceRunbook failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setImportResult({ status: 'ERROR', message: messageFor(error), imported: 0, type: 'confluence' });
      setMessage({
        appearance: 'error',
        title: 'Confluence import failed',
        text: messageFor(error),
      });
    } finally {
      setIsImportLoading(false);
    }
  }

  async function handlePublishToConfluence() {
    setIsPublishLoading(true);
    setPublishResult(null);
    try {
      const result = await invoke('publishPostmortemToConfluence', {
        spaceKey: confluenceSpaceKey,
        pageTitle: confluencePageTitle,
      });
      setPublishResult(result);
      if (result.status === 'SUCCESS') {
        setMessage({
          appearance: 'success',
          title: 'Published to Confluence',
          text: `Page created: ${result.pageTitle}`,
        });
      } else {
        throw new Error(result.message || 'publishPostmortemToConfluence failed');
      }
    } catch (error) {
      if (!active) {
        return;
      }
      setPublishResult({ status: 'ERROR', message: messageFor(error) });
    } finally {
      setIsPublishLoading(false);
    }
  }

  function handleClosePublishModal() {
    setShowPublishModal(false);
    setPublishResult(null);
  }

  function handleLoadAuditLog() {
    // Triggered by tab selection via effect
  }
  };

ForgeReconciler.render(<App />);
