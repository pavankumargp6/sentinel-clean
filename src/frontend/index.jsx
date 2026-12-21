import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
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
import { invoke } from '@forge/bridge';

import {
  BENCHMARK_LABEL,
  summarizeBenchmarkResults,
  updateBenchmarkTallies,
} from '../benchmark.js';

const TABLE_HEAD = {
  cells: [
    { key: 'type', content: 'Type', isSortable: true },
    { key: 'source', content: 'Provenance' },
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
    {
      key: 'decided_at',
      content: 'Decided At',
      isSortable: true,
      shouldTruncate: true,
    },
    {
      key: 'decided_by',
      content: 'Decided By',
      isSortable: true,
      shouldTruncate: true,
    },
    {
      key: 'proposal_id',
      content: 'Proposal',
      isSortable: true,
      shouldTruncate: true,
    },
    {
      key: 'hypothesis_id',
      content: 'Hypothesis',
      isSortable: true,
      shouldTruncate: true,
    },
    { key: 'confidence', content: 'Confidence', isSortable: true },
    {
      key: 'evidence',
      content: 'Evidence',
      isSortable: true,
      shouldTruncate: true,
    },
    {
      key: 'note',
      content: 'Note',
      isSortable: true,
      shouldTruncate: true,
    },
  ],
};

const BENCHMARK_HEAD = {
  cells: [
    {
      key: 'scenario',
      content: 'Scenario',
      isSortable: true,
      shouldTruncate: true,
    },
    {
      key: 'source',
      content: 'Source',
      isSortable: true,
      shouldTruncate: true,
    },
    {
      key: 'expected',
      content: 'Expected',
      isSortable: true,
      shouldTruncate: true,
    },
    {
      key: 'predicted',
      content: 'Predicted',
      isSortable: true,
      shouldTruncate: true,
    },
    { key: 'confidence', content: 'Confidence', isSortable: true },
    { key: 'result', content: 'Result', isSortable: true },
    { key: 'tally', content: 'Tally', isSortable: true },
  ],
};

function toRows(facts) {
  return facts.map((fact) => ({
    key: fact.fact_id,
    cells: [
      { key: `${fact.fact_id}:type`, content: fact.fact_type },
      { key: `${fact.fact_id}:source`, content: <FactSourceBadge sourceSystem={fact.source_system} synthetic={fact.synthetic} /> },
      { key: `${fact.fact_id}:summary`, content: fact.summary },
      { key: `${fact.fact_id}:weight`, content: Number(fact.weight).toFixed(2) },
      { key: `${fact.fact_id}:cluster`, content: fact.cluster },
      { key: `${fact.fact_id}:environment`, content: fact.environment },
    ],
  }));
}

function formatConfidence(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

function citationLabel(citation) {
  if (!citation || typeof citation.fact_id !== 'string') {
    return null;
  }
  if (citation.role === 'context') {
    return `${citation.fact_id} (context)`;
  }
  if (citation.stance === 'supports' || citation.stance === 'contradicts') {
    return `${citation.fact_id} (${citation.stance})`;
  }
  return citation.fact_id;
}

function evidenceFor(hypothesis) {
  const citations = Array.isArray(hypothesis.citations)
    ? hypothesis.citations
        .map((citation) => citationLabel(citation))
        .filter((label) => label !== null)
    : [];
  const validIds = Array.isArray(hypothesis.valid_citation_ids)
    ? hypothesis.valid_citation_ids
    : [];
  const rejectedIds = Array.isArray(hypothesis.rejected_citation_ids)
    ? hypothesis.rejected_citation_ids
    : [];
  const blockedIds = Array.isArray(hypothesis.blocked_citation_ids)
    ? hypothesis.blocked_citation_ids
    : [];

  const cited =
    citations.length > 0
      ? citations.join(', ')
      : validIds.length > 0
      ? validIds.join(', ')
      : 'None';
  const hallucinationNote =
    rejectedIds.length > 0
      ? ` (Blocked: ${rejectedIds.length} hallucinated facts)`
      : '';
  const guardNote =
    blockedIds.length > 0
      ? ` (Causal guard: ${blockedIds.length} remediation citations blocked)`
      : '';

  return `${cited}${hallucinationNote}${guardNote}`;
}

function toHypothesisRows(hypotheses) {
  return hypotheses.map((hypothesis, index) => {
    const corroboration = Number.isFinite(hypothesis.corroboration)
      ? hypothesis.corroboration
      : 0;
    const rank = Number.isFinite(hypothesis.rank) ? hypothesis.rank : index + 1;

    return {
      key: `hypothesis:${index}`,
      cells: [
        {
          key: `hypothesis:${index}:rank`,
          content: String(rank),
        },
        {
          key: `hypothesis:${index}:summary`,
          content: hypothesis.summary,
        },
        {
          key: `hypothesis:${index}:confidence`,
          content: formatConfidence(hypothesis.confidence),
        },
        {
          key: `hypothesis:${index}:corroboration`,
          content: (
            <Lozenge appearance={corroboration > 0 ? 'information' : 'default'}>
              {String(corroboration)}
            </Lozenge>
          ),
        },
        {
          key: `hypothesis:${index}:status`,
          content: hypothesis.insufficient_evidence
            ? 'Insufficient Evidence'
            : 'Ranked',
        },
        {
          key: `hypothesis:${index}:evidence`,
          content: evidenceFor(hypothesis),
        },
      ],
    };
  });
}

function evidenceRows(citations) {
  if (!Array.isArray(citations) || citations.length === 0) {
    return [];
  }

  return citations.map((citation, index) => ({
    key: `evidence:${citation.fact_id ?? index}`,
    cells: [
      { key: `evidence:${index}:fact`, content: citation.fact_id },
      { key: `evidence:${index}:stance`, content: citation.stance },
      { key: `evidence:${index}:role`, content: citation.role },
    ],
  }));
}

function blastRadiusRows(blastRadius) {
  if (!Array.isArray(blastRadius) || blastRadius.length === 0) {
    return [];
  }

  return blastRadius.map((entry, index) => ({
    key: `blast:${entry.service ?? index}`,
    cells: [
      { key: `blast:${index}:service`, content: entry.service },
      { key: `blast:${index}:owner`, content: entry.owner },
      {
        key: `blast:${index}:dependents`,
        content: Array.isArray(entry.dependents)
          ? entry.dependents.join(', ')
          : '',
      },
    ],
  }));
}

function auditRows(audits) {
  if (!Array.isArray(audits) || audits.length === 0) {
    return [];
  }

  return audits.map((audit, index) => ({
    key: `audit:${audit.audit_id ?? index}`,
    cells: [
      { key: `audit:${index}:decision`, content: audit.decision },
      { key: `audit:${index}:decided_at`, content: audit.decided_at },
      { key: `audit:${index}:decided_by`, content: audit.decided_by },
      { key: `audit:${index}:proposal_id`, content: audit.proposal_id },
      { key: `audit:${index}:hypothesis_id`, content: audit.hypothesis_id },
      {
        key: `audit:${index}:confidence`,
        content: Number.isFinite(audit.confidence_at_decision)
          ? audit.confidence_at_decision.toFixed(2)
          : '0.00',
      },
      {
        key: `audit:${index}:evidence`,
        content: Array.isArray(audit.evidence_fact_ids)
          ? audit.evidence_fact_ids.join(', ')
          : '',
      },
      { key: `audit:${index}:note`, content: audit.note ?? '' },
    ],
  }));
}

function messageFor(error) {
  return error && error.message ? error.message : String(error);
}

function formatAccuracy(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${Math.round(value * 100)}%`
    : 'n/a';
}

function benchmarkTallyLabel(tallies, scenarioId) {
  const scenarioTallies =
    tallies && tallies.scenarios ? tallies.scenarios : null;
  const tally = scenarioTallies ? scenarioTallies[scenarioId] : null;
  if (!tally) {
    return '0/0';
  }

  const base = `${tally.passed}/${tally.evaluated}`;
  return tally.not_evaluated > 0
    ? `${base} (+${tally.not_evaluated} not evaluated)`
    : base;
}

function benchmarkRows(results, tallies) {
  if (!Array.isArray(results) || results.length === 0) {
    return [];
  }

  return results.map((result, index) => {
    const evaluated = result.evaluated !== false;
    const sourceLabel = benchmarkSourceLabel(result);

    return {
      key: `benchmark:${result.scenario_id ?? index}`,
      cells: [
        { key: `benchmark:${index}:scenario`, content: result.scenario_id },
        { key: `benchmark:${index}:source`, content: sourceLabel },
        { key: `benchmark:${index}:expected`, content: result.expected_label },
        {
          key: `benchmark:${index}:predicted`,
          content: result.error
            ? `${result.predicted_label} (${result.error})`
            : result.predicted_label,
        },
        {
          key: `benchmark:${index}:confidence`,
          content:
            typeof result.confidence === 'number'
              ? result.confidence.toFixed(2)
              : 'n/a',
        },
        {
          key: `benchmark:${index}:result`,
          content: evaluated ? (
            <Lozenge appearance={result.passed ? 'success' : 'danger'}>
              {result.passed ? 'Pass' : 'Fail'}
            </Lozenge>
          ) : (
            <Lozenge appearance="default">Not evaluated</Lozenge>
          ),
        },
        {
          key: `benchmark:${index}:tally`,
          content: benchmarkTallyLabel(tallies, result.scenario_id),
        },
      ],
    };
  });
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

function benchmarkSourceLabel(result) {
  if (result && typeof result.source_label === 'string' && result.source_label) {
    return result.source_label;
  }
  if (result && result.source === 'error') {
    return 'Error';
  }
  return 'Deterministic';
}

function sourceLabel(run) {
  if (!run) {
    return null;
  }
  if (run.source === 'deterministic') {
    return 'deterministic rules';
  }
  return 'the stored legacy run';
}

function SourceBadge({ source }) {
  if (source === 'deterministic') {
    return <Lozenge appearance="success">Deterministic</Lozenge>;
  }
  return <Lozenge appearance="default">Legacy run</Lozenge>;
}

function FactSourceBadge({ sourceSystem, synthetic }) {
  if (synthetic) return <Lozenge appearance="warning">Synthetic demo</Lozenge>;
  if (sourceSystem === 'jira') {
    return <Lozenge appearance="default">Jira</Lozenge>;
  }
  if (sourceSystem === 'confluence') {
    return <Lozenge appearance="default">Confluence</Lozenge>;
  }
  return <Lozenge appearance="default">{sourceSystem || 'Unknown'}</Lozenge>;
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

const App = () => {
  const [facts, setFacts] = useState([]);
  const [hypotheses, setHypotheses] = useState([]);
  const [engineRun, setEngineRun] = useState(null);
  const [proposalRun, setProposalRun] = useState(null);
  const [auditLog, setAuditLog] = useState([]);
  const [decision, setDecision] = useState(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [message, setMessage] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isEngineLoading, setIsEngineLoading] = useState(false);
  const [isProposalLoading, setIsProposalLoading] = useState(false);
  const [isDecisionLoading, setIsDecisionLoading] = useState(false);
  const [postmortem, setPostmortem] = useState(null);
  const [isPostmortemLoading, setIsPostmortemLoading] = useState(false);
  const [benchmarkResults, setBenchmarkResults] = useState([]);
  const [benchmarkMetrics, setBenchmarkMetrics] = useState(null);
  const [benchmarkTallies, setBenchmarkTallies] = useState(() => ({
    runs: 0,
    scenarios: {},
  }));
  const [isBenchmarkLoading, setIsBenchmarkLoading] = useState(false);

  // Import from Jira/Confluence
  const [jiraProjectKey, setJiraProjectKey] = useState('');
  const [jiraJql, setJiraJql] = useState('');
  const [jiraMaxResults, setJiraMaxResults] = useState('50');
  const [confluencePageId, setConfluencePageId] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [isImportLoading, setIsImportLoading] = useState(false);
  const [sourceCounts, setSourceCounts] = useState({ seeded: 0, imported: 0, total: 0 });
  const [graphIssueKey, setGraphIssueKey] = useState('');
  const [graphResult, setGraphResult] = useState(null);
  const [isGraphLoading, setIsGraphLoading] = useState(false);

  // Publish to Confluence
  const [confluenceSpaceKey, setConfluenceSpaceKey] = useState('');
  const [confluencePageTitle, setConfluencePageTitle] = useState('');
  const [publishResult, setPublishResult] = useState(null);
  const [isPublishLoading, setIsPublishLoading] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);

  // First run onboarding
  const [showOnboarding, setShowOnboarding] = useState(false);

  const readLedger = async () => {
    const result = await invoke('getLedger');
    if (!result || result.status !== 'SUCCESS') {
      throw new Error(
        (result && result.message) || 'getLedger did not return a ledger.',
      );
    }
    return Array.isArray(result.facts) ? result.facts : [];
  };

  const loadAuditLog = async () => {
    try {
      const result = await invoke('getAuditLog');
      if (!result || result.status !== 'SUCCESS') {
        throw new Error(
          (result && result.message) || 'getAuditLog did not return an audit log.',
        );
      }
      setAuditLog(Array.isArray(result.audits) ? result.audits : []);
    } catch (error) {
      console.warn('getAuditLog failed:', messageFor(error));
    }
  };

  const loadSourceCounts = async () => {
    try {
      const result = await invoke('getFactSourceCounts');
      if (result && result.status === 'SUCCESS') {
        setSourceCounts({
          seeded: result.seeded || 0,
          imported: result.imported || 0,
          total: result.total || 0,
        });
      }
    } catch (error) {
      console.warn('getFactSourceCounts failed:', messageFor(error));
    }
  };

  // Load once on mount so a page refresh shows whatever is already in storage.
  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const result = await invoke('getLedger');
        if (!active) {
          return;
        }
        if (!result || result.status !== 'SUCCESS') {
          throw new Error(
            (result && result.message) || 'getLedger did not return a ledger.',
          );
        }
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
      } catch (error) {
        if (!active) {
          return;
        }
        setMessage({
          appearance: 'error',
          title: 'Could not load the ledger',
          text: messageFor(error),
        });
      }
    })();

    loadAuditLog();
    loadSourceCounts();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (facts.length === 0 && !showOnboarding) {
      setShowOnboarding(true);
    }
  }, [facts]);

  const handleLoad = async () => {
    setIsLoading(true);
    setMessage(null);
    setShowOnboarding(false);
    try {
      const loadResult = await invoke('loadDemoScenario');
      if (!loadResult || loadResult.status !== 'SUCCESS') {
        throw new Error(
          (loadResult && loadResult.message) || 'loadDemoScenario did not complete.',
        );
      }
      const nextFacts = await readLedger();
      await loadSourceCounts();
      setFacts(nextFacts);
      setHypotheses([]);
      setEngineRun(null);
      setProposalRun(null);
      setPostmortem(null);
      setDecision(null);
      setDecisionNote('');
      setMessage({
        appearance: 'success',
        title: 'Demo scenario loaded',
        text: `Wrote ${loadResult.count} facts. The ledger now contains ${nextFacts.length}.`,
      });
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Load failed',
        text: messageFor(error),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = async () => {
    setIsLoading(true);
    setMessage(null);
    try {
      const resetResult = await invoke('resetDemoData');
      if (!resetResult || resetResult.status !== 'SUCCESS') {
        throw new Error(
          (resetResult && resetResult.message) || 'resetDemoData did not complete.',
        );
      }
      const nextFacts = await readLedger();
      await loadSourceCounts();
      setFacts(nextFacts);
      setHypotheses([]);
      setEngineRun(null);
      setProposalRun(null);
      setPostmortem(null);
      setDecision(null);
      setDecisionNote('');
      setMessage({
        appearance: 'success',
        title: 'Demo data reset',
        text: `Cleared ${resetResult.cleared} demo facts; retained ${resetResult.retained} imported facts.`,
      });
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Reset failed',
        text: messageFor(error),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleGraphDependencies = async () => {
    setIsGraphLoading(true);
    setGraphResult(null);
    setMessage(null);
    try {
      const result = await invoke('getGraphDependencies', { issueKey: graphIssueKey });
      if (!result || result.status !== 'SUCCESS') {
        throw new Error(result?.message || 'Could not query Teamwork Graph.');
      }
      setGraphResult(result);
    } catch (error) {
      setMessage({ appearance: 'error', title: 'Teamwork Graph lookup failed', text: messageFor(error) });
    } finally {
      setIsGraphLoading(false);
    }
  };

  const handleImportJira = async () => {
    if (!jiraProjectKey.trim()) {
      setMessage({
        appearance: 'error',
        title: 'Project key required',
        text: 'Enter a Jira project key (e.g., OPS, PROJ).',
      });
      return;
    }
    setIsImportLoading(true);
    setMessage(null);
    setImportResult(null);
    try {
      const result = await invoke('importJiraIssues', {
        projectKey: jiraProjectKey.trim().toUpperCase(),
        jql: jiraJql.trim() || undefined,
        maxResults: Number(jiraMaxResults) || 50,
      });
      if (!result || result.status !== 'SUCCESS') {
        throw new Error((result && result.message) || 'importJiraIssues did not complete.');
      }
      setImportResult({ type: 'jira', ...result });
      if (result.imported > 0) { setHypotheses([]); setEngineRun(null); setProposalRun(null); setPostmortem(null); setDecision(null); }
      await loadSourceCounts();
      const nextFacts = await readLedger();
      setFacts(nextFacts);
      setMessage({
        appearance: result.errors ? 'warning' : 'success',
        title: 'Jira import complete',
        text: `Imported ${result.imported} issue${result.imported === 1 ? '' : 's'} as facts.${result.errors ? ` ${result.errors.length} skipped.` : ''}`,
      });
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Jira import failed',
        text: messageFor(error),
      });
    } finally {
      setIsImportLoading(false);
    }
  };

  const handleImportConfluence = async () => {
    if (!confluencePageId.trim()) {
      setMessage({
        appearance: 'error',
        title: 'Page ID required',
        text: 'Enter a Confluence page ID (numeric, e.g., 123456).',
      });
      return;
    }
    setIsImportLoading(true);
    setMessage(null);
    setImportResult(null);
    try {
      const result = await invoke('importConfluenceRunbook', {
        pageId: confluencePageId.trim(),
      });
      if (!result || result.status !== 'SUCCESS') {
        throw new Error((result && result.message) || 'importConfluenceRunbook did not complete.');
      }
      setImportResult({ type: 'confluence', ...result });
      if (result.imported > 0) { setHypotheses([]); setEngineRun(null); setProposalRun(null); setPostmortem(null); setDecision(null); }
      await loadSourceCounts();
      const nextFacts = await readLedger();
      setFacts(nextFacts);
      setMessage({
        appearance: result.errors ? 'warning' : 'success',
        title: 'Confluence import complete',
        text: `Imported ${result.imported} runbook step${result.imported === 1 ? '' : 's'} as facts.${result.errors ? ` ${result.errors.length} skipped.` : ''}`,
      });
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Confluence import failed',
        text: messageFor(error),
      });
    } finally {
      setIsImportLoading(false);
    }
  };

  const handleRunHypotheses = async () => {
    setIsEngineLoading(true);
    setMessage(null);
    setEngineRun(null);
    setProposalRun(null);
    setPostmortem(null);
    setDecision(null);
    setDecisionNote('');
    try {
      const result = await invoke('generateHypotheses');
      if (
        !result ||
        result.status !== 'SUCCESS' ||
        !Array.isArray(result.hypotheses)
      ) {
        throw new Error(
          (result && result.message) ||
            'generateHypotheses did not return scored hypotheses.',
        );
      }

      const run = {
        source:
          result.source === 'deterministic' ? 'deterministic' : 'legacy',
        model: typeof result.model === 'string' ? result.model : null,
      };

      setHypotheses(result.hypotheses);
      setEngineRun(run);
      setMessage({
        appearance: 'success',
        title: 'Hypotheses scored',
        text: `Scored ${result.hypotheses.length} hypotheses with ${sourceLabel(
          run,
        )}.`,
      });
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Hypothesis engine failed',
        text: messageFor(error),
      });
    } finally {
      setIsEngineLoading(false);
    }
  };

  const handleGetProposal = async () => {
    setIsProposalLoading(true);
    setMessage(null);
    setProposalRun(null);
    setPostmortem(null);
    setDecision(null);
    setDecisionNote('');
    try {
      const result = await invoke('getProposal');
      if (!result || result.status !== 'SUCCESS') {
        throw new Error(
          (result && result.message) || 'getProposal did not complete.',
        );
      }

      setProposalRun(result);
      setMessage({
        appearance: result.proposal ? 'success' : 'warning',
        title: result.proposal
          ? 'Remediation proposal ready'
          : result.needs_run
          ? 'Run the Hypothesis Engine first'
          : 'No proposal',
        text: result.proposal
          ? `Proposed ${result.proposal.action} for ${result.proposal.target}.`
          : result.reason || 'No qualifying hypothesis.',
      });
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Proposal failed',
        text: messageFor(error),
      });
    } finally {
      setIsProposalLoading(false);
    }
  };

  const handleDecision = async (value) => {
    if (!proposalRun || !proposalRun.proposal) {
      return;
    }

    setIsDecisionLoading(true);
    setMessage(null);
    try {
      const result = await invoke('recordDecision', {
        proposal_id: proposalRun.proposal.proposal_id,
        decision: value,
        note: decisionNote,
      });
      if (!result || result.status !== 'SUCCESS') {
        throw new Error(
          (result && result.message) || 'recordDecision did not complete.',
        );
      }

      setDecision(value);
      setPostmortem(null);
      setMessage({
        appearance: 'success',
        title: `Proposal ${value === 'approve' ? 'approved' : 'rejected'}`,
        text: `Audit record ${result.audit.audit_id} written.`,
      });
      await loadAuditLog();
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Decision failed',
        text: messageFor(error),
      });
    } finally {
      setIsDecisionLoading(false);
    }
  };

  const handleGeneratePostmortem = async () => {
    setIsPostmortemLoading(true);
    setMessage(null);
    setPostmortem(null);
    try {
      const result = await invoke('getPostmortem');
      if (!result || result.status !== 'SUCCESS') {
        throw new Error(
          (result && result.message) || 'getPostmortem did not complete.',
        );
      }

      setPostmortem(result);
      if (result.available) {
        setMessage({
          appearance: 'success',
          title: 'Postmortem generated',
          text: 'Generated from stored data only. No model call was made.',
        });
      }
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Postmortem failed',
        text: messageFor(error),
      });
    } finally {
      setIsPostmortemLoading(false);
    }
  };

  const handleOpenPublishModal = () => {
    if (postmortem && postmortem.available && postmortem.markdown) {
      setConfluencePageTitle(`Postmortem: ${new Date().toISOString().split('T')[0]}`);
      setConfluenceSpaceKey('');
      setPublishResult(null);
      setShowPublishModal(true);
    }
  };

  const handleClosePublishModal = () => {
    setShowPublishModal(false);
    setPublishResult(null);
  };

  const handlePublishToConfluence = async () => {
    if (!confluenceSpaceKey.trim() || !confluencePageTitle.trim()) {
      setMessage({
        appearance: 'error',
        title: 'Missing fields',
        text: 'Both space key and page title are required.',
      });
      return;
    }
    if (!postmortem || !postmortem.available || !postmortem.markdown) {
      setMessage({
        appearance: 'error',
        title: 'No postmortem',
        text: 'Generate a postmortem first.',
      });
      return;
    }
    setIsPublishLoading(true);
    setMessage(null);
    setPublishResult(null);
    try {
      const result = await invoke('publishPostmortemToConfluence', {
        spaceKey: confluenceSpaceKey.trim().toUpperCase(),
        title: confluencePageTitle.trim(),
        postmortemMarkdown: postmortem.markdown,
      });
      if (!result || result.status !== 'SUCCESS') {
        throw new Error((result && result.message) || 'publishPostmortemToConfluence did not complete.');
      }
      setPublishResult(result);
      setMessage({
        appearance: 'success',
        title: 'Published to Confluence',
        text: `Page created: ${result.pageTitle}`,
      });
    } catch (error) {
      setPublishResult({ status: 'ERROR', message: messageFor(error) });
      setMessage({
        appearance: 'error',
        title: 'Publish failed',
        text: messageFor(error),
      });
    } finally {
      setIsPublishLoading(false);
    }
  };

  const handleRunBenchmark = async () => {
    setIsBenchmarkLoading(true);
    setBenchmarkResults([]);
    setBenchmarkMetrics(null);
    setMessage(null);

    try {
      let completed = [];
      let merged = [];
      let remaining = [];
      let lastCount = -1;
      let finished = false;

      for (let attempt = 0; attempt < 6; attempt += 1) {
        const result = await invoke('runBenchmark', {
          completed_scenario_ids: completed,
        });
        if (!result || result.status !== 'SUCCESS') {
          throw new Error(
            (result && result.message) || 'runBenchmark did not complete.',
          );
        }

        merged = mergeBenchmarkResults(merged, result.results);
        completed = Array.isArray(result.completed_scenario_ids)
          ? result.completed_scenario_ids
          : completed;
        remaining = Array.isArray(result.remaining_scenario_ids)
          ? result.remaining_scenario_ids
          : [];

        setBenchmarkResults(merged);
        setBenchmarkMetrics(summarizeBenchmarkResults(merged));

        if (result.done || remaining.length === 0) {
          finished = true;
          break;
        }
        if (merged.length <= lastCount) {
          break;
        }
        lastCount = merged.length;
      }

      const metrics = summarizeBenchmarkResults(merged);
      setBenchmarkMetrics(metrics);

      if (finished) {
        setBenchmarkTallies((previous) =>
          updateBenchmarkTallies(previous, merged),
        );
      }

      const notEvaluatedNote =
        metrics.not_evaluated_count > 0
          ? ` ${metrics.not_evaluated_count} scenario(s) were not evaluated because they came from a legacy fallback result.`
          : '';
      setMessage({
        appearance: finished
          ? metrics.error_count > 0 || metrics.not_evaluated_count > 0
            ? 'warning'
            : 'success'
          : 'warning',
        title: finished ? 'Benchmark complete' : 'Benchmark incomplete',
        text: finished
          ? `${metrics.passed_count}/${metrics.evaluated_scenario_count} evaluated scenarios passed.${notEvaluatedNote} ${BENCHMARK_LABEL}.`
          : `${remaining.length} scenario(s) still pending. Click Run Benchmark to start a fresh run. ${BENCHMARK_LABEL}.`,
      });
    } catch (error) {
      setMessage({
        appearance: 'error',
        title: 'Benchmark failed',
        text: messageFor(error),
      });
    } finally {
      setIsBenchmarkLoading(false);
    }
  };

  const isBusy =
    isLoading ||
    isEngineLoading ||
    isProposalLoading ||
    isDecisionLoading ||
    isPostmortemLoading ||
    isBenchmarkLoading ||
    isImportLoading ||
    isGraphLoading ||
    isPublishLoading;

  return (
    <>
      {/* Header with onboarding */}
      <Stack space="space.200">
        <Box>
          <Inline alignBlock="center" space="space.300">
            <Strong>Sentinel Fact Ledger</Strong>
            <Lozenge appearance="new">Codegeist 2026</Lozenge>
          </Inline>
        </Box>

        {showOnboarding && (
          <SectionMessage appearance="information" title="Welcome to Sentinel">
            <Text>
              This app demonstrates evidence-first incident analysis with a fact-ledger,
              deterministic scoring, and a deterministic hypothesis engine. No external model
              API is called. To get started, click <Strong>Load demo scenario</Strong> below.
              It will populate the ledger with deterministic facts for a checkout incident.
            </Text>
            <Text>
              After loading, use the tabs to explore: <Strong>Evidence</Strong> (facts),
              <Strong>Hypotheses</Strong> (scored causes), <Strong>Proposal</Strong> (remediation),
              <Strong>Audit</Strong> (decisions), <Strong>Postmortem</Strong> (Markdown export),
              and <Strong>Benchmark</Strong> (synthetic evaluation).
            </Text>
            <Button
              appearance="subtle"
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
                  deterministic fact IDs, so loading it again overwrites the same demo keys.
                  Imported evidence is preserved on load and reset. Use non-confidential test data only: this ledger is shared within the app installation.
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
                    isRequired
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
                    isRequired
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
                <Stack space="space.200">
                  <Inline alignBlock="center" space="space.200">
                    <Strong>Teamwork Graph — incident dependencies</Strong>
                    <Lozenge appearance="information">Live context</Lozenge>
                  </Inline>
                  <Text>Find work that may block an incident, downstream work that could be affected, and linked issues. Relationships guide investigation but do not prove root cause or change confidence scores.</Text>
                  <Label labelFor="graph-issue-key">Incident Jira issue key</Label>
                  <Textfield id="graph-issue-key" name="graph-issue-key" placeholder="e.g., OPS-42"
                    value={graphIssueKey} onChange={(e) => { setGraphIssueKey(e.target?.value || ''); setGraphResult(null); }}
                    isDisabled={isBusy} />
                  <Button appearance="primary" onClick={handleGraphDependencies} isDisabled={isBusy || !graphIssueKey.trim()}>
                    {isGraphLoading ? 'Querying Teamwork Graph…' : 'Find connected work'}
                  </Button>
                  {graphResult && (
                    <Stack space="space.200">
                      <Text><Strong>{graphResult.issue.key}</Strong> — {graphResult.issue.summary}</Text>
                      <Text>{`Returned ${graphResult.count} relationship entries across three groups, visible to your account.`}</Text>
                      {graphResult.warning && <SectionMessage appearance="warning" title="Jira relationship fallback"><Text>{graphResult.warning}</Text></SectionMessage>}
                      <Text>{graphResult.source === 'teamwork_graph' ? 'Source: Teamwork Graph traversal' : graphResult.source === 'jira_rest+teamwork_graph' ? `Sources: Jira relationships + Teamwork Graph context (${graphResult.graph_count} work items hydrated)` : 'Source: Jira REST only — no Graph context returned'}</Text>
                      {graphResult.count === 0 && <SectionMessage appearance="information" title="No visible relationships"><Text>Link work items in Jira, or wait for Graph indexing, then try again. An empty result is not proof that there are no dependencies.</Text></SectionMessage>}
                      {graphResult.groups.map((group) => (
                        <Box key={group.key}>
                          <Strong>{`${group.label} (${group.items.length})`}</Strong>
                          {group.items.length > 0 ? (
                            <DynamicTable
                              head={{ cells: [{ key: 'issue', content: 'Issue' }, { key: 'summary', content: 'Summary' }, { key: 'status', content: 'Status' }, { key: 'source', content: 'Context source' }] }}
                              rows={group.items.map((item) => ({ key: item.id, cells: [{ key: `${item.id}:key`, content: item.key }, { key: `${item.id}:summary`, content: item.summary }, { key: `${item.id}:status`, content: item.status }, { key: `${item.id}:source`, content: item.context_source === 'jira_rest' ? 'Jira REST' : 'Teamwork Graph' }] }))}
                            />
                          ) : <Text>No visible items.</Text>}
                          {group.has_more && <Text>Showing up to 25 results; more may exist.</Text>}
                        </Box>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Box>

              <Box>
                <Strong>How Sentinel Scores</Strong>
                <Text>
                  Sentinel uses deterministic, transparent rules end to end. No model is involved
                  in generating hypothesis text or scoring it. The rules:
                </Text>
                <Stack space="space.100">
                  <Text>• <Strong>Evidence clusters:</Strong> Each fact belongs to a cluster (e.g., a deploy, a Jira ticket). Multiple facts in the same cluster count once (noisy-OR).</Text>
                  <Text>• <Strong>Support:</Strong> Facts cited as <Strong>supports</Strong> add weight. Facts cited as <Strong>contradicts</Strong> subtract weight.</Text>
                  <Text>• <Strong>Context:</Strong> Alerts and neutral facts cited as <Strong>context</Strong> add no causal support.</Text>
                  <Text>• <Strong>Remediation guard:</Strong> Citations to <Strong>remediation_action</Strong> facts are always rejected as root causes.</Text>
                  <Text>• <Strong>Hallucination guard:</Strong> Citations to non-existent fact IDs are rejected (hallucinated).</Text>
                  <Text>• <Strong>Confidence:</Strong> confidence = support × (1 − contradiction) — bounded [0, 1].</Text>
                  <Text>• <Strong>Insufficient evidence:</Strong> Support &lt; 0.2 → hypothesis marked "Insufficient Evidence" (abstains).</Text>
                  <Text>• <Strong>Ranking:</Strong> Confidence ↓, then corroboration count ↓, then causal cluster count ↓.</Text>
                  <Text>• <Strong>Benchmark:</Strong> 5 synthetic scenarios with known ground truth. Every scenario is evaluated with the same deterministic generator.</Text>
                </Stack>
              </Box>
            </Stack>
          </TabPanel>

          {/* Evidence Tab - Facts table */}
          <TabPanel>
            <Stack space="space.200">
              <Box>
                <Inline alignBlock="center" space="space.300">
                  <Strong>Sentinel Facts</Strong>
                  <Text color="color.text.subtle">
                    {facts.length} fact{facts.length === 1 ? '' : 's'} in ledger
                  </Text>
                </Inline>
              </Box>
              {sourceCounts.seeded > 0 && <SectionMessage appearance="warning" title="Synthetic evidence present"><Text>Demo facts are labelled synthetic. Any result that uses these facts is a simulated incident analysis, not a verified production diagnosis.</Text></SectionMessage>}
              <DynamicTable
                caption="Sentinel facts"
                head={TABLE_HEAD}
                rows={toRows(facts)}
                isLoading={isLoading}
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
            <Stack space="space.200">
              <Box>
                <Strong>Hypothesis Engine</Strong>
                <Text>
                  Builds candidate hypotheses from ledger evidence clusters with deterministic
                  rules (no external LLM call), then scores them against the ledger. The seeded
                  demo uses three fixed fixture hypotheses, including one with a nonexistent fact
                  ID so the hallucination guard is visible. Citations to nonexistent facts or
                  remediation actions are rejected.
                </Text>
                <Inline space="space.200">
                  <Button
                    appearance="primary"
                    onClick={handleRunHypotheses}
                    isDisabled={isBusy}
                  >
                    Run Hypothesis Engine
                  </Button>
                  {isEngineLoading && <Text>Generating and scoring hypotheses…</Text>}
                </Inline>
                {engineRun && (
                  <Inline space="space.200" alignBlock="center">
                    <Text>Source:</Text>
                    <SourceBadge source={engineRun.source} />
                    {engineRun.source === 'deterministic' && engineRun.model && (
                      <Text color="color.text.subtle">({engineRun.model})</Text>
                    )}
                  </Inline>
                )}
              </Box>
              <DynamicTable
                caption="Scored hypotheses"
                head={HYPOTHESIS_TABLE_HEAD}
                rows={toHypothesisRows(hypotheses)}
                isLoading={isEngineLoading}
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
            <Stack space="space.200">
              <Box>
                <Strong>Remediation Proposal</Strong>
                <Text>
                  Builds a human-executed proposal from the top-ranked hypothesis. The app
                  does not perform rollbacks or restarts; it records the decision in an
                  audit log.
                </Text>
                <Inline space="space.200">
                  <Button
                    appearance="primary"
                    onClick={handleGetProposal}
                    isDisabled={isBusy}
                  >
                    Get Remediation Proposal
                  </Button>
                  {isProposalLoading && <Text>Building proposal…</Text>}
                </Inline>
              </Box>

              {proposalRun && !proposalRun.proposal && (
                <SectionMessage
                  appearance="warning"
                  title={
                    proposalRun.needs_run
                      ? 'Run the Hypothesis Engine first'
                      : 'No proposal'
                  }
                >
                  <Text>{proposalRun.reason || 'insufficient evidence'}</Text>
                </SectionMessage>
              )}

              {proposalRun && proposalRun.proposal && (
                <SectionMessage appearance="information" title="Remediation Proposal">
                  <Stack space="space.100">
                    <Inline space="space.300" alignBlock="center">
                      <Text>
                        Action: <Strong>{proposalRun.proposal.action || 'unknown'}</Strong>
                      </Text>
                      <Text>
                        Target: <Strong>{proposalRun.proposal.target || 'unknown'}</Strong>
                      </Text>
                      <Text>
                        Confidence:
                        <ConfidenceLozenge
                          confidence={
                            proposalRun.top_hypothesis
                              ? proposalRun.top_hypothesis.confidence
                              : 0
                          }
                        />
                      </Text>
                    </Inline>
                    <Inline space="space.300" alignBlock="center">
                      <Text>
                        Run source: <SourceBadge source={proposalRun.source} />
                        {proposalRun.source === 'deterministic' && proposalRun.model && (
                          <Text color="color.text.subtle">({proposalRun.model})</Text>
                        )}
                      </Text>
                    </Inline>
                    {proposalRun.run_created_at && (
                      <Text color="color.text.subtle">Run scored at: {proposalRun.run_created_at}</Text>
                    )}
                    <Text>
                      {proposalRun.top_hypothesis
                        ? proposalRun.top_hypothesis.summary
                        : ''}
                    </Text>
                    <Text>Evidence cited:</Text>
                    <DynamicTable
                      caption="Proposal evidence"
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
                        appearance="primary"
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
                    {decision && <Text>{`Decision recorded: ${decision}`}</Text>}
                  </Stack>
                </SectionMessage>
              )}
            </Stack>
          </TabPanel>

          {/* Audit Tab */}
          <TabPanel>
            <Stack space="space.200">
              <Box>
                <Strong>Audit Log</Strong>
                <Text color="color.text.subtle">
                  Append-only record of all proposal decisions (approve/reject) with confidence,
                  evidence, and notes.
                </Text>
              </Box>
              <DynamicTable
                caption="Audit log"
                head={AUDIT_HEAD}
                rows={auditRows(auditLog)}
                isLoading={isDecisionLoading}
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
            <Stack space="space.200">
              <Box>
                <Strong>Postmortem</Strong>
                <Text>
                  Generates a Markdown postmortem from the stored scored run, the latest
                  proposal, and the audit log. No model call is made. After generating,
                  you can publish it to a Confluence space.
                </Text>
                <Inline space="space.200">
                  <Button
                    appearance="primary"
                    onClick={handleGeneratePostmortem}
                    isDisabled={isBusy}
                  >
                    Generate Postmortem
                  </Button>
                  {isPostmortemLoading && <Text>Generating postmortem…</Text>}
                </Inline>
              </Box>

              {postmortem && postmortem.available && (
                <Stack space="space.200">
                  <CodeBlock text={postmortem.markdown} language="text" />
                  <Inline space="space.200">
                    <Button
                      appearance="default"
                      onClick={handleOpenPublishModal}
                      isDisabled={isBusy}
                    >
                      Publish to Confluence
                    </Button>
                  </Inline>
                </Stack>
              )}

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
                        appearance="subtle"
                        onClick={handleClosePublishModal}
                        isDisabled={isPublishLoading}
                      >
                        Cancel
                      </Button>
                    </Inline>
                    {publishResult && publishResult.status === 'SUCCESS' && (
                      <Text color="color.text.success">
                        <Strong>Published successfully!</Strong> Page:{' '}
                        {publishResult.pageUrl ? (
                          <Link href={publishResult.pageUrl} openNewTab>
                            {publishResult.pageTitle}
                          </Link>
                        ) : (
                          publishResult.pageTitle
                        )}
                      </Text>
                    )}
                    {publishResult && publishResult.status === 'ERROR' && (
                      <Text color="color.text.danger">Error: {publishResult.message}</Text>
                    )}
                  </Stack>
                </SectionMessage>
              )}
            </Stack>
          </TabPanel>

          {/* Benchmark Tab */}
          <TabPanel>
            <Stack space="space.200">
              <Box>
                <Strong>Benchmark</Strong>
                <Text>
                  Runs five synthetic scenarios authored by the developer and compares
                  the predicted cause with the known ground truth. These are evaluation
                  scenarios, not production incidents, and benchmark runs never write to
                  the ledger, proposal store, or audit log. The same deterministic
                  generator used in production evaluates each scenario with no external
                  model call.
                </Text>
                <Inline space="space.200">
                  <Button
                    appearance="primary"
                    onClick={handleRunBenchmark}
                    isDisabled={isBusy}
                  >
                    Run Benchmark
                  </Button>
                  {isBenchmarkLoading && <Text>Running synthetic scenarios…</Text>}
                </Inline>
              </Box>

              {benchmarkMetrics && (
                <Stack space="space.100">
                  <Box>
                    <Strong>Summary Metrics</Strong>
                    <Inline space="space.400" shouldWrap>
                      <Box>
                        <Text weight="bold">Top-1 accuracy</Text>
                        <Text>{formatAccuracy(benchmarkMetrics.top1_accuracy)} ({benchmarkMetrics.top1_correct_count}/{benchmarkMetrics.cause_scenario_count})</Text>
                      </Box>
                      <Box>
                        <Text weight="bold">Top-3 accuracy</Text>
                        <Text>{formatAccuracy(benchmarkMetrics.top3_accuracy)} ({benchmarkMetrics.top3_correct_count}/{benchmarkMetrics.cause_scenario_count})</Text>
                      </Box>
                      <Box>
                        <Text weight="bold">Abstention correctness</Text>
                        <Text>{formatAccuracy(benchmarkMetrics.abstention_correctness)} ({benchmarkMetrics.abstention_correct_count}/{benchmarkMetrics.abstain_scenario_count})</Text>
                      </Box>
                    </Inline>
                    <Inline space="space.400" shouldWrap>
                      <Box>
                        <Text weight="bold">Scenarios evaluated</Text>
                        <Text>{benchmarkMetrics.evaluated_scenario_count}/{benchmarkMetrics.scenario_count}</Text>
                      </Box>
                      <Box>
                        <Text weight="bold">Scenarios passed</Text>
                        <Text>{benchmarkMetrics.passed_count}/{benchmarkMetrics.evaluated_scenario_count}</Text>
                      </Box>
                      <Box>
                        <Text weight="bold">Benchmark runs</Text>
                        <Text>{benchmarkTallies.runs}</Text>
                      </Box>
                    </Inline>
                    {benchmarkMetrics.not_evaluated_count > 0 && (
                      <Text color="color.text.subtle">
                        Not evaluated (legacy fallback): {benchmarkMetrics.not_evaluated_count}
                      </Text>
                    )}
                    <Inline space="space.400" shouldWrap>
                      <Box>
                        <Text weight="bold">Hallucinated citations blocked</Text>
                        <Text>{benchmarkMetrics.hallucinated_citations_blocked}</Text>
                      </Box>
                      <Box>
                        <Text weight="bold">Remediation citations blocked</Text>
                        <Text>{benchmarkMetrics.remediation_citations_blocked}</Text>
                      </Box>
                    </Inline>
                    <Text color="color.text.subtle">Label: {BENCHMARK_LABEL}.</Text>
                  </Box>
                </Stack>
              )}

              <DynamicTable
                caption={`Benchmark results (${BENCHMARK_LABEL})`}
                head={BENCHMARK_HEAD}
                rows={benchmarkRows(benchmarkResults, benchmarkTallies)}
                isLoading={isBenchmarkLoading}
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
};

ForgeReconciler.render(<App />);