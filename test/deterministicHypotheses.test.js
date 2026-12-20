import test from 'node:test';
import assert from 'node:assert/strict';

import { buildBenchmarkScenarios, buildDemoScenario } from '../src/fixtures.js';
import { applyCausalInversionGuard } from '../src/scoring.js';
import { createFact } from '../src/ledger.js';
import { runBenchmark } from '../src/benchmark.js';
import {
  DETERMINISTIC_MODEL_ID,
  DETERMINISTIC_SOURCE,
  generateDeterministicHypotheses,
} from '../src/deterministicHypotheses.js';

const FIXED_NOW = 1760000000000;

test('the seeded demo fixture keeps its three fixed hypotheses', () => {
  const facts = buildDemoScenario(FIXED_NOW);
  const generated = generateDeterministicHypotheses(
    applyCausalInversionGuard(facts),
    facts
      .filter((fact) => fact.fact_type === 'remediation_action')
      .map((fact) => fact.fact_id),
  );

  assert.equal(generated.source, DETERMINISTIC_SOURCE);
  assert.equal(generated.model, DETERMINISTIC_MODEL_ID);
  assert.equal(generated.fallback_used, false);
  assert.equal(generated.fallback_reason, null);
  assert.deepEqual(
    generated.hypotheses.map((hypothesis) => hypothesis.hypothesis_id),
    [
      'hypothesis_checkout_v2140',
      'hypothesis_search_v521',
      'hypothesis_unrecorded_migration',
    ],
  );
  assert.ok(
    generated.hypotheses[2].citations.some(
      (citation) => citation.fact_id === 'fact_does_not_exist_999',
    ),
    'the hallucination guard demonstration stays visible in the demo',
  );
});

test('all five benchmark scenarios pass with the production deterministic generator', async () => {
  const result = await runBenchmark({
    scenarios: buildBenchmarkScenarios(FIXED_NOW),
    generate: (scenario) =>
      generateDeterministicHypotheses(
        applyCausalInversionGuard(scenario.facts),
      ),
  });

  assert.equal(result.metrics.passed_count, 5);
  assert.equal(result.metrics.evaluated_scenario_count, 5);
  assert.equal(result.metrics.top1_accuracy, 1);
  assert.equal(result.metrics.top3_accuracy, 1);
  assert.equal(result.metrics.abstention_correctness, 1);
  assert.ok(
    result.results.every(
      (scenarioResult) =>
        scenarioResult.source === 'deterministic' &&
        scenarioResult.evaluated === true,
    ),
  );

  const weak = result.results.find(
    (scenarioResult) => scenarioResult.scenario_id === 'bench_weak',
  );
  assert.equal(weak.abstained, true);
  assert.equal(weak.predicted_label, 'abstain');
});

test('imported facts alongside the demo fixture switch to cluster-derived hypotheses', () => {
  const demo = buildDemoScenario(FIXED_NOW);
  const imported = createFact({
    fact_id: 'import_override_deploy',
    fact_type: 'deploy',
    source_system: 'jira',
    source_ref: 'OPS-900',
    observed_at: '2026-12-20T10:00:00.000Z',
    service_scope: ['checkout-service'],
    summary: 'checkout-service v2.15.0 deployed a synchronous retry loop.',
    weight: 0.99,
    cluster: 'imported-change-checkout-v2.15.0',
    environment: 'checkout-prod',
  });
  const facts = [...demo, imported];
  const generated = generateDeterministicHypotheses(
    applyCausalInversionGuard(facts),
  );

  assert.equal(generated.hypotheses.length, 3);
  assert.notEqual(
    generated.hypotheses[0].hypothesis_id,
    'hypothesis_checkout_v2140',
  );
  assert.match(generated.hypotheses[0].hypothesis_id, /imported_change/);
  assert.ok(
    generated.hypotheses[0].citations.some(
      (citation) => citation.fact_id === imported.fact_id,
    ),
  );
});

test('imported ledger facts produce cluster-grounded hypotheses without remediation causes', () => {
  const facts = [
    createFact({
      fact_id: 'import_alert',
      fact_type: 'alert',
      source_system: 'pagerduty',
      source_ref: 'PD-100',
      observed_at: '2026-12-20T10:00:00.000Z',
      service_scope: ['billing-service'],
      summary: 'Billing latency alert fired in billing-prod.',
      weight: 0.9,
      cluster: 'billing-symptom',
      environment: 'billing-prod',
    }),
    createFact({
      fact_id: 'import_strong_deploy',
      fact_type: 'deploy',
      source_system: 'bitbucket',
      source_ref: 'commit:strong',
      observed_at: '2026-12-20T09:40:00.000Z',
      service_scope: ['billing-service'],
      summary: 'billing-service v8.1 deployed a new invoice retry loop.',
      weight: 0.85,
      cluster: 'billing-change',
      environment: 'billing-prod',
    }),
    createFact({
      fact_id: 'import_weak_ticket',
      fact_type: 'jira_issue',
      source_system: 'jira',
      source_ref: 'OPS-10',
      observed_at: '2026-12-20T08:00:00.000Z',
      service_scope: ['billing-service'],
      summary: 'Approved billing-service v8.1 rollout.',
      weight: 0.7,
      cluster: 'billing-change',
      environment: 'billing-prod',
    }),
    createFact({
      fact_id: 'import_unrelated',
      fact_type: 'deploy',
      source_system: 'bitbucket',
      source_ref: 'commit:unrelated',
      observed_at: '2026-12-20T09:55:00.000Z',
      service_scope: ['search-service'],
      summary: 'search-service v2.0 deployed to search-prod.',
      weight: 0.2,
      cluster: 'search-change',
      environment: 'search-prod',
    }),
    createFact({
      fact_id: 'import_rollback',
      fact_type: 'remediation_action',
      source_system: 'sentinel',
      source_ref: 'action:rollback',
      observed_at: '2026-12-20T09:58:00.000Z',
      service_scope: ['billing-service'],
      summary: 'Recorded response: rolled back billing-service.',
      weight: 0.99,
      cluster: 'billing-action',
      environment: 'billing-prod',
    }),
  ];

  const generated = generateDeterministicHypotheses(facts);
  assert.equal(generated.hypotheses.length, 2);
  assert.match(generated.hypotheses[0].hypothesis_id, /billing_change/);
  assert.match(generated.hypotheses[0].summary, /billing-service v8\.1/);
  assert.ok(
    generated.hypotheses[0].citations.some(
      (citation) => citation.fact_id === 'import_strong_deploy',
    ),
  );
  assert.ok(
    generated.hypotheses[0].citations.some(
      (citation) => citation.fact_id === 'import_weak_ticket',
    ),
  );
  assert.ok(
    generated.hypotheses[0].citations.some(
      (citation) => citation.fact_id === 'import_alert',
    ),
  );
  assert.ok(
    generated.hypotheses.every(
      (hypothesis) =>
        !hypothesis.citations.some(
          (citation) => citation.fact_id === 'import_rollback',
        ),
    ),
    'remediation actions must never be proposed or cited as causes',
  );
});

test('blocked fact IDs and ledgers without causal facts are handled deterministically', () => {
  const alertOnly = [
    createFact({
      fact_id: 'only_alert',
      fact_type: 'alert',
      source_system: 'pagerduty',
      source_ref: 'PD-ONLY',
      observed_at: '2026-12-20T10:00:00.000Z',
      service_scope: ['checkout-service'],
      summary: 'Latency alert.',
      weight: 0.9,
      cluster: 'only-symptom',
      environment: 'checkout-prod',
    }),
  ];

  const noCausal = generateDeterministicHypotheses(alertOnly);
  assert.equal(noCausal.hypotheses.length, 1);
  assert.equal(
    noCausal.hypotheses[0].hypothesis_id,
    'hypothesis_insufficient_evidence',
  );
  assert.equal(noCausal.hypotheses[0].citations.length, 0);

  const facts = [
    createFact({
      fact_id: 'blocked_fact',
      fact_type: 'deploy',
      source_system: 'bitbucket',
      source_ref: 'commit:blocked',
      observed_at: '2026-12-20T09:40:00.000Z',
      service_scope: ['checkout-service'],
      summary: 'Blocked evidence.',
      weight: 0.9,
      cluster: 'blocked-change',
      environment: 'checkout-prod',
    }),
  ];
  const blocked = generateDeterministicHypotheses(facts, ['blocked_fact']);
  assert.equal(
    blocked.hypotheses[0].hypothesis_id,
    'hypothesis_insufficient_evidence',
  );
});

test('the deterministic generator has no Forge LLM or network dependency', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(
    new URL('../src/deterministicHypotheses.js', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /@forge\/llm|fetch\(|https?:\/\//);
});
