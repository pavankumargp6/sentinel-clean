/**
 * End-to-end resolver runtime tests.
 *
 * Unlike the other test files, this imports the real `src/index.js` resolver
 * and drives it through the exact `@forge/resolver` callback envelope and
 * mocked Forge fetch bridge. It guards against issues that duplicated pure
 * logic tests cannot catch, such as payload wrapper mismatches and invalid
 * `requestConfluence` route arguments.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BENCHMARK_LABEL,
  summarizeBenchmarkResults,
} from '../src/benchmark.js';

// ---------------------------------------------------------------------------
// In-memory Forge runtime + fetch bridge
// ---------------------------------------------------------------------------

const kvStore = new Map();
const fetchCalls = [];

let jiraIssues = [];
let confluencePage = null;
let confluenceSpace = null;
let nextCreatedPage = null;
let graphMode = 'success';

function jsonResponse(body, status = 200) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function emptyResponse(status = 200) {
  return new Response('', { status });
}

function readKvsBody(init) {
  return init && init.body ? JSON.parse(init.body) : {};
}

async function handleKvsFetch(path, init) {
  const body = readKvsBody(init);

  if (path === '/api/v1/get') {
    if (!kvStore.has(body.key)) {
      return jsonResponse(
        { code: 'KEY_NOT_FOUND', message: 'Key not found' },
        404,
      );
    }
    return jsonResponse({ key: body.key, value: kvStore.get(body.key) });
  }

  if (path === '/api/v1/set') {
    const policy = body.options?.keyPolicy;
    if (policy === 'FAIL_IF_EXISTS' && kvStore.has(body.key)) {
      return jsonResponse(
        { code: 'KEY_EXISTS', message: 'Key already exists' },
        409,
      );
    }
    kvStore.set(body.key, body.value);
    return emptyResponse();
  }

  if (path === '/api/v1/delete') {
    if (!kvStore.has(body.key)) {
      return jsonResponse(
        { code: 'KEY_NOT_FOUND', message: 'Key not found' },
        404,
      );
    }
    kvStore.delete(body.key);
    return emptyResponse();
  }

  if (path === '/api/v1/query') {
    let keys = Array.from(kvStore.keys()).sort();
    for (const condition of body.where || []) {
      if (
        condition.property === 'key' &&
        condition.condition === 'BEGINS_WITH' &&
        Array.isArray(condition.values)
      ) {
        const prefix = String(condition.values[0]);
        keys = keys.filter((key) => key.startsWith(prefix));
      }
    }

    const start = body.after ? Number(body.after) : 0;
    const limit = Number.isFinite(body.limit) ? body.limit : keys.length;
    const slice = keys.slice(start, start + limit);
    const cursor =
      start + limit < keys.length ? String(start + limit) : null;
    return jsonResponse({
      data: slice.map((key) => ({ key, value: kvStore.get(key) })),
      cursor,
    });
  }

  throw new Error(`Unsupported mocked KVS path: ${path}`);
}

async function handleProductFetch(requestInfo, path, init = {}) {
  const remote = requestInfo.remote;
  const method = (init.method || 'GET').toUpperCase();

  if (remote === 'jira' && path === '/rest/api/3/issue/OPS-42?fields=summary,issuelinks,parent,subtasks') {
    return jsonResponse({ id: '10420', key: 'OPS-42', fields: { summary: 'Checkout incident', issuelinks: [
      { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { id: '10419', key: 'OPS-41', fields: { summary: 'Database change', status: { name: 'Open' } } } },
    ] } });
  }
  if (remote === 'stargate' && path === '/graphql/twg') {
    const body = readKvsBody(init);
    if (graphMode === 'http-error') return jsonResponse({}, 403);
    if (graphMode === 'graphql-error') return jsonResponse({ errors: [{ message: 'Scope missing' }] });
    if (graphMode.startsWith('fallback')) {
      if (body.query.includes('jiraWorkItemHierarchy')) return jsonResponse({ errors: [{ message: 'An operation is not implemented: In evaluation not implemented yet' }] });
      if (graphMode === 'fallback-error') return jsonResponse({ errors: [{ message: 'Unavailable' }] });
      assert.match(body.query, /query sentinel_directWorkContext/);
      return jsonResponse({ data: {
        item0: { id: body.variables.id0, key: 'OPS-42', summary: 'Graph incident', status: { name: 'Open' } },
        item1: { id: body.variables.id1, key: 'OPS-41', summary: 'Graph database change', status: { name: 'In Progress' } },
      } });
    }
    if (body.query === 'query { __typename }') return jsonResponse({ data: { __typename: 'Query' } });
    const connection = (edges, hasNextPage = false) => ({ edges, pageInfo: { hasNextPage } });
    const node = (id, key, summary) => ({ node: { id, key, summary, status: { name: 'Open' } } });
    return jsonResponse({ data: {
      upstream: connection([node('upstream-ari', 'OPS-41', 'Database change')]),
      downstream: connection([node('downstream-ari', 'OPS-43', 'Checkout dashboard')], true),
      linked: connection([]),
    } });
  }
  if (remote === 'jira' && path === '/rest/api/3/search/jql') {
    if (method !== 'POST') {
      return jsonResponse({ error: 'method not allowed' }, 405);
    }
    return jsonResponse({ issues: jiraIssues });
  }

  if (remote === 'confluence') {
    if (path === '/wiki/api/v2/spaces?keys=OPS' && method === 'GET') {
      return jsonResponse({ results: confluenceSpace ? [confluenceSpace] : [] });
    }
    if (path === '/wiki/api/v2/pages/12345?body-format=storage') {
      if (!confluencePage) {
        return jsonResponse({ message: 'not found' }, 404);
      }
      return jsonResponse(confluencePage);
    }
    if (path === '/wiki/api/v2/pages' && method === 'POST') {
      const body = readKvsBody(init);
      const page = nextCreatedPage
        ? { ...nextCreatedPage, title: body.title }
        : { id: '9000', title: body.title };
      return jsonResponse(page, 200);
    }
  }

  throw new Error(
    `Unsupported mocked product request: ${remote} ${method} ${path}`,
  );
}

globalThis.__forge_runtime__ = {
  appContext: {
    appId: 'test-app',
    appVersion: '1.0.0',
    environmentId: 'test-env',
    environmentType: 'DEVELOPMENT',
    invocationId: 'test-invocation',
    installationId: 'test-installation',
    functionKey: 'resolver',
    moduleType: 'jira:globalPage',
    moduleKey: 'sentinel-clean-global-page',
    permissions: { scopes: [], external: {} },
  },
  lambdaContext: { getRemainingTimeInMillis: () => 25000 },
  tracing: { traceId: 'trace-id', spanId: 'span-id' },
  metrics: {
    counter: () => ({ incr() {}, incrBy() {}, decr() {} }),
    timing: () => ({ measure: () => ({ stop() {} }) }),
    gauge: { set() {} },
  },
};

globalThis.__forge_fetch__ = async (requestInfo, path, init = {}) => {
  fetchCalls.push({
    type: requestInfo?.type,
    provider: requestInfo?.provider,
    remote: requestInfo?.remote,
    path,
    method: (init.method || 'GET').toUpperCase(),
    body: init.body,
  });

  if (requestInfo?.type === 'kvs') {
    return handleKvsFetch(path, init);
  }
  if (requestInfo?.type === 'fpp') {
    return handleProductFetch(requestInfo, path, init);
  }
  // Any attempt to reach a model endpoint is a test failure: Sentinel must
  // run entirely on deterministic rules and consume no Forge LLM credits.
  throw new Error(`Unsupported mocked fetch type: ${requestInfo?.type}`);
};

// Import the resolver only after the Forge runtime globals are installed.
const {
  handler,
  getIncidentContext: getIncidentContextAction,
  findSimilarIncidents: findSimilarIncidentsAction,
} = await import('../src/index.js');

const INSTALLATION = {
  ari: 'ari:cloud:ecosystem::installation/test',
};

async function invoke(
  functionKey,
  payload,
  { context = {}, accountId = 'account-123' } = {},
) {
  return handler(
    {
      call: { functionKey, payload, jobId: 'job-123' },
      context: { siteUrl: 'https://example.atlassian.net/wiki', ...context },
    },
    {
      principal: { accountId },
      installation: INSTALLATION,
    },
  );
}

function resetFixtures() {
  kvStore.clear();
  fetchCalls.length = 0;
  jiraIssues = [];
  confluencePage = null;
  confluenceSpace = null;
  nextCreatedPage = null;
}

test('Sentinel resolver handlers work through the real Forge callback envelope', async (t) => {
  resetFixtures();

  await t.test('Teamwork Graph probe parses the actual SDK response', async () => {
    const result = await invoke('testTwgRead');
    assert.deepEqual(result, { status: 'SUCCESS', data: { __typename: 'Query' } });
    const call = fetchCalls.find((entry) => entry.remote === 'stargate');
    assert.equal(call.provider, 'user');
    assert.equal(JSON.parse(call.body).query, 'query { __typename }');
  });

  await t.test('Teamwork Graph retrieves real directional context without writing KVS', async () => {
    const context = { cloudId: '11111111-2222-3333-4444-555555555555' };
    const snapshot = [...kvStore.entries()];
    const result = await invoke('getGraphDependencies', { issueKey: 'ops-42' }, { context });
    assert.equal(result.status, 'SUCCESS', result.message);
    assert.equal(result.source, 'teamwork_graph');
    assert.equal(result.count, 2);
    assert.equal(result.has_more, true);
    assert.equal(result.groups[0].items[0].key, 'OPS-41');
    assert.equal(result.groups[1].items[0].key, 'OPS-43');
    assert.equal(result.groups[2].items.length, 0);
    const call = fetchCalls.filter((entry) => entry.remote === 'stargate').at(-1);
    assert.equal(call.provider, 'user');
    const body = JSON.parse(call.body);
    assert.match(body.query, /jiraWorkItemHierarchy/);
    assert.equal(body.variables.workItemAri, 'ari:cloud:jira:11111111-2222-3333-4444-555555555555:issue/10420');
    assert.deepEqual([...kvStore.entries()], snapshot);
  });

  await t.test('Teamwork Graph rejects invalid input, HTTP failures and GraphQL errors', async () => {
    const context = { cloudId: '11111111-2222-3333-4444-555555555555' };
    const before = fetchCalls.length;
    assert.equal((await invoke('getGraphDependencies', { issueKey: 'not an issue' }, { context })).status, 'ERROR');
    assert.equal(fetchCalls.length, before);
    try {
      graphMode = 'http-error';
      const denied = await invoke('getGraphDependencies', { issueKey: 'OPS-42' }, { context });
      assert.equal(denied.status, 'ERROR');
      assert.match(denied.message, /403/);
      graphMode = 'graphql-error';
      const error = await invoke('getGraphDependencies', { issueKey: 'OPS-42' }, { context });
      assert.equal(error.status, 'ERROR');
      assert.match(error.message, /Scope missing/);
    } finally { graphMode = 'success'; }
  });

  await t.test('unsupported preview traversal falls back to Jira links with direct Graph metadata', async () => {
    const context = { cloudId: '11111111-2222-3333-4444-555555555555' };
    const snapshot = [...kvStore.entries()];
    try {
      graphMode = 'fallback-success';
      const result = await invoke('getGraphDependencies', { issueKey: 'OPS-42' }, { context });
      assert.equal(result.status, 'SUCCESS', result.message);
      assert.equal(result.source, 'jira_rest+teamwork_graph');
      assert.equal(result.graph_count, 2);
      assert.equal(result.groups[0].items[0].key, 'OPS-41');
      assert.equal(result.groups[0].items[0].context_source, 'teamwork_graph');
      assert.equal(result.groups[0].items[0].summary, 'Graph database change');
      graphMode = 'fallback-error';
      const fallback = await invoke('getGraphDependencies', { issueKey: 'OPS-42' }, { context });
      assert.equal(fallback.status, 'SUCCESS', fallback.message);
      assert.equal(fallback.source, 'jira_rest');
      assert.equal(fallback.graph_count, 0);
      assert.equal(fallback.groups[0].items[0].context_source, 'jira_rest');
      assert.deepEqual([...kvStore.entries()], snapshot);
    } finally { graphMode = 'success'; }
  });

  await t.test('loadDemoScenario writes facts and getLedger reads them back', async () => {
    const load = await invoke('loadDemoScenario');
    assert.equal(load.status, 'SUCCESS');
    assert.equal(load.count, 6);
    assert.equal(load.fact_ids.length, 6);
    assert.equal(load.swept_orphans, 0);

    // The UI handler calls getLedger immediately after loadDemoScenario.
    const ledger = await invoke('getLedger');
    assert.equal(ledger.status, 'SUCCESS');
    assert.equal(ledger.count, 6);
    assert.equal(ledger.facts.length, 6);
    assert.deepEqual(
      ledger.facts.map((fact) => fact.fact_id).sort(),
      [...load.fact_ids].sort(),
    );
    assert.equal(ledger.missing_count, 0);

    const counts = await invoke('getFactSourceCounts');
    assert.equal(counts.status, 'SUCCESS');
    assert.deepEqual(
      { seeded: counts.seeded, imported: counts.imported, total: counts.total },
      { seeded: 6, imported: 0, total: 6 },
    );
  });

  await t.test('generateHypotheses uses deterministic rules and makes no model calls', async () => {

    const generated = await invoke('generateHypotheses');
    assert.equal(generated.status, 'SUCCESS');
    assert.equal(generated.source, 'deterministic');
    assert.equal(generated.model, 'deterministic-rules-v1');
    assert.equal(generated.fallback_used, false);
    assert.equal(generated.fallback_reason, null);
    assert.equal(generated.hypotheses.length, 3);
    assert.deepEqual(
      generated.hypotheses.map((hypothesis) => hypothesis.rank),
      [1, 2, 3],
    );
    assert.equal(
      generated.hypotheses[0].hypothesis_id,
      'hypothesis_checkout_v2140',
    );
    assert.ok(generated.hypotheses[0].confidence > 0.5);
    assert.ok(
      generated.hypotheses[0].citations.some(
        (citation) =>
          citation.fact_id === 'fact_deploy_root_001' &&
          citation.stance === 'supports',
      ),
    );
    assert.equal(
      fetchCalls.some((call) => call.type === 'llm'),
      false,
      'generateHypotheses must not call Forge LLM',
    );
  });

  await t.test('getProposal stores the proposal and getPostmortem reflects decisions', async () => {
    const proposalResult = await invoke('getProposal');
    assert.equal(proposalResult.status, 'SUCCESS');
    assert.equal(proposalResult.needs_run, false);
    assert.ok(proposalResult.proposal);
    assert.equal(proposalResult.source, 'deterministic');
    assert.equal(proposalResult.model, 'deterministic-rules-v1');
    assert.equal(proposalResult.fallback_used, false);
    assert.equal(
      proposalResult.proposal.hypothesis_id,
      proposalResult.top_hypothesis.hypothesis_id,
    );
    assert.equal(proposalResult.proposal.action, 'rollback');
    assert.equal(proposalResult.proposal.target, 'checkout-service');
    assert.ok(proposalResult.proposal.blast_radius.length > 0);
    assert.match(proposalResult.proposal.instructions, /checkout-service/i);

    const beforeDecision = await invoke('getPostmortem');
    assert.equal(beforeDecision.status, 'SUCCESS');
    assert.equal(beforeDecision.available, true);
    assert.match(beforeDecision.markdown, /Postmortem/i);
    assert.equal(beforeDecision.postmortem.decision_lineage.length, 0);

    const decision = await invoke('recordDecision', {
      proposal_id: proposalResult.proposal.proposal_id,
      decision: 'approve',
      note: 'Approved during runtime test',
    });
    assert.equal(decision.status, 'SUCCESS');
    assert.equal(decision.audit.decision, 'approve');
    assert.equal(decision.audit.decided_by, 'account-123');
    assert.equal(decision.audit.note, 'Approved during runtime test');
    assert.equal(
      decision.audit.proposal_id,
      proposalResult.proposal.proposal_id,
    );

    const auditLog = await invoke('getAuditLog');
    assert.equal(auditLog.status, 'SUCCESS');
    assert.equal(auditLog.count, 1);
    assert.equal(auditLog.audits[0].audit_id, decision.audit.audit_id);

    const afterDecision = await invoke('getPostmortem');
    assert.equal(afterDecision.status, 'SUCCESS');
    assert.equal(afterDecision.available, true);
    assert.equal(afterDecision.postmortem.decision_lineage.length, 1);
    assert.equal(
      afterDecision.postmortem.decision_lineage[0].decision,
      'approve',
    );
    assert.equal(
      afterDecision.postmortem.decision_lineage[0].note,
      'Approved during runtime test',
    );
    assert.match(afterDecision.markdown, /Approved during runtime test/);
  });

  await t.test('publishPostmortemToConfluence uses valid routes and page URLs', async () => {
    const postmortem = await invoke('getPostmortem');
    const markdown = postmortem.markdown;

    confluenceSpace = { id: '42', key: 'OPS', name: 'Operations' };
    nextCreatedPage = {
      id: '9001',
      title: 'Postmortem: 2026-12-18',
      _links: {
        base: 'https://example.atlassian.net/wiki',
        webui: '/spaces/OPS/pages/9001',
      },
    };

    const published = await invoke('publishPostmortemToConfluence', {
      spaceKey: 'OPS',
      title: 'Postmortem: 2026-12-18',
      postmortemMarkdown: markdown,
    });
    assert.equal(published.status, 'SUCCESS');
    assert.equal(published.pageId, '9001');
    assert.equal(published.pageTitle, 'Postmortem: 2026-12-18');
    assert.equal(published.spaceKey, 'OPS');
    assert.equal(
      published.pageUrl,
      'https://example.atlassian.net/wiki/spaces/OPS/pages/9001',
    );

    const createCall = fetchCalls.find(
      (call) =>
        call.type === 'fpp' &&
        call.remote === 'confluence' &&
        call.path === '/wiki/api/v2/pages' &&
        call.method === 'POST',
    );
    assert.ok(createCall);
    const createBody = JSON.parse(createCall.body);
    assert.equal(createBody.spaceId, '42');
    assert.equal(createBody.title, 'Postmortem: 2026-12-18');
    assert.equal(createBody.body.representation, 'storage');
    assert.match(createBody.body.value, /<p>/);

    // Without _links.base, fall back to the resolver context's siteUrl.
    nextCreatedPage = { id: '9002', title: 'Fallback' };
    const fallback = await invoke(
      'publishPostmortemToConfluence',
      {
        spaceKey: 'OPS',
        title: 'Fallback Postmortem',
        postmortemMarkdown: markdown,
      },
      { context: { siteUrl: 'https://tenant.atlassian.net' } },
    );
    assert.equal(fallback.status, 'SUCCESS');
    assert.equal(fallback.pageId, '9002');
    assert.equal(
      fallback.pageUrl,
      'https://tenant.atlassian.net/wiki/spaces/42/pages/9002',
    );

    // An absolute _links.webui is used verbatim.
    nextCreatedPage = {
      id: '9003',
      title: 'Absolute',
      _links: { webui: 'https://docs.example.com/pages/9003' },
    };
    const absolute = await invoke('publishPostmortemToConfluence', {
      spaceKey: 'OPS',
      title: 'Absolute Postmortem',
      postmortemMarkdown: markdown,
    });
    assert.equal(absolute.status, 'SUCCESS');
    assert.equal(absolute.pageUrl, 'https://docs.example.com/pages/9003');

    const invalid = await invoke('publishPostmortemToConfluence', {});
    assert.equal(invalid.status, 'ERROR');
    assert.match(invalid.message, /spaceKey is required/);
  });

  await t.test('importJiraIssues accepts UI and action-style payloads', async () => {
    jiraIssues = [
      {
        key: 'OPS-77',
        fields: {
          summary: 'Checkout latency after v2.14.0 deploy',
          created: '2026-12-17T10:00:00.000Z',
          components: [{ name: 'checkout-service' }],
          project: { key: 'OPS' },
        },
      },
    ];

    const first = await invoke('importJiraIssues', {
      projectKey: 'ops',
      maxResults: 10,
    });
    assert.equal(first.status, 'SUCCESS');
    assert.equal(first.imported, 1);
    assert.equal(first.facts[0].fact_id, 'fact_jira_OPS_77');
    assert.equal(first.facts[0].source_system, 'jira');
    assert.deepEqual(first.query, {
      projectKey: 'OPS',
      jql: 'project = OPS ORDER BY created DESC',
      maxResults: 10,
    });

    // Action/Rovo invocations wrap user parameters under payload.inputs.
    const second = await invoke('importJiraIssues', {
      inputs: { projectKey: 'OPS', jql: 'project = OPS', maxResults: 10 },
    });
    assert.equal(second.status, 'SUCCESS');
    assert.equal(second.imported, 0);
    assert.equal(second.errors.length, 1);
    assert.match(second.errors[0], /already exists/);

    const ledger = await invoke('getLedger');
    assert.equal(ledger.count, 7);
    assert.equal((await invoke('getProposal')).needs_run, true);
    assert.equal(ledger.facts.filter((f) => f.synthetic).length, 6);
    const counts = await invoke('getFactSourceCounts');
    assert.deepEqual(
      { seeded: counts.seeded, imported: counts.imported, total: counts.total },
      { seeded: 6, imported: 1, total: 7 },
    );
  });

  await t.test('importConfluenceRunbook extracts runbook steps', async () => {
    confluencePage = {
      id: '12345',
      title: 'Checkout Runbook',
      space: { key: 'OPS' },
      version: { when: '2026-12-17T11:00:00.000Z' },
      body: {
        storage: {
          value:
            '<ol><li>Restart the checkout-service deployment and verify p99 latency.</li>' +
            '<li>Roll back checkout-service to the previous known-good version.</li></ol>',
        },
      },
    };

    const result = await invoke('importConfluenceRunbook', { pageId: '12345' });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.imported, 2);
    assert.deepEqual(
      result.facts.map((fact) => fact.fact_id),
      ['fact_confluence_12345_step_1', 'fact_confluence_12345_step_2'],
    );
    assert.equal(result.page.id, '12345');
    assert.equal(result.page.spaceKey, 'OPS');

    const ledger = await invoke('getLedger');
    assert.equal(ledger.count, 9);
    const counts = await invoke('getFactSourceCounts');
    assert.deepEqual(
      { seeded: counts.seeded, imported: counts.imported, total: counts.total },
      { seeded: 6, imported: 3, total: 9 },
    );
  });

  await t.test('read-only action handlers accept both payload shapes', async () => {
    const directContext = await invoke('getIncidentContext', {
      incidentId: 'active',
    });
    assert.equal(directContext.status, 'SUCCESS');
    assert.equal(directContext.incident_id, 'active');
    assert.equal(directContext.ledger_count, 9);
    assert.equal(directContext.stored_run, null);

    const wrappedContext = await invoke('getIncidentContext', {
      inputs: { incidentId: 'active' },
    });
    assert.equal(wrappedContext.status, 'SUCCESS');
    assert.equal(wrappedContext.ledger_count, 9);

    const directSimilar = await invoke('findSimilarIncidents', {
      cluster: 'bench-clear-change',
    });
    assert.equal(directSimilar.status, 'SUCCESS');
    assert.ok(directSimilar.count >= 1);
    assert.ok(
      directSimilar.scenarios.every(
        (scenario) =>
          scenario.synthetic === true &&
          scenario.label === BENCHMARK_LABEL,
      ),
    );

    const wrappedSimilar = await invoke('findSimilarIncidents', {
      inputs: { cluster: 'bench-clear-change' },
    });
    assert.equal(wrappedSimilar.status, 'SUCCESS');
    assert.equal(wrappedSimilar.count, directSimilar.count);

    const wrongId = await invoke('getIncidentContext', { incidentId: 'INC-999' });
    assert.equal(wrongId.status, 'ERROR');
    assert.match(wrongId.message, /active workspace/);
    const missingId = await invoke('getIncidentContext', {});
    assert.equal(missingId.status, 'ERROR');
    assert.match(missingId.message, /incidentId is required/);
  });

  await t.test('exported Rovo/MCP action functions bypass the resolver envelope', async () => {
    const directContext = await getIncidentContextAction({
      incidentId: 'active',
      context: { moduleKey: 'get-incident-context-action' },
    });
    assert.equal(directContext.status, 'SUCCESS');
    assert.equal(directContext.incident_id, 'active');
    assert.equal(directContext.ledger_count, 9);
    assert.equal(directContext.synthetic, true);
    assert.equal(directContext.contains_imported, true);
    assert.equal(directContext.scope, 'active_workspace_ledger');
    assert.equal(directContext.ledger.filter((f) => f.synthetic).length, 6);

    const wrappedContext = await getIncidentContextAction({
      inputs: { incidentId: 'active' },
    });
    assert.equal(wrappedContext.status, 'SUCCESS');
    assert.equal(wrappedContext.incident_id, 'active');

    const directSimilar = await findSimilarIncidentsAction({
      service: 'checkout-service',
      context: { moduleKey: 'find-similar-incidents-action' },
    });
    assert.equal(directSimilar.status, 'SUCCESS');
    assert.ok(directSimilar.count >= 1);
    assert.equal(directSimilar.synthetic, true);
    assert.ok(
      directSimilar.scenarios.every(
        (scenario) =>
          scenario.synthetic === true &&
          scenario.label === BENCHMARK_LABEL &&
          scenario.services.includes('checkout-service'),
      ),
    );

    const emptySimilar = await findSimilarIncidentsAction();
    assert.equal(emptySimilar.status, 'SUCCESS');
    assert.ok(emptySimilar.count >= directSimilar.count);

    const missingContext = await getIncidentContextAction();
    assert.equal(missingContext.status, 'ERROR');
    assert.match(missingContext.message, /incidentId is required/);
  });

  await t.test('runBenchmark completes all five scenarios without mutating storage', async () => {
    const snapshotBefore = JSON.stringify(Array.from(kvStore.entries()).sort());
    let completed = [];
    const seenScenarioIds = [];
    const mergedResults = [];
    let finalResult = null;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const result = await invoke('runBenchmark', {
        completed_scenario_ids: completed,
      });
      assert.equal(result.status, 'SUCCESS');
      assert.equal(result.label, BENCHMARK_LABEL);
      for (const scenarioResult of result.results) {
        seenScenarioIds.push(scenarioResult.scenario_id);
        mergedResults.push(scenarioResult);
      }
      completed = result.completed_scenario_ids;
      finalResult = result;
      if (result.done) {
        assert.deepEqual(result.remaining_scenario_ids, []);
        break;
      }
      assert.ok(result.remaining_scenario_ids.length > 0);
    }

    assert.ok(finalResult);
    assert.equal(finalResult.done, true);
    assert.equal(finalResult.remaining_scenario_ids.length, 0);
    assert.deepEqual(
      Array.from(new Set(seenScenarioIds)).sort(),
      [
        'bench_clear',
        'bench_decoy',
        'bench_remediation',
        'bench_rollback_trap',
        'bench_weak',
      ],
    );
    assert.equal(finalResult.completed_scenario_ids.length, 5);
    assert.equal(
      finalResult.metrics.scenario_count,
      finalResult.results.length,
    );
    const mergedMetrics = summarizeBenchmarkResults(mergedResults);
    assert.equal(mergedMetrics.scenario_count, 5);
    assert.equal(mergedMetrics.passed_count, 5);
    assert.equal(mergedMetrics.top1_accuracy, 1);
    assert.equal(mergedMetrics.top3_accuracy, 1);
    assert.equal(mergedMetrics.abstention_correctness, 1);
    assert.ok(
      mergedResults.every(
        (result) =>
          result.source === 'deterministic' &&
          result.source_label === 'Deterministic' &&
          result.evaluated === true,
      ),
    );
    assert.equal(
      fetchCalls.some((call) => call.type === 'llm'),
      false,
      'runBenchmark must not call Forge LLM',
    );
    assert.equal(
      JSON.stringify(Array.from(kvStore.entries()).sort()),
      snapshotBefore,
    );
  });

  await t.test('mixed evidence is scored deterministically and demo reload preserves imports', async () => {
    const generated = await invoke('generateHypotheses');
    assert.equal(generated.status, 'SUCCESS', generated.message);
    assert.equal(generated.source, 'deterministic');
    assert.equal(generated.fallback_used, false);
    assert.ok(generated.hypotheses.length > 0);
    const proposal = await invoke('getProposal');
    const reload = await invoke('loadDemoScenario');
    assert.equal(reload.status, 'SUCCESS');
    assert.equal(reload.fact_ids.length, 9);
    assert.equal((await invoke('getProposal')).needs_run, true);
    if (proposal.proposal) {
      const stale = await invoke('recordDecision', { proposal_id: proposal.proposal.proposal_id, decision: 'approve' });
      assert.equal(stale.status, 'ERROR');
    }
  });

  await t.test('resetDemoData preserves imported evidence and clears stale run/proposal state', async () => {
    const reset = await invoke('resetDemoData');
    assert.equal(reset.status, 'SUCCESS');
    assert.equal(reset.cleared, 6);
    assert.equal(reset.retained, 3);

    const ledger = await invoke('getLedger');
    assert.equal(ledger.status, 'SUCCESS');
    assert.equal(ledger.facts.length, 3);
    assert.equal(ledger.count, 3);
    assert.ok(ledger.facts.every((f) => !f.synthetic));

    const counts = await invoke('getFactSourceCounts');
    assert.deepEqual(
      { seeded: counts.seeded, imported: counts.imported, total: counts.total },
      { seeded: 0, imported: 3, total: 3 },
    );

    const proposal = await invoke('getProposal');
    assert.equal(proposal.status, 'SUCCESS');
    assert.equal(proposal.proposal, null);
    assert.equal(proposal.needs_run, true);

    const postmortem = await invoke('getPostmortem');
    assert.equal(postmortem.status, 'SUCCESS');
    assert.equal(postmortem.available, false);

    // The append-only audit log is not deleted by a ledger reset.
    const auditLog = await invoke('getAuditLog');
    assert.equal(auditLog.status, 'SUCCESS');
    assert.equal(auditLog.count, 1);

    // Loading again must work after a reset.
    const reload = await invoke('loadDemoScenario');
    assert.equal(reload.status, 'SUCCESS');
    assert.equal(reload.count, 6);
    const reloadedLedger = await invoke('getLedger');
    assert.equal(reloadedLedger.count, 9);
    assert.equal(reloadedLedger.facts.filter((f) => !f.synthetic).length, 3);
  });
});
