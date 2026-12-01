/**
 * Tests for Jira/Confluence import logic (pure functions).
 *
 * Tests the mapping and storage logic without Forge runtime dependencies.
 * Uses mocked KVS and canned API responses.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFact, INDEX_KEY, factKey } from '../src/ledger.js';

// ============================================================
// Pure logic functions (extracted from src/index.js for testing)
// ============================================================

const mockKvsStore = new Map();

function resetMockKvs() {
  mockKvsStore.clear();
}

const mockKvs = {
  get: async (key) => mockKvsStore.get(key) ?? null,
  set: async (key, value, options) => {
    if (options?.keyPolicy === 'FAIL_IF_EXISTS' && mockKvsStore.has(key)) {
      const err = new Error('Key already exists');
      err.code = 'KEY_EXISTS';
      throw err;
    }
    mockKvsStore.set(key, value);
  },
  delete: async (key) => { mockKvsStore.delete(key); },
};

// Canned API responses
const mockApiResponses = new Map();

function setMockApiResponse(urlPattern, response) {
  mockApiResponses.set(urlPattern, response);
}

function clearMockApiResponses() {
  mockApiResponses.clear();
}

const mockApi = {
  asUser: () => ({
    requestJira: async (url, options) => {
      const urlStr = String(url);
      for (const [pattern, response] of mockApiResponses) {
        if (urlStr.includes(pattern)) {
          return {
            ok: response.ok ?? true,
            status: response.status ?? 200,
            json: async () => response.data,
            text: async () => response.text ?? JSON.stringify(response.data),
          };
        }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ issues: [] }),
        text: async () => '{}',
      };
    },
    requestConfluence: async (url) => {
      const urlStr = String(url);
      for (const [pattern, response] of mockApiResponses) {
        if (urlStr.includes(pattern)) {
          return {
            ok: response.ok ?? true,
            status: response.status ?? 200,
            json: async () => response.data,
            text: async () => response.text ?? JSON.stringify(response.data),
          };
        }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        text: async () => '{}',
      };
    },
  }),
  route: (strings, ...values) => strings.reduce((acc, str, i) => acc + str + (values[i] || ''), ''),
};

// Pure logic functions (copied from src/index.js)

function extractClusterFromIssue(issue) {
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
  return `change-${issue.key}`;
}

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

function jiraIssueFactId(issueKey) {
  return `fact_jira_${issueKey.replace(/[^a-z0-9]/gi, '_')}`;
}

function confluenceStepFactId(pageId, stepIndex) {
  return `fact_confluence_${pageId}_step_${stepIndex}`;
}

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
    weight: 0.65,
    cluster: extractClusterFromIssue(issue),
    environment: extractEnvironmentFromIssue(issue),
  });
}

function mapConfluencePageToSteps(page, pageId) {
  const body = page.body?.storage?.value || page.body?.atlas_doc_format?.value || '';
  if (!body || typeof body !== 'string') {
    return [];
  }

  const steps = [];
  const liMatches = body.match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
  const pMatches = body.match(/<p[^>]*>\s*\d+[\.\)]\s*([\s\S]*?)<\/p>/gi) || [];

  const allMatches = [...liMatches, ...pMatches];
  for (let i = 0; i < allMatches.length; i++) {
    const match = allMatches[i];
    const text = match.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length < 10 || text.length > 500) continue;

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
    }
  }

  return steps;
}

async function importJiraIssuesLogic(payload) {
  const { projectKey, jql, maxResults = 50 } = payload.inputs || {};
  if (!projectKey || typeof projectKey !== 'string' || projectKey.trim().length === 0) {
    return { status: 'ERROR', message: 'projectKey is required' };
  }

  const projectKeyTrimmed = projectKey.trim().toUpperCase();
  const finalJql = jql && typeof jql === 'string' && jql.trim().length > 0
    ? jql.trim()
    : `project = ${projectKeyTrimmed} ORDER BY created DESC`;

  const safeMaxResults = Math.min(Math.max(1, Number(maxResults) || 50), 100);

  const response = await mockApi.asUser().requestJira(
    mockApi.route`/rest/api/3/search/jql`,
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

  const facts = [];
  const errors = [];
  for (const issue of issues) {
    try {
      const fact = mapJiraIssueToFact(issue);
      const existingKey = factKey(fact.fact_id);
      const existing = await mockKvs.get(existingKey);
      if (existing) {
        errors.push(`Fact ${fact.fact_id} already exists, skipping`);
        continue;
      }
      await mockKvs.set(existingKey, fact, { keyPolicy: 'FAIL_IF_EXISTS' });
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

  const currentIndex = await mockKvs.get(INDEX_KEY);
  const existingIds = (currentIndex?.fact_ids || []).filter((id) => typeof id === 'string');
  const newIds = facts.map((f) => f.fact_id);
  const allIds = [...new Set([...existingIds, ...newIds])];
  await mockKvs.set(INDEX_KEY, { version: 1, fact_ids: allIds }, { keyPolicy: 'OVERRIDE' });

  return {
    status: 'SUCCESS',
    imported: facts.length,
    facts,
    errors: errors.length > 0 ? errors : undefined,
    query: { projectKey: projectKeyTrimmed, jql: finalJql, maxResults: safeMaxResults },
  };
}

async function importConfluenceRunbookLogic(payload) {
  const { pageId } = payload.inputs || {};
  if (!pageId || typeof pageId !== 'string' || pageId.trim().length === 0) {
    return { status: 'ERROR', message: 'pageId is required' };
  }

  const pageIdTrimmed = pageId.trim();

  const response = await mockApi.asUser().requestConfluence(
    mockApi.route`/wiki/api/v2/pages/${pageIdTrimmed}?body-format=storage`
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

  const stepFacts = mapConfluencePageToSteps(page, pageIdTrimmed);

  if (stepFacts.length === 0) {
    return { status: 'SUCCESS', imported: 0, facts: [], message: 'No runbook steps extracted from page' };
  }

  const facts = [];
  const errors = [];
  for (const fact of stepFacts) {
    try {
      const existingKey = factKey(fact.fact_id);
      const existing = await mockKvs.get(existingKey);
      if (existing) {
        errors.push(`Fact ${fact.fact_id} already exists, skipping`);
        continue;
      }
      await mockKvs.set(existingKey, fact, { keyPolicy: 'FAIL_IF_EXISTS' });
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

  const currentIndex = await mockKvs.get(INDEX_KEY);
  const existingIds = (currentIndex?.fact_ids || []).filter((id) => typeof id === 'string');
  const newIds = facts.map((f) => f.fact_id);
  const allIds = [...new Set([...existingIds, ...newIds])];
  await mockKvs.set(INDEX_KEY, { version: 1, fact_ids: allIds }, { keyPolicy: 'OVERRIDE' });

  return {
    status: 'SUCCESS',
    imported: facts.length,
    facts,
    errors: errors.length > 0 ? errors : undefined,
    page: { id: pageIdTrimmed, title: page.title, spaceKey: page.space?.key },
  };
}

async function getFactSourceCountsLogic() {
  const indexRaw = await mockKvs.get(INDEX_KEY);
  if (!indexRaw || !Array.isArray(indexRaw.fact_ids)) {
    return { status: 'SUCCESS', seeded: 0, imported: 0, total: 0 };
  }

  const ids = indexRaw.fact_ids.filter((id) => typeof id === 'string');
  let seeded = 0;
  let imported = 0;

  for (const id of ids) {
    const fact = await mockKvs.get(factKey(id));
    if (fact && fact.source_system) {
      if (fact.source_system === 'jira' || fact.source_system === 'confluence') {
        imported++;
      } else {
        seeded++;
      }
    } else {
      seeded++;
    }
  }

  return { status: 'SUCCESS', seeded, imported, total: ids.length };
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

function seedDemoFacts() {
  const facts = [
    buildFact({ fact_id: 'fact_demo_001', source_system: 'pagerduty', source_ref: 'PD-1' }),
    buildFact({ fact_id: 'fact_demo_002', source_system: 'bitbucket', source_ref: 'commit:demo' }),
  ];
  mockKvsStore.set(INDEX_KEY, { version: 1, fact_ids: facts.map(f => f.fact_id) });
  for (const fact of facts) {
    mockKvsStore.set(factKey(fact.fact_id), fact);
  }
  return facts;
}

// ============================================================
// Tests
// ============================================================

describe('importJiraIssues logic', () => {
  beforeEach(() => {
    resetMockKvs();
    clearMockApiResponses();
  });

  it('returns ERROR when projectKey is missing', async () => {
    const result = await importJiraIssuesLogic({ inputs: {} });
    assert.equal(result.status, 'ERROR');
    assert.match(result.message, /projectKey is required/);
  });

  it('returns SUCCESS with 0 imported when Jira returns no issues', async () => {
    setMockApiResponse('search/jql', { ok: true, data: { issues: [] } });
    const result = await importJiraIssuesLogic({ inputs: { projectKey: 'TEST' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.imported, 0);
    assert.equal(result.facts.length, 0);
    assert.match(result.message, /No issues found/);
  });

  it('imports Jira issues as jira_issue facts with deterministic IDs', async () => {
    const jiraResponse = {
      ok: true,
      data: {
        issues: [
          {
            key: 'OPS-123',
            fields: {
              summary: 'Checkout latency spike',
              created: '2026-11-15T10:30:00.000Z',
              components: [{ name: 'checkout-service' }, { name: 'payments' }],
              project: { key: 'OPS' },
            },
          },
          {
            key: 'OPS-124',
            fields: {
              summary: 'Search index corruption',
              created: '2026-11-14T08:00:00.000Z',
              components: [{ name: 'search-service' }],
              project: { key: 'OPS' },
            },
          },
        ],
      },
    };
    setMockApiResponse('search/jql', jiraResponse);

    const result = await importJiraIssuesLogic({ inputs: { projectKey: 'OPS', maxResults: 50 } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.imported, 2);
    assert.equal(result.facts.length, 2);

    const fact1 = result.facts[0];
    assert.equal(fact1.fact_id, 'fact_jira_OPS_123');
    assert.equal(fact1.fact_type, 'jira_issue');
    assert.equal(fact1.source_system, 'jira');
    assert.equal(fact1.source_ref, 'OPS-123');
    assert.ok(fact1.cluster.startsWith('change-'));
    assert.ok(fact1.environment);

    // Verify stored in KVS
    const stored1 = mockKvsStore.get(factKey('fact_jira_OPS_123'));
    assert.ok(stored1);
    assert.equal(stored1.fact_type, 'jira_issue');
    assert.equal(stored1.source_system, 'jira');
  });

  it('handles Jira API errors gracefully', async () => {
    setMockApiResponse('search/jql', { ok: false, status: 403, text: 'Forbidden' });
    const result = await importJiraIssuesLogic({ inputs: { projectKey: 'OPS' } });
    assert.equal(result.status, 'ERROR');
    assert.match(result.message, /Jira API 403/);
  });

  it('skips facts that already exist (never overwrites demo facts)', async () => {
    const existingFact = buildFact({ fact_id: 'fact_jira_OPS_123', source_system: 'pagerduty' });
    mockKvsStore.set(INDEX_KEY, { version: 1, fact_ids: ['fact_jira_OPS_123'] });
    mockKvsStore.set(factKey('fact_jira_OPS_123'), existingFact);

    const jiraResponse = {
      ok: true,
      data: {
        issues: [{ key: 'OPS-123', fields: { summary: 'Test', created: new Date().toISOString(), components: [], project: { key: 'OPS' } } }],
      },
    };
    setMockApiResponse('search/jql', jiraResponse);

    const result = await importJiraIssuesLogic({ inputs: { projectKey: 'OPS' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.imported, 0);
    assert.ok(result.errors && result.errors.length > 0);
    assert.match(result.errors[0], /already exists/);
  });

  it('extracts cluster from custom field when present', async () => {
    const jiraResponse = {
      ok: true,
      data: {
        issues: [{
          key: 'OPS-999',
          fields: {
            summary: 'Deploy v2.5.0',
            created: new Date().toISOString(),
            components: [{ name: 'api' }],
            project: { key: 'OPS' },
            customfield_10030: 'change-checkout-v2.5.0',
          },
        }],
      },
    };
    setMockApiResponse('search/jql', jiraResponse);

    const result = await importJiraIssuesLogic({ inputs: { projectKey: 'OPS' } });
    assert.equal(result.status, 'SUCCESS');
    // Dots are replaced with underscores in cluster IDs
    assert.equal(result.facts[0].cluster, 'change-change-checkout-v2_5_0');
  });

  it('extracts environment from custom field when present', async () => {
    const jiraResponse = {
      ok: true,
      data: {
        issues: [{
          key: 'OPS-888',
          fields: {
            summary: 'Staging issue',
            created: new Date().toISOString(),
            components: [],
            project: { key: 'OPS' },
            customfield_10020: 'staging',
          },
        }],
      },
    };
    setMockApiResponse('search/jql', jiraResponse);

    const result = await importJiraIssuesLogic({ inputs: { projectKey: 'OPS' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.facts[0].environment, 'staging');
  });
});

describe('importConfluenceRunbook logic', () => {
  beforeEach(() => {
    resetMockKvs();
    clearMockApiResponses();
  });

  it('returns ERROR when pageId is missing', async () => {
    const result = await importConfluenceRunbookLogic({ inputs: {} });
    assert.equal(result.status, 'ERROR');
    assert.match(result.message, /pageId is required/);
  });

  it('returns SUCCESS with 0 imported when page has no extractable steps', async () => {
    setMockApiResponse('pages/', { ok: true, data: { id: '123', title: 'Empty', body: { storage: { value: '<p>No steps here</p>' } }, space: { key: 'SPACE' } } });
    const result = await importConfluenceRunbookLogic({ inputs: { pageId: '123' } });
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.imported, 0);
    assert.match(result.message, /No runbook steps extracted/);
  });

  it('extracts runbook steps from list items in storage format', async () => {
    const pageBody = `
      <h1>Runbook for Checkout</h1>
      <ol>
        <li>Check dashboard for checkout-service latency</li>
        <li>Compare deploy timestamps with alert onset</li>
        <li>Roll back checkout-service if deploy is recent</li>
      </ol>
    `;
    setMockApiResponse('pages/', {
      ok: true,
      data: {
        id: '789456',
        title: 'Checkout Runbook',
        body: { storage: { value: pageBody } },
        space: { key: 'OPS' },
        version: { when: '2026-11-01T12:00:00.000Z' },
      },
    });

    const result = await importConfluenceRunbookLogic({ inputs: { pageId: '789456' } });
    assert.equal(result.status, 'SUCCESS');
    assert.ok(result.imported >= 1);
    assert.ok(result.facts.length >= 1);

    const fact1 = result.facts[0];
    assert.equal(fact1.fact_type, 'runbook_step');
    assert.equal(fact1.source_system, 'confluence');
    assert.ok(fact1.fact_id.startsWith('fact_confluence_789456_step_'));
    assert.ok(fact1.cluster.startsWith('runbook-OPS-'));
    assert.equal(fact1.environment, 'ops');
  });

  it('extracts runbook steps from numbered paragraphs', async () => {
    const pageBody = `
      <p>1. Verify the alert is firing in PagerDuty</p>
      <p>2. Check recent deployments in Bitbucket</p>
      <p>3. Execute rollback if needed</p>
    `;
    setMockApiResponse('pages/', {
      ok: true,
      data: {
        id: '555',
        title: 'Incident Response',
        body: { storage: { value: pageBody } },
        space: { key: 'SRE' },
        version: { when: '2026-10-01T00:00:00.000Z' },
      },
    });

    const result = await importConfluenceRunbookLogic({ inputs: { pageId: '555' } });
    assert.equal(result.status, 'SUCCESS');
    assert.ok(result.imported >= 2);
  });

  it('handles Confluence 404 gracefully', async () => {
    setMockApiResponse('pages/', { ok: false, status: 404, text: 'Not Found' });
    const result = await importConfluenceRunbookLogic({ inputs: { pageId: '999999' } });
    assert.equal(result.status, 'ERROR');
    assert.match(result.message, /not found/i);
  });

  it('handles Confluence 403 gracefully', async () => {
    setMockApiResponse('pages/', { ok: false, status: 403, text: 'Forbidden' });
    const result = await importConfluenceRunbookLogic({ inputs: { pageId: '111' } });
    assert.equal(result.status, 'ERROR');
    assert.match(result.message, /access denied/i);
  });

  it('skips facts that already exist', async () => {
    const existingFact = buildFact({ fact_id: 'fact_confluence_123_step_1', source_system: 'runbook' });
    mockKvsStore.set(INDEX_KEY, { version: 1, fact_ids: ['fact_confluence_123_step_1'] });
    mockKvsStore.set(factKey('fact_confluence_123_step_1'), existingFact);

    // Steps must be >= 10 chars to pass the length filter
    const pageBody = '<li>Step one action</li><li>Step two action</li>';
    setMockApiResponse('pages/', {
      ok: true,
      data: { id: '123', title: 'Test', body: { storage: { value: pageBody } }, space: { key: 'TEST' } },
    });

    const result = await importConfluenceRunbookLogic({ inputs: { pageId: '123' } });
    assert.equal(result.status, 'SUCCESS');
    assert.ok(result.errors && result.errors.length > 0);
    assert.match(result.errors[0], /already exists/);
    // step_2 should be imported
    assert.equal(result.imported, 1);
  });
});

describe('getFactSourceCounts logic', () => {
  beforeEach(() => {
    resetMockKvs();
    clearMockApiResponses();
  });

  it('returns 0 counts for empty ledger', async () => {
    const result = await getFactSourceCountsLogic();
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.seeded, 0);
    assert.equal(result.imported, 0);
    assert.equal(result.total, 0);
  });

  it('counts demo facts as seeded', async () => {
    seedDemoFacts();
    const result = await getFactSourceCountsLogic();
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.seeded, 2);
    assert.equal(result.imported, 0);
    assert.equal(result.total, 2);
  });

  it('counts jira and confluence facts as imported', async () => {
    const facts = [
      buildFact({ fact_id: 'fact_jira_OPS_1', source_system: 'jira', source_ref: 'OPS-1' }),
      buildFact({ fact_id: 'fact_confluence_123_step_1', source_system: 'confluence', source_ref: '123#step-1' }),
      buildFact({ fact_id: 'fact_demo_1', source_system: 'pagerduty', source_ref: 'PD-1' }),
    ];
    mockKvsStore.set(INDEX_KEY, { version: 1, fact_ids: facts.map(f => f.fact_id) });
    for (const fact of facts) {
      mockKvsStore.set(factKey(fact.fact_id), fact);
    }

    const result = await getFactSourceCountsLogic();
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.seeded, 1);
    assert.equal(result.imported, 2);
    assert.equal(result.total, 3);
  });

  it('treats unknown source_system as seeded (legacy)', async () => {
    const facts = [
      buildFact({ fact_id: 'fact_unknown_1', source_system: 'unknown-system', source_ref: 'ref' }),
    ];
    mockKvsStore.set(INDEX_KEY, { version: 1, fact_ids: facts.map(f => f.fact_id) });
    for (const fact of facts) {
      mockKvsStore.set(factKey(fact.fact_id), fact);
    }

    const result = await getFactSourceCountsLogic();
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.seeded, 1);
    assert.equal(result.imported, 0);
  });
});