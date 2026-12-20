/**
 * Sentinel deterministic hypothesis generator.
 *
 * This module is the only hypothesis generator used in production. It makes no
 * network calls, imports no LLM SDK, and never consumes Forge LLM credits
 * (Forge LLM has no free usage allowance, so any model call would be billable).
 *
 * For the seeded demo fixture it returns the three fixed demo hypotheses from
 * `demoHypotheses.js` so the documented demo output stays stable. For any other ledger
 * (including the synthetic benchmark scenarios) it derives candidates from the
 * ledger itself: causal facts are grouped by evidence cluster, the strongest
 * cluster is ranked first, and up to three cluster-grounded hypotheses are
 * emitted with supporting citations plus alert context.
 *
 * Remediation actions are response actions, never causes, so they are excluded
 * from both candidates and citations.
 */
import { NON_CAUSAL_FACT_TYPES } from './scoring.js';
import { generateDemoHypotheses } from './demoHypotheses.js';

export const DETERMINISTIC_SOURCE = 'deterministic';
export const DETERMINISTIC_MODEL_ID = 'deterministic-rules-v1';
export const MAX_DETERMINISTIC_HYPOTHESES = 3;

const DEMO_FIXTURE_FACT_IDS = Object.freeze([
  'fact_alert_001',
  'fact_deploy_root_001',
  'fact_deploy_decoy_001',
  'fact_jira_change_001',
  'fact_runbook_step_001',
]);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clampWeight(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : 0;
}

function clusterKey(fact) {
  if (typeof fact.cluster === 'string' && fact.cluster.trim().length > 0) {
    return fact.cluster.trim();
  }
  return `__fact__:${fact.fact_id}`;
}

function slug(value) {
  const cleaned = String(value)
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : 'candidate';
}

function summaryFor(cluster, representative) {
  const factSummary =
    typeof representative.summary === 'string' &&
    representative.summary.trim().length > 0
      ? representative.summary.trim()
      : `Evidence from ${representative.fact_type} ${representative.fact_id}.`;
  const text = `Root-cause candidate from evidence cluster "${cluster}": ${factSummary}`;
  return text.length > 280 ? `${text.slice(0, 277)}...` : text;
}

function isDemoFixture(facts) {
  const ids = new Set(
    facts
      .filter((fact) => isObject(fact) && typeof fact.fact_id === 'string')
      .map((fact) => fact.fact_id),
  );
  if (!DEMO_FIXTURE_FACT_IDS.every((id) => ids.has(id))) {
    return false;
  }
  // The seeded demo fixture is the only ledger that should use the fixed demo
  // hypotheses. Once a real Jira or Confluence fact is imported alongside the
  // demo facts, fall through to cluster-derived hypotheses so the new evidence
  // can influence the result.
  return Array.from(ids).every(
    (id) =>
      DEMO_FIXTURE_FACT_IDS.includes(id) || id === 'fact_remediation_001',
  );
}

function resultFor(hypotheses) {
  return {
    hypotheses,
    source: DETERMINISTIC_SOURCE,
    model: DETERMINISTIC_MODEL_ID,
    fallback_used: false,
    fallback_reason: null,
  };
}

/**
 * Generates grounded candidate hypotheses deterministically.
 *
 * @param {import('./ledger.js').Fact[]} filteredFacts - Facts that survived the
 *   Causal Inversion Guard. Remediation actions are also filtered here so a
 *   caller cannot accidentally pass one through.
 * @param {string[]} [blockedFactIds] - Fact IDs that must never be cited.
 * @returns {{
 *   hypotheses: {
 *     hypothesis_id: string,
 *     summary: string,
 *     citations: {
 *       hypothesis_id: string,
 *       fact_id: string,
 *       stance: 'supports'|'contradicts',
 *     }[],
 *   }[],
 *   source: 'deterministic',
 *   model: string,
 *   fallback_used: false,
 *   fallback_reason: null,
 * }}
 */
export function generateDeterministicHypotheses(
  filteredFacts,
  blockedFactIds = [],
) {
  if (!Array.isArray(filteredFacts)) {
    throw new TypeError(
      'generateDeterministicHypotheses expects an array of filtered facts.',
    );
  }
  if (!Array.isArray(blockedFactIds)) {
    throw new TypeError(
      'generateDeterministicHypotheses expects blockedFactIds to be an array when provided.',
    );
  }

  if (isDemoFixture(filteredFacts)) {
    return resultFor(generateDemoHypotheses(filteredFacts));
  }

  const blocked = new Set(
    blockedFactIds.filter((factId) => typeof factId === 'string'),
  );
  const seenFactIds = new Set();
  const causalFacts = [];
  const alertContext = [];

  for (const fact of filteredFacts) {
    if (
      !isObject(fact) ||
      typeof fact.fact_id !== 'string' ||
      fact.fact_id.length === 0 ||
      seenFactIds.has(fact.fact_id) ||
      blocked.has(fact.fact_id)
    ) {
      continue;
    }
    seenFactIds.add(fact.fact_id);

    if (fact.fact_type === 'remediation_action') {
      continue;
    }
    if (NON_CAUSAL_FACT_TYPES.includes(fact.fact_type)) {
      alertContext.push(fact.fact_id);
      continue;
    }
    causalFacts.push(fact);
  }

  if (causalFacts.length === 0) {
    return resultFor([
      {
        hypothesis_id: 'hypothesis_insufficient_evidence',
        summary:
          'Insufficient evidence: no causal facts are available in the ledger.',
        citations: [],
      },
    ]);
  }

  const clusters = new Map();
  for (const fact of causalFacts) {
    const key = clusterKey(fact);
    if (!clusters.has(key)) {
      clusters.set(key, []);
    }
    clusters.get(key).push(fact);
  }

  const candidates = Array.from(clusters.entries())
    .map(([cluster, facts]) => {
      let representative = facts[0];
      let representativeWeight = clampWeight(representative.weight);
      for (const fact of facts.slice(1)) {
        const weight = clampWeight(fact.weight);
        if (weight > representativeWeight) {
          representative = fact;
          representativeWeight = weight;
        }
      }
      return { cluster, facts, representative, weight: representativeWeight };
    })
    .sort(
      (left, right) =>
        right.weight - left.weight ||
        left.cluster.localeCompare(right.cluster),
    )
    .slice(0, MAX_DETERMINISTIC_HYPOTHESES);

  const citationsContext = alertContext.slice(0, 3);
  const hypotheses = candidates.map((candidate, index) => {
    const hypothesisId = `hypothesis_${slug(candidate.cluster)}_${index + 1}`;
    const citations = candidate.facts.map((fact) => ({
      hypothesis_id: hypothesisId,
      fact_id: fact.fact_id,
      stance: 'supports',
    }));
    for (const factId of citationsContext) {
      citations.push({
        hypothesis_id: hypothesisId,
        fact_id: factId,
        stance: 'supports',
      });
    }
    return {
      hypothesis_id: hypothesisId,
      summary: summaryFor(candidate.cluster, candidate.representative),
      citations,
    };
  });

  return resultFor(hypotheses);
}
