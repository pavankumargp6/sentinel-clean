/**
 * Deterministic demo-fixture hypotheses.
 *
 * There is no network call here. The three hypotheses are fixed so the seeded
 * demo scenario, scoring pipeline, and hallucination guard can be tested and
 * demonstrated repeatably. The deterministic engine in
 * `src/deterministicHypotheses.js` uses these for the demo fixture and derives
 * cluster-grounded hypotheses from ledger facts for every other case.
 *
 * The citations deliberately use the same conventions as a grounded
 * generator: the alert is context, a decoy deploy is cited as a contradiction
 * where it weakens a hypothesis, and irrelevant facts are omitted. The third
 * hypothesis deliberately cites a nonexistent fact ID so the hallucination
 * guard is observable in the demo.
 *
 * @typedef {import('./ledger.js').Fact} Fact
 *
 * @param {Fact[]} filteredFacts - Facts that survived the Causal Inversion
 *   Guard. The demo fixture accepts this context to mirror the generation
 *   boundary, but its output is deliberately fixed so tests stay deterministic.
 * @returns {{
 *   hypothesis_id: string,
 *   summary: string,
 *   citations: {
 *     hypothesis_id: string,
 *     fact_id: string,
 *     stance: 'supports'|'contradicts',
 *   }[],
 * }[]} Exactly three seeded demo hypotheses.
 */
export function generateDemoHypotheses(filteredFacts) {
  if (!Array.isArray(filteredFacts)) {
    throw new TypeError(
      'generateDemoHypotheses expects an array of filtered facts.',
    );
  }

  return [
    {
      hypothesis_id: 'hypothesis_checkout_v2140',
      summary:
        'The checkout-service v2.14.0 deploy added synchronous tax calculation and caused the checkout latency.',
      citations: [
        {
          hypothesis_id: 'hypothesis_checkout_v2140',
          fact_id: 'fact_deploy_root_001',
          stance: 'supports',
        },
        {
          hypothesis_id: 'hypothesis_checkout_v2140',
          fact_id: 'fact_jira_change_001',
          stance: 'supports',
        },
        {
          hypothesis_id: 'hypothesis_checkout_v2140',
          fact_id: 'fact_deploy_decoy_001',
          stance: 'contradicts',
        },
        {
          hypothesis_id: 'hypothesis_checkout_v2140',
          fact_id: 'fact_alert_001',
          stance: 'supports',
        },
      ],
    },
    {
      hypothesis_id: 'hypothesis_search_v521',
      summary:
        'The search-service v5.2.1 deploy in search-prod caused the checkout latency.',
      citations: [
        {
          hypothesis_id: 'hypothesis_search_v521',
          fact_id: 'fact_deploy_decoy_001',
          stance: 'supports',
        },
        {
          hypothesis_id: 'hypothesis_search_v521',
          fact_id: 'fact_deploy_root_001',
          stance: 'contradicts',
        },
        {
          hypothesis_id: 'hypothesis_search_v521',
          fact_id: 'fact_alert_001',
          stance: 'supports',
        },
      ],
    },
    {
      hypothesis_id: 'hypothesis_unrecorded_migration',
      summary:
        'An unrecorded database migration caused the checkout latency.',
      citations: [
        {
          hypothesis_id: 'hypothesis_unrecorded_migration',
          fact_id: 'fact_does_not_exist_999',
          stance: 'supports',
        },
        {
          hypothesis_id: 'hypothesis_unrecorded_migration',
          fact_id: 'fact_alert_001',
          stance: 'supports',
        },
      ],
    },
  ];
}
