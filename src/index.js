import ResolverModule from '@forge/resolver';
const Resolver = ResolverModule.default ?? ResolverModule;
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

import { buildDemoScenario, buildBenchmarkScenarios } from './fixtures.js';
import { DEPENDENCY_QUERY, normalizeIssueKey, jiraIssueAri, readDependencyResponse, readJiraDependencies, buildDirectContextQuery, applyDirectContext } from './teamworkGraph.js';
import {
  applyCausalInversionGuard,
  calculateConfidence,
  rankHypotheses,
} from './scoring.js';
import { generateDeterministicHypotheses } from './deterministicHypotheses.js';
import { proposalKey } from './remediation.js';
import {
  LAST_PROPOSAL_KEY,
  LAST_RUN_KEY,
  createProposalPointer,
  createStoredRun,
  isProposalPointer,
  isStoredRun,
  proposalFromStoredRun,
} from './runStore.js';
import {
  BENCHMARK_LABEL,
  runBenchmark as runBenchmarkWithScenarios,
  summarizeBenchmarkResults,
} from './benchmark.js';
import { buildPostmortem } from './postmortem.js';
import {
  markdownToStorageFormat,
  buildCreatePageBody,
} from './confluenceFormat.js';
import {
  AUDIT_INDEX_KEY,
  AUDIT_INDEX_VERSION,
  auditKey,
  createAuditRecord,
} from './auditLog.js';
import {
  INDEX_KEY,
  MAX_STORED_VALUE_BYTES,
  assertKeyFitsStorage,
  createFact,
  factKey,
  validateFact,
} from './ledger.js';

export const resolver = new Resolver();

// The index is versioned so a future shape change cannot be silently
// misinterpreted by an older deployment.
const INDEX_VERSION = 1;

// Demo facts are seeded by loadDemoScenario even when their source_system is
// "jira" (the demo incident includes a Jira change ticket). Keep their IDs so
// getFactSourceCounts can distinguish seeded demo facts from user imports.
const DEMO_FACT_IDS = new Set(
  buildDemoScenario().map((fact) => fact.fact_id),
);

async function invalidateScoredRun() {
  await kvs.delete(LAST_RUN_KEY);
  await kvs.delete(LAST_PROPOSAL_KEY);
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Normalizes the request argument Forge passes to a resolver callback.
 *
 * The resolver runtime invokes each callback with an envelope shaped like
 * `{ payload, context }`. A UI `invoke(key, data)` call places `data`
 * directly in `payload`, while Rovo/automation actions may wrap their
 * parameters under `payload.inputs`. Older callers and unit tests may pass
 * the input object directly. Accept all three shapes so every entry point
 * reads the same parameters.
 *
 * @param {unknown} request
 * @returns {Record<string, any>}
 */
function resolverInputs(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return {};
  }

  const payload = Object.prototype.hasOwnProperty.call(request, 'payload')
    ? request.payload
    : request;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {};
  }

  if (
    payload.inputs &&
    typeof payload.inputs === 'object' &&
    !Array.isArray(payload.inputs)
  ) {
    return payload.inputs;
  }

  return payload;
}

/**
 * Returns the Forge resolver context from the request envelope, if present.
 *
 * @param {unknown} request
 * @returns {Record<string, any>}
 */
function resolverContext(request) {
  if (
    request &&
    typeof request === 'object' &&
    !Array.isArray(request) &&
    request.context &&
    typeof request.context === 'object'
  ) {
    return request.context;
  }
  return {};
}

function jsonBytes(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

/**
 * Reads the ledger index. This is the authoritative list of fact IDs.
 *
 * A missing index means "empty ledger". A malformed index is an error: the
 * caller should reset rather than guess which keys belong to Sentinel.
 */
async function readFactIds() {
  const stored = await kvs.get(INDEX_KEY);
  if (stored === undefined || stored === null) {
    return [];
  }
  if (typeof stored !== 'object' || !Array.isArray(stored.fact_ids)) {
    throw new Error(
      `Ledger index "${INDEX_KEY}" is malformed; stop and repair the index before modifying evidence.`,
    );
  }
  if (stored.version !== INDEX_VERSION) {
    throw new Error(
      `Ledger index version ${JSON.stringify(stored.version)} is not supported by this build.`,
    );
  }
  return stored.fact_ids.map((id) => {
    if (typeof id !== 'string' || id.length === 0) {
      throw new Error('Ledger index contains an invalid fact id.');
    }
    return id;
  });
}

/**
 * Rebuilds the index from the authoritative in-memory set of fact IDs. The
 * timestamp is informational; readers never use it to recompute fact times.
 */
async function writeIndex(factIds) {
  const uniqueIds = Array.from(new Set(factIds));
  const index = {
    version: INDEX_VERSION,
    fact_ids: uniqueIds,
    rebuilt_at: new Date().toISOString(),
  };

  assertKeyFitsStorage(INDEX_KEY);
  const bytes = jsonBytes(index);
  if (bytes > MAX_STORED_VALUE_BYTES) {
    throw new RangeError(
      `Ledger index is ${bytes} bytes; the Forge KVS value limit is ` +
        `${MAX_STORED_VALUE_BYTES} bytes (240 KiB).`,
    );
  }

  await kvs.set(INDEX_KEY, index, { keyPolicy: 'OVERRIDE' });
  return index;
}

/**
 * Reads and validates every indexed fact. getLedger and generateHypotheses
 * share this path so both operate on the same stored view.
 *
 * Missing values are reported to the caller rather than treated as fatal, which
 * preserves the existing getLedger behavior for a partially written ledger.
 */
async function readLedgerFacts() {
  const ids = await readFactIds();

  // Reads are independent; fetch them in parallel. The index order is kept
  // when assembling the response.
  const stored = await Promise.all(
    ids.map(async (id) => ({ id, fact: await kvs.get(factKey(id)) })),
  );

  const facts = [];
  const missing = [];
  for (const entry of stored) {
    if (entry.fact === undefined) {
      missing.push(entry.id);
      continue;
    }
    // Validate the stored value without normalizing observed_at. This catches
    // corruption while ensuring reads never recompute fact times.
    validateFact(entry.fact);
    facts.push(entry.fact);
  }

  return { facts, missing };
}

function warnAboutMissing(operation, missing) {
  if (missing.length > 0) {
    console.warn(
      `${operation}: ${missing.length} indexed fact(s) missing from storage:`,
      missing.join(', '),
    );
  }
}

/**
 * Maps citations to a de-duplicated list of fact IDs for the UI response.
 */
function citationIds(citations) {
  const ids = citations
    .map((citation) =>
      citation && typeof citation.fact_id === 'string' ? citation.fact_id : null,
    )
    .filter((id) => id !== null);

  return Array.from(new Set(ids));
}

/**
 * Reads every audit record in index order. getAuditLog and getPostmortem share
 * this path so the decision lineage is exactly the log the user can see.
 */
async function readAuditRecords() {
  const indexRaw = await kvs.get(AUDIT_INDEX_KEY);
  if (
    !indexRaw ||
    typeof indexRaw !== 'object' ||
    !Array.isArray(indexRaw.audit_ids)
  ) {
    return [];
  }

  const ids = indexRaw.audit_ids.filter((id) => typeof id === 'string');
  const stored = await Promise.all(
    ids.map(async (id) => ({ id, record: await kvs.get(auditKey(id)) })),
  );

  return stored
    .filter((entry) => entry.record && typeof entry.record === 'object')
    .map((entry) => entry.record);
}

// ---------------------------------------------------------------------------
// Teamwork Graph: connectivity probe and real investigation context.
// ---------------------------------------------------------------------------

resolver.define('testTwgRead', async () => {
  try {
    const response = await api.asUser().requestTeamworkGraph('query { __typename }');
    if (!response.ok) throw new Error(`Teamwork Graph HTTP ${response.status}`);
    const body = await response.json();
    if (body.errors?.length || !body.data?.__typename) {
      throw new Error('Teamwork Graph did not return the expected query type.');
    }
    return { status: 'SUCCESS', data: body.data };
  } catch (error) {
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

// Use the trusted resolver context for the cloud ID and let Jira resolve the
// issue key to its numeric ID. Both product calls enforce the current user's
// permissions. Do not cache the returned issue data in installation-wide KVS.
resolver.define('getGraphDependencies', async (request) => {
  try {
    const key = normalizeIssueKey(resolverInputs(request).issueKey);
    const cloudId = resolverContext(request).cloudId;
    const user = api.asUser();
    const issueResponse = await user.requestJira(route`/rest/api/3/issue/${key}?fields=summary,issuelinks,parent,subtasks`);
    if (!issueResponse.ok) throw new Error(`Jira issue lookup failed (HTTP ${issueResponse.status}).`);
    const issue = await issueResponse.json();
    const workItemAri = jiraIssueAri(cloudId, issue.id);
    const response = await user.requestTeamworkGraph(DEPENDENCY_QUERY, { workItemAri });
    if (!response.ok) throw new Error(`Teamwork Graph request failed (HTTP ${response.status}).`);
    const body = await response.json();
    let groups;
    let source = 'teamwork_graph';
    let graph_count = null;
    let warning = null;
    let summary = issue.fields?.summary || '';
    // The preview API can reject its own filtered curated traversal. Preserve
    // the investigation workflow without implying that REST links came from TWG.
    if (body.errors?.some((error) => /In evaluation not implemented yet/i.test(error.message || ''))) {
      groups = readJiraDependencies(issue, cloudId);
      source = 'jira_rest';
      graph_count = 0;
      warning = 'Teamwork Graph traversal is unavailable; relationships come from Jira.';
      try {
        const { query, variables } = buildDirectContextQuery(workItemAri, groups);
        const direct = await user.requestTeamworkGraph(query, variables);
        if (!direct.ok) throw new Error('Direct Graph lookup unavailable.');
        const enriched = applyDirectContext(await direct.json(), variables, groups, workItemAri);
        groups = enriched.groups;
        graph_count = enriched.graph_count;
        if (graph_count > 0) {
          source = 'jira_rest+teamwork_graph';
          summary = enriched.incident_context?.summary || summary;
        }
      } catch {
        // Jira is still a legitimate permission-filtered source. Never claim
        // Graph fetched data on error, and never retry or persist this context.
      }
    } else {
      groups = readDependencyResponse(body);
    }
    return {
      status: 'SUCCESS',
      issue: { key: issue.key || key, summary, ari: workItemAri },
      groups,
      source, graph_count, warning,
      count: groups.reduce((count, group) => count + group.items.length, 0),
      has_more: groups.some((group) => group.has_more),
    };
  } catch (error) {
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

// ---------------------------------------------------------------------------
// Session 2: fact ledger handlers
// ---------------------------------------------------------------------------

resolver.define('loadDemoScenario', async () => {
  try {
    // Capture "now" once for the whole scenario. The resulting ISO strings are
    // written to KVS below; getLedger reads them back verbatim.
    const facts = buildDemoScenario();

    if (!Array.isArray(facts) || facts.length === 0) {
      throw new Error('Demo scenario produced no facts.');
    }

    // Validate the whole scenario before touching storage so a bad fixture
    // cannot leave a partially written ledger.
    for (const fact of facts) {
      validateFact(fact);
    }

    const newIds = new Set(facts.map((fact) => fact.fact_id));
    if (newIds.size !== facts.length) {
      throw new Error('Demo scenario contains duplicate fact_id values.');
    }

    const previousIds = await readFactIds();
    // Seed only demo facts, preserving imported evidence and its index. Never
    // sweep unknown keys: they might be legitimate imports left by a failure.
    for (const fact of facts) {
      await kvs.set(factKey(fact.fact_id), fact, { keyPolicy: 'OVERRIDE' });
    }
    const index = await writeIndex([...previousIds, ...newIds]);
    await invalidateScoredRun();

    return {
      status: 'SUCCESS',
      count: facts.length,
      fact_ids: index.fact_ids,
      swept_orphans: 0,
    };
  } catch (error) {
    console.error('loadDemoScenario failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

resolver.define('getLedger', async () => {
  try {
    const { facts, missing } = await readLedgerFacts();
    warnAboutMissing('getLedger', missing);

    return {
      status: 'SUCCESS',
      facts: facts.map((fact) => ({ ...fact, synthetic: DEMO_FACT_IDS.has(fact.fact_id) })),
      count: facts.length,
      missing_count: missing.length,
    };
  } catch (error) {
    console.error('getLedger failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

// ---------------------------------------------------------------------------
// Session 3: deterministic hypothesis engine (no external model calls)
// ---------------------------------------------------------------------------

resolver.define('generateHypotheses', async () => {
  try {
    const { facts, missing } = await readLedgerFacts();
    warnAboutMissing('generateHypotheses', missing);
    if (facts.length === 0) {
      await invalidateScoredRun();
      return { status: 'ERROR', message: 'Load evidence before running the hypothesis engine.' };
    }

    // The generator only sees facts that survive the Causal Inversion Guard, so
    // a recorded remediation action can never be proposed as the cause.
    const filteredFacts = applyCausalInversionGuard(facts);
    const blockedFactIds = facts
      .filter((fact) => fact.fact_type === 'remediation_action')
      .map((fact) => fact.fact_id);
    const generated = generateDeterministicHypotheses(
      filteredFacts,
      blockedFactIds,
    );

    if (generated.hypotheses.length === 0) {
      await invalidateScoredRun();
      return { status: 'ERROR', message: 'Insufficient causal evidence. Import or load relevant evidence before scoring hypotheses.' };
    }

    // Score against the full ledger. Filtering is a generation boundary; the
    // scorer independently blocks remediation citations, rejects citations to
    // facts that do not exist, and treats symptom facts as context rather than
    // causal support.
    const scoredHypotheses = generated.hypotheses.map((hypothesis) => {
      const scored = calculateConfidence(hypothesis, facts);

      return {
        hypothesis_id: hypothesis.hypothesis_id,
        summary: hypothesis.summary,
        confidence: scored.confidence,
        insufficient_evidence: scored.insufficient_evidence,
        corroboration: scored.corroboration,
        causal_cluster_count: scored.causal_cluster_count,
        citations: scored.valid_citations.map((citation) => ({
          fact_id: citation.fact_id,
          stance: citation.stance,
          role: citation.role,
        })),
        valid_citation_ids: citationIds(scored.valid_citations),
        rejected_citation_ids: citationIds(scored.rejected_citations),
        blocked_citation_ids: citationIds(scored.blocked_citations),
      };
    });

    // Rank in the resolver so every client sees the same order and rank.
    const hypotheses = rankHypotheses(scoredHypotheses);

    // Persist the scored run so getProposal uses exactly what the user just
    // saw. A single key is intentional: the latest run is the only run that
    // may produce a decision.
    const storedRun = createStoredRun({
      hypotheses,
      source: generated.source,
      model: generated.model,
      fallback_used: generated.fallback_used,
      fallback_reason: generated.fallback_reason ?? null,
    });
    await kvs.set(LAST_RUN_KEY, storedRun, { keyPolicy: 'OVERRIDE' });

    // A new run invalidates the previous proposal pointer. getPostmortem must
    // not attach an old decision to the new run's hypotheses.
    await kvs.delete(LAST_PROPOSAL_KEY);

    return {
      status: 'SUCCESS',
      source: generated.source,
      model: generated.model,
      fallback_used: generated.fallback_used,
      fallback_reason: generated.fallback_reason ?? null,
      run_created_at: storedRun.created_at,
      count: hypotheses.length,
      hypotheses,
    };
  } catch (error) {
    console.error('generateHypotheses failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

// ---------------------------------------------------------------------------
// Session 6: remediation proposal and audit log
// ---------------------------------------------------------------------------

resolver.define('getProposal', async () => {
  try {
    const { facts, missing } = await readLedgerFacts();
    warnAboutMissing('getProposal', missing);

    // One run, one truth: getProposal reads the ranked run saved by
    // generateHypotheses instead of regenerating it, so the approval card
    // cannot disagree with the hypothesis table the user just saw.
    const storedRun = await kvs.get(LAST_RUN_KEY);
    if (!isStoredRun(storedRun)) {
      return {
        status: 'SUCCESS',
        proposal: null,
        reason: 'Run the Hypothesis Engine first to score hypotheses.',
        needs_run: true,
        source: null,
        model: null,
        fallback_used: false,
        fallback_reason: null,
        run_created_at: null,
        top_hypothesis: null,
      };
    }

    const now = Date.now();
    const { proposal, reason, top_hypothesis: topHypothesis } =
      proposalFromStoredRun(storedRun, { facts, now });

    // Store the proposal so recordDecision can audit it without requiring the
    // client to echo the full proposal back. The proposal is not an audit
    // record; it may be overwritten by the next getProposal call.
    if (proposal) {
      const proposalCreatedAt = new Date(now).toISOString();
      await kvs.set(
        proposalKey(proposal.proposal_id),
        {
          proposal,
          top_hypothesis: topHypothesis,
          created_at: proposalCreatedAt,
        },
        { keyPolicy: 'OVERRIDE' },
      );

      // Point getPostmortem at the proposal that belongs to this stored run.
      // The proposal body stays under its own key; this pointer is only the
      // handoff between the proposal and the postmortem.
      await kvs.set(
        LAST_PROPOSAL_KEY,
        createProposalPointer({
          proposalId: proposal.proposal_id,
          createdAt: proposalCreatedAt,
        }),
        { keyPolicy: 'OVERRIDE' },
      );
    } else {
      // No qualifying proposal means there is no proposal lineage for this run.
      await kvs.delete(LAST_PROPOSAL_KEY);
    }

    return {
      status: 'SUCCESS',
      proposal,
      reason: reason ?? null,
      needs_run: false,
      source: storedRun.source,
      model: storedRun.model,
      fallback_used: storedRun.fallback_used,
      fallback_reason: storedRun.fallback_reason,
      run_created_at: storedRun.created_at,
      top_hypothesis: topHypothesis,
    };
  } catch (error) {
    console.error('getProposal failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

resolver.define('recordDecision', async (request = {}) => {
  try {
    const body = resolverInputs(request);
    const context = resolverContext(request);
    const proposalId =
      typeof body.proposal_id === 'string' ? body.proposal_id.trim() : '';
    const decision =
      body.decision === 'approve' || body.decision === 'reject'
        ? body.decision
        : null;
    const note = typeof body.note === 'string' ? body.note.trim() : '';

    if (proposalId.length === 0) {
      return { status: 'ERROR', message: 'proposal_id is required.' };
    }
    if (decision === null) {
      return { status: 'ERROR', message: 'decision must be "approve" or "reject".' };
    }

    const pointer = await kvs.get(LAST_PROPOSAL_KEY);
    if (!isProposalPointer(pointer) || pointer.proposal_id !== proposalId) {
      return { status: 'ERROR', message: 'This proposal is no longer current. Rerun the hypothesis engine and request a new proposal.' };
    }
    const stored = await kvs.get(proposalKey(proposalId));
    if (!stored || typeof stored !== 'object' || !stored.proposal) {
      return {
        status: 'ERROR',
        message: 'Proposal not found. Run getProposal first.',
      };
    }

    const decidedBy =
      context &&
      typeof context.accountId === 'string' &&
      context.accountId.trim().length > 0
        ? context.accountId.trim()
        : 'unknown';
    const now = Date.now();
    let auditRecord = null;

    // Append-only: FAIL_IF_EXISTS guarantees a key is never overwritten. If a
    // collision occurs, retry with a fresh suffix.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const suffix = `${now.toString(36)}_${Math.random()
        .toString(36)
        .slice(2, 8)}_${attempt}`;
      auditRecord = createAuditRecord({
        proposal: stored.proposal,
        topHypothesis: stored.top_hypothesis,
        decision,
        note,
        decidedBy,
        now,
        suffix,
      });

      try {
        await kvs.set(auditKey(auditRecord.audit_id), auditRecord, {
          keyPolicy: 'FAIL_IF_EXISTS',
        });
        break;
      } catch (error) {
        if (attempt === 4) {
          throw error;
        }
      }
    }

    const indexRaw = await kvs.get(AUDIT_INDEX_KEY);
    const index =
      indexRaw && typeof indexRaw === 'object' && Array.isArray(indexRaw.audit_ids)
        ? { version: AUDIT_INDEX_VERSION, audit_ids: indexRaw.audit_ids }
        : { version: AUDIT_INDEX_VERSION, audit_ids: [] };

    if (!index.audit_ids.includes(auditRecord.audit_id)) {
      index.audit_ids.push(auditRecord.audit_id);
    }
    await kvs.set(AUDIT_INDEX_KEY, index, { keyPolicy: 'OVERRIDE' });

    return { status: 'SUCCESS', audit: auditRecord };
  } catch (error) {
    console.error('recordDecision failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

resolver.define('getAuditLog', async () => {
  try {
    const audits = await readAuditRecords();
    return { status: 'SUCCESS', audits, count: audits.length };
  } catch (error) {
    console.error('getAuditLog failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

resolver.define('getPostmortem', async () => {
  try {
    const storedRun = await kvs.get(LAST_RUN_KEY);

    // No stored run: return a clear message instead of inventing an incident.
    if (!isStoredRun(storedRun)) {
      const postmortem = buildPostmortem({
        facts: [],
        run: null,
        proposal: null,
        audits: [],
      });
      return {
        status: 'SUCCESS',
        available: false,
        reason: postmortem.reason,
        markdown: postmortem.markdown,
        postmortem,
      };
    }

    const { facts, missing } = await readLedgerFacts();
    warnAboutMissing('getPostmortem', missing);

    // The pointer is written by getProposal. Reading the proposal body here
    // keeps the postmortem's action items and decision lineage aligned with
    // the exact proposal that recordDecision audited.
    const pointer = await kvs.get(LAST_PROPOSAL_KEY);
    let proposal = null;
    if (isProposalPointer(pointer)) {
      const storedProposal = await kvs.get(proposalKey(pointer.proposal_id));
      if (
        storedProposal &&
        typeof storedProposal === 'object' &&
        storedProposal.proposal
      ) {
        proposal = storedProposal.proposal;
      }
    }

    const audits = await readAuditRecords();
    const postmortem = buildPostmortem({
      facts,
      run: storedRun,
      proposal,
      audits,
    });

    return {
      status: 'SUCCESS',
      available: postmortem.available,
      reason: postmortem.reason,
      markdown: postmortem.markdown,
      postmortem,
    };
  } catch (error) {
    console.error('getPostmortem failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

resolver.define('runBenchmark', async (request = {}) => {
  try {
    const body = resolverInputs(request);
    const completed = Array.isArray(body.completed_scenario_ids)
      ? body.completed_scenario_ids.filter((id) => typeof id === 'string')
      : [];
    const completedSet = new Set(completed);
    const scenarios = buildBenchmarkScenarios();

    // Run exactly one pending scenario per resolver invocation so each UI
    // request stays small and can show progress as results arrive. The UI
    // calls this resolver again with the completed IDs until every scenario
    // has a result.
    const next = scenarios.find(
      (scenario) => !completedSet.has(scenario.id),
    );

    if (!next) {
      return {
        status: 'SUCCESS',
        label: BENCHMARK_LABEL,
        results: [],
        metrics: summarizeBenchmarkResults([]),
        completed_scenario_ids: completed,
        remaining_scenario_ids: [],
        done: true,
      };
    }

    // The benchmark generator is the same deterministic engine used in
    // production. The deterministic generator itself excludes remediation
    // actions, so even though the synthetic scenarios include a remediation
    // bait fact, the generator never proposes it as a cause. The scorer still
    // independently blocks remediation citations if a malformed run includes
    // one. The synthetic fixtures never touch the live ledger and no external
    // model is ever called.
    const generate = (scenario) =>
      generateDeterministicHypotheses(
        applyCausalInversionGuard(scenario.facts),
      );

    const scenarioRun = await runBenchmarkWithScenarios({
      scenarios: [next],
      generate,
    });
    const results = scenarioRun.results;

    const completedIds = [...completed];
    for (const result of results) {
      if (!completedIds.includes(result.scenario_id)) {
        completedIds.push(result.scenario_id);
      }
    }
    const remainingIds = scenarios
      .map((scenario) => scenario.id)
      .filter((id) => !completedIds.includes(id));

    // These metrics cover the result returned by this invocation. The UI
    // merges results from every invocation and recomputes the full summary
    // with summarizeBenchmarkResults.
    return {
      status: 'SUCCESS',
      label: BENCHMARK_LABEL,
      results,
      metrics: summarizeBenchmarkResults(results),
      completed_scenario_ids: completedIds,
      remaining_scenario_ids: remainingIds,
      done: remainingIds.length === 0,
    };
  } catch (error) {
    console.error('runBenchmark failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

resolver.define('resetDemoData', async () => {
  try {
    const indexedIds = await readFactIds();
    const retainedIds = indexedIds.filter((id) => !DEMO_FACT_IDS.has(id));
    let cleared = 0;
    // Only deterministic demo IDs may be removed by a button labelled demo
    // reset. Preserve all imported evidence, including records from Jira.
    for (const id of DEMO_FACT_IDS) {
      if (await kvs.get(factKey(id))) {
        await kvs.delete(factKey(id));
        cleared += 1;
      }
    }
    if (retainedIds.length > 0) await writeIndex(retainedIds);
    else await kvs.delete(INDEX_KEY);
    await invalidateScoredRun();
    return { status: 'SUCCESS', cleared, retained: retainedIds.length };
  } catch (error) {
    console.error('resetDemoData failed:', error);
    return { status: 'ERROR', message: errorMessage(error) };
  }
});

// ---------------------------------------------------------------------------
// Task B: MCP/Rovo read-only tools
// -----------------------------------------------------

/**
 * Reads all facts from the ledger index and returns them as a summary.
 * Does not expose raw KVS keys or internal storage details.
 *
 * @param {object} params
 * @returns {Promise<object>} Ledger facts and stored run summary
 */
async function getLedgerFacts() {
  const indexRaw = await kvs.get(INDEX_KEY);
  if (
    !indexRaw ||
    typeof indexRaw !== 'object' ||
    !Array.isArray(indexRaw.fact_ids)
  ) {
    return { facts: [], count: 0 };
  }

  const ids = indexRaw.fact_ids.filter((id) => typeof id === 'string');
  const stored = await Promise.all(
    ids.map(async (id) => ({ id, fact: await kvs.get(factKey(id)) })),
  );

  const facts = stored
    .filter((entry) => entry.fact && typeof entry.fact === 'object')
    .map((entry) => entry.fact);

  // Return only the fields needed by the agent; omit internal storage keys
  const summaries = facts.map((fact) => ({
    fact_id: fact.fact_id,
    synthetic: DEMO_FACT_IDS.has(fact.fact_id),
    fact_type: fact.fact_type,
    source_system: fact.source_system,
    source_ref: fact.source_ref,
    observed_at: fact.observed_at,
    service_scope: fact.service_scope,
    summary: fact.summary,
    weight: fact.weight,
    cluster: fact.cluster,
    environment: fact.environment,
  }));

  return { facts: summaries, count: summaries.length };
}

/**
 * Reads the stored run from KVS and returns a summary.
 *
 * @returns {Promise<object|null>} Stored run summary or null if not found
 */
async function getStoredRunSummary() {
  const runRaw = await kvs.get(LAST_RUN_KEY);
  if (!isStoredRun(runRaw)) {
    return null;
  }
  // Return a summary without raw hypothesis objects (those are large)
  const topHypothesis =
    runRaw.hypotheses.find((h) => h && h.rank === 1) || runRaw.hypotheses[0] || null;

  return {
    version: runRaw.version,
    created_at: runRaw.created_at,
    source: runRaw.source,
    model: runRaw.model,
    fallback_used: runRaw.fallback_used,
    fallback_reason: runRaw.fallback_reason,
    hypothesis_count: runRaw.count,
    top_hypothesis: topHypothesis
      ? {
          hypothesis_id: topHypothesis.hypothesis_id,
          summary: topHypothesis.summary,
          confidence: topHypothesis.confidence,
          insufficient_evidence: topHypothesis.insufficient_evidence,
          causal_cluster_count: topHypothesis.causal_cluster_count,
          citations: topHypothesis.citations?.map((c) => ({
            fact_id: c.fact_id,
            stance: c.stance,
            role: c.role,
          })) || [],
        }
      : null,
  };
}

/**
 * Gets incident context: ledger facts + stored run summary.
 * Pure read — no writes, no mutations.
 *
 * @param {object} payload - Forge action payload
 * @param {object} payload.inputs - Input parameters
 * @param {string} payload.inputs.incidentId - Incident identifier (must be active; returns the current workspace ledger)
 * @returns {Promise<object>} Context object
 */
export async function getIncidentContext(payload = {}) {
  try {
    const { incidentId } = resolverInputs(payload);
    // This build stores one active workspace ledger, not multiple incidents.
    if (typeof incidentId !== 'string' || incidentId.trim().length === 0) {
      return {
        status: 'ERROR',
        message: 'incidentId is required and must be a non-empty string',
      };
    }

    if (incidentId.trim().toLowerCase() !== 'active') {
      return { status: 'ERROR', message: 'Only the active workspace ledger is available. Use incidentId=active; individual incident IDs are not supported.' };
    }
    const [ledger, storedRun] = await Promise.all([
      getLedgerFacts(),
      getStoredRunSummary(),
    ]);

    return {
      status: 'SUCCESS',
      incident_id: incidentId.trim(),
      ledger: ledger.facts,
      ledger_count: ledger.count,
      stored_run: storedRun,
      // Metadata for the agent to cite
      source: 'ledger+runStore',
      synthetic: ledger.facts.some((fact) => fact.synthetic),
      contains_imported: ledger.facts.some((fact) => !fact.synthetic),
      scope: 'active_workspace_ledger',
    };
  } catch (error) {
    console.error('getIncidentContext failed:', error);
    return { status: 'ERROR', message: error instanceof Error ? error.message : String(error) };
  }
}

// Kept as a resolver too so the UI (and existing callers) can invoke it via
// @forge/bridge. Rovo/MCP actions call the exported function directly because
// action functions bypass the resolver envelope.
resolver.define('getIncidentContext', async (request) => getIncidentContext(request));

/**
 * Finds similar synthetic benchmark scenarios by cluster/service overlap.
 * Pure read — no writes, no mutations. Results are labelled synthetic.
 *
 * @param {object} payload - Forge action payload
 * @param {object} payload.inputs - Input parameters
 * @param {string} [payload.inputs.cluster] - Filter by evidence cluster
 * @param {string} [payload.inputs.service] - Filter by service scope
 * @returns {Promise<object>} Matching scenarios
 */
export async function findSimilarIncidents(payload = {}) {
  try {
    const { cluster, service } = resolverInputs(payload);
    const scenarios = buildBenchmarkScenarios();

    let filtered = scenarios;
    if (typeof cluster === 'string' && cluster.trim().length > 0) {
      const clusterFilter = cluster.trim();
      filtered = filtered.filter((scenario) =>
        scenario.facts.some((fact) => fact.cluster === clusterFilter),
      );
    }
    if (typeof service === 'string' && service.trim().length > 0) {
      const serviceFilter = service.trim();
      filtered = filtered.filter((scenario) =>
        scenario.facts.some((fact) =>
          Array.isArray(fact.service_scope) &&
          fact.service_scope.includes(serviceFilter),
        ),
      );
    }

    // Return summaries (not raw ground truth or full fact objects)
    const summaries = filtered.map((scenario) => ({
      scenario_id: scenario.id,
      fact_count: scenario.facts.length,
      clusters: Array.from(
        new Set(scenario.facts.map((f) => f.cluster).filter((c) => typeof c === 'string')),
      ),
      services: Array.from(
        new Set(
          scenario.facts.flatMap((f) =>
            Array.isArray(f.service_scope) ? f.service_scope : [],
          ),
        ),
      ),
      // Ground truth type only — not the fact IDs (those are the answer key)
      ground_truth_type: scenario.ground_truth.abstain === true ? 'abstain' : 'cause_fact_ids',
      // Explicitly label as synthetic per requirements
      synthetic: true,
      label: BENCHMARK_LABEL,
    }));

    return {
      status: 'SUCCESS',
      scenarios: summaries,
      count: summaries.length,
      filter: { cluster: cluster?.trim() || null, service: service?.trim() || null },
      source: 'benchmarkFixtures',
      synthetic: true,
    };
  } catch (error) {
    console.error('findSimilarIncidents failed:', error);
    return { status: 'ERROR', message: error instanceof Error ? error.message : String(error) };
  }
}

resolver.define('findSimilarIncidents', async (request) => findSimilarIncidents(request));

// ---------------------------------------------------------------------------
// Import from Jira/Confluence (read-only)
// ---------------------------------------------------------------------------

/**
 * Extracts a deterministic cluster identifier from a Jira issue.
 * Prefers a custom field (e.g., "Linked Change" or "Change ID"); falls back to issue key.
 */
function extractClusterFromIssue(issue) {
  // Common custom field IDs for change tracking - adjust per site
  const changeFieldKeys = ['customfield_10030', 'customfield_10031', 'customfield_10032'];
  for (const fieldKey of changeFieldKeys) {
    const value = issue.fields?.[fieldKey];
    if (typeof value === 'string' && value.trim().length > 0) {
      return `change-${value.trim().replace(/[^a-z0-9_-]/gi, '_')}`;
    }
    if (value?.value && typeof value.value === 'string') {
      return `change-${value.value.trim().replace(/[^a-z0-9_-]/gi, '_')}`;
    }
  }
  // Fallback: use the issue key itself as the cluster basis
  return `change-${issue.key}`;
}

/**
 * Extracts environment label from a Jira issue.
 * Looks for common environment custom fields; defaults to 'production'.
 */
function extractEnvironmentFromIssue(issue) {
  const envFieldKeys = ['customfield_10020', 'customfield_10021', 'customfield_10022', 'environment'];
  for (const fieldKey of envFieldKeys) {
    const value = issue.fields?.[fieldKey];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim().toLowerCase();
    }
    if (value?.value && typeof value.value === 'string') {
      return value.value.trim().toLowerCase();
    }
  }
  return 'production';
}

/**
 * Builds a deterministic fact_id for a Jira issue.
 */
function jiraIssueFactId(issueKey) {
  return `fact_jira_${issueKey.replace(/[^a-z0-9]/gi, '_')}`;
}

/**
 * Builds a deterministic fact_id for a Confluence runbook step.
 */
function confluenceStepFactId(pageId, stepIndex) {
  return `fact_confluence_${pageId}_step_${stepIndex}`;
}

/**
 * Maps a Jira issue to a Sentinel fact (jira_issue type).
 */
function mapJiraIssueToFact(issue) {
  const observedAt = issue.fields?.created
    ? new Date(issue.fields.created).toISOString()
    : new Date().toISOString();

  const serviceScope = issue.fields?.components
    ? issue.fields.components.map((c) => c.name).filter(Boolean)
    : [issue.fields?.project?.key || 'unknown'].filter(Boolean);

  return createFact({
    fact_id: jiraIssueFactId(issue.key),
    fact_type: 'jira_issue',
    source_system: 'jira',
    source_ref: issue.key,
    observed_at: observedAt,
    service_scope: serviceScope.length > 0 ? serviceScope : ['unknown'],
    summary: issue.fields?.summary ? `Jira ${issue.key}: ${issue.fields.summary}` : `Jira ${issue.key}`,
    weight: 0.65, // Default prior for imported issues
    cluster: extractClusterFromIssue(issue),
    environment: extractEnvironmentFromIssue(issue),
  });
}

/**
 * Maps Confluence page body (storage format) to runbook_step facts.
 * Extracts numbered/list steps from the page content.
 */
function mapConfluencePageToSteps(page, pageId) {
  const body = page.body?.storage?.value || page.body?.atlas_doc_format?.value || '';
  if (!body || typeof body !== 'string') {
    return [];
  }

  // Simple extraction: find list items or numbered steps in the HTML
  // This is a best-effort parser for storage format
  const steps = [];

  // Match <li>...</li> or <p>1. ...</p> patterns
  const liMatches = body.match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
  const pMatches = body.match(/<p[^>]*>\s*\d+[\.\)]\s*([\s\S]*?)<\/p>/gi) || [];

  const allMatches = [...liMatches, ...pMatches];
  for (let i = 0; i < allMatches.length; i++) {
    const match = allMatches[i];
    // Strip HTML tags for summary
    const text = match.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length < 10 || text.length > 500) continue; // Skip too short/long

    try {
      const fact = createFact({
        fact_id: confluenceStepFactId(pageId, i + 1),
        fact_type: 'runbook_step',
        source_system: 'confluence',
        source_ref: `${pageId}#step-${i + 1}`,
        observed_at: page.version?.when
          ? new Date(page.version.when).toISOString()
          : new Date().toISOString(),
        service_scope: page.space?.key ? [page.space.key] : ['unknown'],
        summary: `Runbook ${page.title || pageId} step ${i + 1}: ${text}`,
        weight: 0.55,
        cluster: `runbook-${page.space?.key || 'unknown'}-${(page.title || 'untitled').replace(/[^a-z0-9]/gi, '_').slice(0, 40)}`,
        environment: page.space?.key ? page.space.key.toLowerCase() : 'unknown',
      });
      steps.push(fact);
    } catch (e) {
      // Skip invalid facts
      console.warn('Skipping invalid runbook step fact:', e.message);
    }
  }

  return steps;
}

/**
 * Imports recent Jira issues from a project and stores them as facts.
 * Read-only — does not modify Jira.
 */
resolver.define('importJiraIssues', async (request) => {
  try {
    const { projectKey, jql, maxResults = 50 } = resolverInputs(request);
    if (!projectKey || typeof projectKey !== 'string' || projectKey.trim().length === 0) {
      return { status: 'ERROR', message: 'projectKey is required' };
    }

    const projectKeyTrimmed = projectKey.trim().toUpperCase();
    const finalJql = jql && typeof jql === 'string' && jql.trim().length > 0
      ? jql.trim()
      : `project = ${projectKeyTrimmed} ORDER BY created DESC`;

    const safeMaxResults = Math.min(Math.max(1, Number(maxResults) || 50), 100);

    // Call Jira Search API
    const response = await api.asUser().requestJira(
      route`/rest/api/3/search/jql`,
      {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ jql: finalJql, maxResults: safeMaxResults, fields: ['summary', 'created', 'components', 'project'] }),
      }
    );

    if (!response.ok) {
      const errText = await response.text().catch(() => 'Unknown error');
      return { status: 'ERROR', message: `Jira API ${response.status}: ${errText}` };
    }

    const data = await response.json();
    const issues = data.issues || [];

    if (issues.length === 0) {
      return { status: 'SUCCESS', imported: 0, facts: [], message: 'No issues found matching the query' };
    }

    // Map issues to facts
    const facts = [];
    const errors = [];
    for (const issue of issues) {
      try {
        const fact = mapJiraIssueToFact(issue);
        // Check if fact already exists (by fact_id) to avoid overwriting demo facts
        const existingKey = factKey(fact.fact_id);
        const existing = await kvs.get(existingKey);
        if (existing) {
          errors.push(`Fact ${fact.fact_id} already exists, skipping`);
          continue;
        }
        await kvs.set(existingKey, fact, { keyPolicy: 'FAIL_IF_EXISTS' });
        facts.push({
          fact_id: fact.fact_id,
          fact_type: fact.fact_type,
          source_system: fact.source_system,
          source_ref: fact.source_ref,
          summary: fact.summary,
          cluster: fact.cluster,
          environment: fact.environment,
        });
      } catch (e) {
        errors.push(`Failed to import ${issue.key}: ${e.message}`);
      }
    }

    // Rebuild index with new fact IDs
    const currentIndex = await kvs.get(INDEX_KEY);
    const existingIds = (currentIndex?.fact_ids || []).filter((id) => typeof id === 'string');
    const newIds = facts.map((f) => f.fact_id);
    const allIds = [...new Set([...existingIds, ...newIds])];
    await writeIndex(allIds);
    if (newIds.length > 0) await invalidateScoredRun();

    return {
      status: 'SUCCESS',
      imported: facts.length,
      facts,
      errors: errors.length > 0 ? errors : undefined,
      query: { projectKey: projectKeyTrimmed, jql: finalJql, maxResults: safeMaxResults },
    };
  } catch (error) {
    console.error('importJiraIssues failed:', error);
    return { status: 'ERROR', message: error instanceof Error ? error.message : String(error) };
  }
});

/**
 * Imports a Confluence page as runbook_step facts.
 * Read-only — does not modify Confluence.
 */
resolver.define('importConfluenceRunbook', async (request) => {
  try {
    const { pageId } = resolverInputs(request);
    if (!pageId || typeof pageId !== 'string' || pageId.trim().length === 0) {
      return { status: 'ERROR', message: 'pageId is required' };
    }

    const pageIdTrimmed = pageId.trim();

    // Call Confluence Page API with body in storage format
    const response = await api.asUser().requestConfluence(
      route`/wiki/api/v2/pages/${pageIdTrimmed}?body-format=storage`
    );

    if (!response.ok) {
      const errText = await response.text().catch(() => 'Unknown error');
      if (response.status === 404) {
        return { status: 'ERROR', message: 'Confluence page not found' };
      }
      if (response.status === 403) {
        return { status: 'ERROR', message: 'Access denied to Confluence page' };
      }
      return { status: 'ERROR', message: `Confluence API ${response.status}: ${errText}` };
    }

    const page = await response.json();

    // Map page to step facts
    const stepFacts = mapConfluencePageToSteps(page, pageIdTrimmed);

    if (stepFacts.length === 0) {
      return { status: 'SUCCESS', imported: 0, facts: [], message: 'No runbook steps extracted from page' };
    }

    // Store facts (skip if already exist)
    const facts = [];
    const errors = [];
    for (const fact of stepFacts) {
      try {
        const existingKey = factKey(fact.fact_id);
        const existing = await kvs.get(existingKey);
        if (existing) {
          errors.push(`Fact ${fact.fact_id} already exists, skipping`);
          continue;
        }
        await kvs.set(existingKey, fact, { keyPolicy: 'FAIL_IF_EXISTS' });
        facts.push({
          fact_id: fact.fact_id,
          fact_type: fact.fact_type,
          source_system: fact.source_system,
          source_ref: fact.source_ref,
          summary: fact.summary,
          cluster: fact.cluster,
          environment: fact.environment,
        });
      } catch (e) {
        errors.push(`Failed to import step: ${e.message}`);
      }
    }

    // Rebuild index
    const currentIndex = await kvs.get(INDEX_KEY);
    const existingIds = (currentIndex?.fact_ids || []).filter((id) => typeof id === 'string');
    const newIds = facts.map((f) => f.fact_id);
    const allIds = [...new Set([...existingIds, ...newIds])];
    await writeIndex(allIds);
    if (newIds.length > 0) await invalidateScoredRun();

    return {
      status: 'SUCCESS',
      imported: facts.length,
      facts,
      errors: errors.length > 0 ? errors : undefined,
      page: { id: pageIdTrimmed, title: page.title, spaceKey: page.space?.key },
    };
  } catch (error) {
    console.error('importConfluenceRunbook failed:', error);
    return { status: 'ERROR', message: error instanceof Error ? error.message : String(error) };
  }
});

/**
 * Returns counts of imported vs seeded facts for the UI badge.
 */
resolver.define('getFactSourceCounts', async () => {
  try {
    const indexRaw = await kvs.get(INDEX_KEY);
    if (!indexRaw || !Array.isArray(indexRaw.fact_ids)) {
      return { status: 'SUCCESS', seeded: 0, imported: 0, total: 0 };
    }

    const ids = indexRaw.fact_ids.filter((id) => typeof id === 'string');
    let seeded = 0;
    let imported = 0;

    for (const id of ids) {
      const fact = await kvs.get(factKey(id));
      const isImported =
        fact &&
        (fact.source_system === 'jira' || fact.source_system === 'confluence') &&
        !DEMO_FACT_IDS.has(id);
      if (isImported) {
        imported++;
      } else {
        seeded++;
      }
    }

    return { status: 'SUCCESS', seeded, imported, total: ids.length };
  } catch (error) {
    console.error('getFactSourceCounts failed:', error);
    return { status: 'ERROR', message: error instanceof Error ? error.message : String(error) };
  }
});

// ---------------------------------------------------------------------------
// Publish postmortem to Confluence
// ---------------------------------------------------------------------------

/**
 * Resolves a Confluence space key to a numeric space ID.
 * @param {string} spaceKey - The space key (e.g., "OPS")
 * @returns {Promise<string|null>} The space ID or null if not found
 */
async function resolveSpaceId(spaceKey) {
  if (!spaceKey || typeof spaceKey !== 'string') {
    return null;
  }
  try {
    const response = await api.asUser().requestConfluence(
      route`/wiki/api/v2/spaces?keys=${spaceKey.trim()}`
    );
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    const results = data.results || [];
    if (results.length > 0 && results[0].id) {
      return String(results[0].id);
    }
    return null;
  } catch (error) {
    console.error('resolveSpaceId failed:', error);
    return null;
  }
}

/**
 * Joins a Confluence base URL and a relative Confluence path without
 * duplicating the `/wiki` context path.
 *
 * @param {string} baseUrl - Absolute site or Confluence base URL.
 * @param {string} relativePath - Relative web path from the API response.
 * @returns {string}
 */
function joinConfluenceUrl(baseUrl, relativePath) {
  if (!relativePath) {
    return baseUrl;
  }
  if (/^https?:\/\//i.test(relativePath)) {
    return relativePath;
  }

  const base = String(baseUrl).replace(/\/+$/, '');
  const path = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  if (base.endsWith('/wiki') && path.startsWith('/wiki/')) {
    return `${base}${path.slice('/wiki'.length)}`;
  }
  if (!base.endsWith('/wiki') && !path.startsWith('/wiki/')) {
    return `${base}/wiki${path}`;
  }
  return `${base}${path}`;
}

/**
 * Builds the browser URL for a newly created Confluence page.
 *
 * The Confluence v2 create response usually includes `_links.webui` and
 * `_links.base`, but we also fall back to the resolver context's siteUrl and
 * finally to a relative `/wiki/...` path instead of inventing a hostname.
 *
 * @param {object} params
 * @param {object} params.createdPage - Confluence create-page response body.
 * @param {object} params.context - Forge resolver context.
 * @param {string} params.spaceId - Resolved numeric space ID.
 * @param {string} params.pageId - Created page ID.
 * @returns {string}
 */
function buildConfluencePageUrl({ createdPage, context, spaceId, pageId }) {
  const links =
    createdPage &&
    typeof createdPage === 'object' &&
    createdPage._links &&
    typeof createdPage._links === 'object'
      ? createdPage._links
      : {};
  const webui = typeof links.webui === 'string' ? links.webui.trim() : '';
  if (/^https?:\/\//i.test(webui)) {
    return webui;
  }

  const pagePath =
    webui ||
    `/spaces/${encodeURIComponent(String(spaceId))}/pages/${encodeURIComponent(
      String(pageId),
    )}`;
  const baseFromLinks =
    typeof links.base === 'string' && /^https?:\/\//i.test(links.base.trim())
      ? links.base.trim()
      : '';
  const siteUrl =
    context &&
    typeof context.siteUrl === 'string' &&
    /^https?:\/\//i.test(context.siteUrl.trim())
      ? context.siteUrl.trim()
      : '';
  const baseUrl = baseFromLinks || siteUrl;

  if (!baseUrl) {
    // Relative URLs are valid Forge Link targets on the current site.
    return pagePath.startsWith('/wiki/')
      ? pagePath
      : `/wiki${pagePath.startsWith('/') ? '' : '/'}${pagePath}`;
  }

  return joinConfluenceUrl(baseUrl, pagePath);
}

/**
 * Creates a Confluence page from Markdown postmortem content.
 * Pure read + write to Confluence (as the invoking user).
 * Does not modify any Sentinel stored data.
 */
resolver.define('publishPostmortemToConfluence', async (request) => {
  try {
    const { spaceKey, title, postmortemMarkdown } = resolverInputs(request);

    if (!spaceKey || typeof spaceKey !== 'string' || spaceKey.trim().length === 0) {
      return { status: 'ERROR', message: 'spaceKey is required' };
    }
    if (!title || typeof title !== 'string' || title.trim().length === 0) {
      return { status: 'ERROR', message: 'title is required' };
    }
    if (!postmortemMarkdown || typeof postmortemMarkdown !== 'string') {
      return { status: 'ERROR', message: 'postmortemMarkdown is required' };
    }

    // Resolve space key to space ID
    const spaceId = await resolveSpaceId(spaceKey.trim());
    if (!spaceId) {
      return { status: 'ERROR', message: `Space "${spaceKey.trim()}" not found or not accessible` };
    }

    // Convert Markdown to Confluence storage format
    const storageFormatBody = markdownToStorageFormat(postmortemMarkdown);

    // Create the page
    const createBody = buildCreatePageBody({
      spaceId,
      title: title.trim(),
      body: storageFormatBody,
      status: 'current',
    });

    const createResponse = await api.asUser().requestConfluence(
      route`/wiki/api/v2/pages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createBody),
      }
    );

    if (!createResponse.ok) {
      const errText = await createResponse.text().catch(() => 'Unknown error');
      let message = `Confluence API ${createResponse.status}: ${errText}`;
      if (createResponse.status === 403) {
        message = 'Access denied: you do not have permission to create pages in this space';
      } else if (createResponse.status === 400) {
        message = `Invalid request: ${errText}`;
      }
      return { status: 'ERROR', message };
    }

    const createdPage = await createResponse.json();
    const pageId = createdPage.id;
    const pageUrl = buildConfluencePageUrl({
      createdPage,
      context: resolverContext(request),
      spaceId,
      pageId,
    });

    return {
      status: 'SUCCESS',
      pageId,
      pageUrl,
      pageTitle: createdPage.title,
      spaceKey: spaceKey.trim(),
    };
  } catch (error) {
    console.error('publishPostmortemToConfluence failed:', error);
    return { status: 'ERROR', message: error instanceof Error ? error.message : String(error) };
  }
});

export const handler = resolver.getDefinitions();
