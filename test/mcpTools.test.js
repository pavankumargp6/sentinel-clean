/**
 * Tests for MCP/Rovo read-only tools: getIncidentContext and findSimilarIncidents.
 *
 * These tests verify the handler output shapes by testing the pure logic functions
 * that construct the responses, without requiring Forge runtime.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoScenario, buildBenchmarkScenarios } from '../src/fixtures.js';
import { BENCHMARK_LABEL } from '../src/benchmark.js';
import {
  INDEX_KEY,
  FACT_KEY_PREFIX,
  factKey,
  createFact,
} from '../src/ledger.js';
import {
  LAST_RUN_KEY,
  isStoredRun,
  createStoredRun,
} from '../src/runStore.js';

// ============================================================
// Pure logic functions extracted for testing
// These mirror the logic in src/index.js handlers
// ============================================================

const DEMO_FACT_IDS = new Set(buildDemoScenario().map((f) => f.fact_id));
const mockKvsStore = new Map();

function resetMockKvs() {
  mockKvsStore.clear();
}

const mockKvs = {
  get: async (key) => mockKvsStore.get(key) ?? null,
  set: async (key, value) => { mockKvsStore.set(key, value); },
  delete: async (key) => { mockKvsStore.delete(key); },
};

async function getLedgerFacts() {
  const indexRaw = await mockKvs.get(INDEX_KEY);
  if (
    !indexRaw ||
    typeof indexRaw !== 'object' ||
    !Array.isArray(indexRaw.fact_ids)
  ) {
    return { facts: [], count: 0 };
  }

  const ids = indexRaw.fact_ids.filter((id) => typeof id === 'string');
  const stored = await Promise.all(
    ids.map(async (id) => ({ id, fact: await mockKvs.get(factKey(id)) })),
  );

  const facts = stored
    .filter((entry) => entry.fact && typeof entry.fact === 'object')
    .map((entry) => entry.fact);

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

async function getStoredRunSummary() {
  const runRaw = await mockKvs.get(LAST_RUN_KEY);
  if (!isStoredRun(runRaw)) {
    return null;
  }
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

async function getIncidentContextLogic(payload) {
  const { incidentId } = payload.inputs || {};
  if (typeof incidentId !== 'string' || incidentId.trim().length === 0) {
    return {
      status: 'ERROR',
      message: 'incidentId is required and must be a non-empty string',
    };
  }

  if (incidentId.trim().toLowerCase() !== 'active') {
    return { status: 'ERROR', message: 'Use the active workspace ledger.' };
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
    source: 'ledger+runStore',
    synthetic: ledger.facts.some((f) => f.synthetic),
    contains_imported: ledger.facts.some((f) => !f.synthetic),
    scope: 'active_workspace_ledger',
  };
}

async function findSimilarIncidentsLogic(payload) {
  const { cluster, service } = payload.inputs || {};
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
    ground_truth_type: scenario.ground_truth.abstain === true ? 'abstain' : 'cause_fact_ids',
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
}

// ============================================================
// Test helpers
// ============================================================

function buildFact(overrides = {}) {
  return createFact({
    fact_id: overrides.fact_id || 'fact_test_001',
    fact_type: overrides.fact_type || 'deploy',
    source_system: overrides.source_system || 'bitbucket',
    source_ref: overrides.source_ref || 'commit:abc123',
    observed_at: overrides.observed_at || new Date().toISOString(),
    service_scope: overrides.service_scope || ['checkout-service'],
    summary: overrides.summary || 'Test fact',
    weight: overrides.weight ?? 0.8,
    cluster: overrides.cluster || 'change-test',
    environment: overrides.environment || 'test-prod',
  });
}

function buildStoredRun(overrides = {}) {
  return createStoredRun({
    hypotheses: overrides.hypotheses || [
      {
        hypothesis_id: 'hyp_001',
        summary: 'Test hypothesis',
        confidence: 0.85,
        insufficient_evidence: false,
        causal_cluster_count: 1,
        citations: [
          { fact_id: 'fact_test_001', stance: 'supports', role: 'causal' },
        ],
        rank: 1,
      },
    ],
    source: overrides.source || 'llm',
    model: overrides.model || 'claude',
    fallback_used: overrides.fallback_used ?? false,
    fallback_reason: overrides.fallback_reason ?? null,
    created_at: overrides.created_at || new Date().toISOString(),
  });
}

// ============================================================
// Tests
// ============================================================

describe('getIncidentContext logic', () => {
  beforeEach(() => {
    resetMockKvs();
  });

  it('returns ERROR when incidentId is missing', async () => {
    const result = await getIncidentContextLogic({ inputs: {} });
    assert.equal(result.status, 'ERROR');
    assert.match(result.message, /incidentId is required/);
  });

  it('returns ERROR when incidentId is empty string', async () => {
    const result = await getIncidentContextLogic({ inputs: { incidentId: '' } });
    assert.equal(result.status, 'ERROR');
    assert.match(result.message, /incidentId is required/);
  });

  it('returns SUCCESS with empty ledger and no stored run', async () => {
    const result = await getIncidentContextLogic({ inputs: { incidentId: 'active' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.incident_id, 'active');
    assert.deepEqual(result.ledger, []);
    assert.equal(result.ledger_count, 0);
    assert.equal(result.stored_run, null);
    assert.equal(result.source, 'ledger+runStore');
    assert.equal(result.synthetic, false);
  });

  it('returns SUCCESS with ledger facts and no stored run', async () => {
    const fact = buildFact({ fact_id: 'fact_001' });
    mockKvsStore.set(INDEX_KEY, { fact_ids: ['fact_001'], version: 1 });
    mockKvsStore.set(factKey('fact_001'), fact);

    const result = await getIncidentContextLogic({ inputs: { incidentId: 'active' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.incident_id, 'active');
    assert.equal(result.ledger_count, 1);
    assert.equal(result.ledger.length, 1);
    assert.equal(result.ledger[0].fact_id, 'fact_001');
    assert.equal(result.ledger[0].summary, 'Test fact');
    assert.equal(result.stored_run, null);
    assert.equal(result.synthetic, false);
  });

  it('returns SUCCESS with ledger facts and stored run summary', async () => {
    const fact = buildFact({ fact_id: 'fact_001' });
    const run = buildStoredRun();
    mockKvsStore.set(INDEX_KEY, { fact_ids: ['fact_001'], version: 1 });
    mockKvsStore.set(factKey('fact_001'), fact);
    mockKvsStore.set(LAST_RUN_KEY, run);

    const result = await getIncidentContextLogic({ inputs: { incidentId: 'active' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.ledger_count, 1);
    assert.ok(result.stored_run);
    assert.equal(result.stored_run.version, 1);
    assert.equal(result.stored_run.source, 'llm');
    assert.equal(result.stored_run.model, 'claude');
    assert.equal(result.stored_run.hypothesis_count, 1);
    assert.ok(result.stored_run.top_hypothesis);
    assert.equal(result.stored_run.top_hypothesis.hypothesis_id, 'hyp_001');
    assert.equal(result.stored_run.top_hypothesis.confidence, 0.85);
    assert.deepEqual(result.stored_run.top_hypothesis.citations, [
      { fact_id: 'fact_test_001', stance: 'supports', role: 'causal' },
    ]);
    assert.equal(result.synthetic, false);
  });

  it('omits internal storage keys from ledger output', async () => {
    const fact = buildFact({ fact_id: 'fact_001' });
    mockKvsStore.set(INDEX_KEY, { fact_ids: ['fact_001'], version: 1 });
    mockKvsStore.set(factKey('fact_001'), fact);

    const result = await getIncidentContextLogic({ inputs: { incidentId: 'active' } });
    const outputStr = JSON.stringify(result);
    assert.ok(!outputStr.includes('sentinel:fact:'));
    assert.ok(!outputStr.includes('sentinel:index'));
    assert.ok(!outputStr.includes('sentinel:last_run'));
  });
});

describe('findSimilarIncidents logic', () => {
  beforeEach(() => {
    resetMockKvs();
  });

  it('returns SUCCESS with all scenarios when no filters', async () => {
    const result = await findSimilarIncidentsLogic({ inputs: {} });
    assert.equal(result.status, 'SUCCESS');
    assert.ok(result.count >= 5);
    assert.equal(result.scenarios.length, result.count);
    assert.equal(result.source, 'benchmarkFixtures');
    assert.equal(result.synthetic, true);
    assert.ok(result.filter);
  });

  it('returns SUCCESS with filtered scenarios by cluster', async () => {
    const result = await findSimilarIncidentsLogic({ inputs: { cluster: 'bench-clear-change' } });
    assert.equal(result.status, 'SUCCESS');
    assert.ok(result.count >= 1);
    for (const scenario of result.scenarios) {
      assert.ok(scenario.clusters.includes('bench-clear-change'));
    }
    assert.equal(result.filter.cluster, 'bench-clear-change');
  });

  it('returns SUCCESS with filtered scenarios by service', async () => {
    const result = await findSimilarIncidentsLogic({ inputs: { service: 'payments-service' } });
    assert.equal(result.status, 'SUCCESS');
    assert.ok(result.count >= 1);
    for (const scenario of result.scenarios) {
      assert.ok(scenario.services.includes('payments-service'));
    }
    assert.equal(result.filter.service, 'payments-service');
  });

  it('returns SUCCESS with combined cluster and service filters', async () => {
    const result = await findSimilarIncidentsLogic({
      inputs: { cluster: 'bench-decoy-change', service: 'checkout-service' },
    });
    assert.equal(result.status, 'SUCCESS');
    for (const scenario of result.scenarios) {
      assert.ok(scenario.clusters.includes('bench-decoy-change'));
      assert.ok(scenario.services.includes('checkout-service'));
    }
  });

  it('returns empty array when filter matches nothing', async () => {
    const result = await findSimilarIncidentsLogic({ inputs: { cluster: 'nonexistent-cluster' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.count, 0);
    assert.deepEqual(result.scenarios, []);
  });

  it('includes ground_truth_type without exposing fact IDs', async () => {
    const result = await findSimilarIncidentsLogic({ inputs: {} });
    for (const scenario of result.scenarios) {
      assert.ok(['abstain', 'cause_fact_ids'].includes(scenario.ground_truth_type));
      assert.ok(!('ground_truth' in scenario));
      assert.ok(!('cause_fact_ids' in scenario));
    }
  });

  it('explicitly labels all results as synthetic', async () => {
    const result = await findSimilarIncidentsLogic({ inputs: {} });
    for (const scenario of result.scenarios) {
      assert.equal(scenario.synthetic, true);
    }
    assert.equal(result.synthetic, true);
    assert.equal(result.scenarios[0]?.label, 'synthetic scenarios authored by the developer');
  });

  it('includes clusters and services arrays in each scenario summary', async () => {
    const result = await findSimilarIncidentsLogic({ inputs: {} });
    for (const scenario of result.scenarios) {
      assert.ok(Array.isArray(scenario.clusters));
      assert.ok(Array.isArray(scenario.services));
      assert.ok(scenario.clusters.length > 0);
      assert.ok(scenario.services.length > 0);
    }
  });
});