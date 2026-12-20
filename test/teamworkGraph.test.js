import test from 'node:test';
import assert from 'node:assert/strict';
import { DEPENDENCY_QUERY, normalizeIssueKey, jiraIssueAri, readDependencyResponse } from '../src/teamworkGraph.js';

test('GraphQL operation follows the Teamwork Graph company_operation naming convention', () => {
  const name = DEPENDENCY_QUERY.match(/^query\s+([A-Za-z0-9_]+)\s*\(/)?.[1];
  assert.match(name, /^[A-Za-z][A-Za-z0-9]{2,}_[A-Za-z0-9_]{4,}$/);
  assert.ok(name.length <= 100);
});

const empty = () => ({ edges: [], pageInfo: { hasNextPage: false } });

test('validates Jira issue keys and numeric IDs before forming graph ARIs', () => {
  assert.equal(normalizeIssueKey(' ops-42 '), 'OPS-42');
  assert.throws(() => normalizeIssueKey('OPS-42 / other'), /valid Jira issue/);
  assert.equal(jiraIssueAri('site-uuid', '10420'), 'ari:cloud:jira:site-uuid:issue/10420');
  assert.throws(() => jiraIssueAri(undefined, '10420'), /site ID/);
  assert.throws(() => jiraIssueAri('site-uuid', 'OPS-42'), /numeric issue/);
});

test('empty and deduplicated connections preserve pagination and direction', () => {
  const item = { node: { id: 'ari', key: 'OPS-42', summary: 'Change', status: { name: 'Open' } } };
  const groups = readDependencyResponse({ data: {
    upstream: { edges: [item, item, { node: null }], pageInfo: { hasNextPage: true } },
    downstream: empty(), linked: empty(),
  } });
  assert.equal(groups[0].items.length, 1);
  assert.equal(groups[0].items[0].status, 'Open');
  assert.equal(groups[0].has_more, true);
  assert.equal(groups[1].items.length, 0);
  assert.equal(groups[2].items.length, 0);
});

test('GraphQL errors and incomplete contexts never masquerade as empty success', () => {
  assert.throws(() => readDependencyResponse({ errors: [{ message: 'denied' }] }), /denied/);
  assert.throws(() => readDependencyResponse({ data: { upstream: empty() } }), /incomplete downstream/);
});
