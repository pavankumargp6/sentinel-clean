/**
 * Live, permission-filtered incident dependency context from Teamwork Graph.
 * Dependencies are leads for investigation, not verified causes. This module
 * intentionally does not persist them or change hypothesis confidence.
 * https://developer.atlassian.com/platform/teamwork-graph/curated-queries/
 */
export const DEPENDENCY_QUERY = `query sentinel_incidentDependencies($workItemAri: ID!) {
  upstream: jiraWorkItemHierarchy(id: $workItemAri, kinds: [PARENT, BLOCKED_BY], first: 25) {
    edges { node { ... on JiraWorkItem { id key summary status { name } } } }
    pageInfo { hasNextPage }
  }
  downstream: jiraWorkItemHierarchy(id: $workItemAri, kinds: [CHILD, BLOCKS], first: 25) {
    edges { node { ... on JiraWorkItem { id key summary status { name } } } }
    pageInfo { hasNextPage }
  }
  linked: jiraWorkItemHierarchy(id: $workItemAri, kinds: [LINKED], first: 25) {
    edges { node { ... on JiraWorkItem { id key summary status { name } } } }
    pageInfo { hasNextPage }
  }
}`;

export function normalizeIssueKey(value) {
  const key = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z][A-Z0-9_]{0,63}-[1-9][0-9]{0,19}$/.test(key)) {
    throw new Error('Enter a valid Jira issue key, such as OPS-42.');
  }
  return key;
}

export function jiraIssueAri(cloudId, issueId) {
  if (typeof cloudId !== 'string' || !/^[a-zA-Z0-9-]+$/.test(cloudId)) {
    throw new Error('Jira site ID unavailable. Open Sentinel inside Jira and try again.');
  }
  if ((typeof issueId !== 'string' && typeof issueId !== 'number') ||
      !/^\d+$/.test(String(issueId))) {
    throw new Error('Jira did not return a valid numeric issue ID.');
  }
  return `ari:cloud:jira:${cloudId}:issue/${issueId}`;
}

/** Reject failed or partial GraphQL requests rather than reporting empty success. */
export function readDependencyResponse(body) {
  if (!body || typeof body !== 'object' || body.errors?.length) {
    const message = body?.errors?.[0]?.message;
    throw new Error(`Teamwork Graph query failed${message ? `: ${message}` : '.'}`);
  }
  const groups = [];
  for (const [key, label] of [
    ['upstream', 'Upstream / parent'],
    ['downstream', 'Downstream / child'],
    ['linked', 'Linked work'],
  ]) {
    const connection = body.data?.[key];
    if (!Array.isArray(connection?.edges) || typeof connection.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error(`Teamwork Graph returned an incomplete ${key} connection.`);
    }
    const seen = new Set();
    const items = [];
    for (const { node } of connection.edges) {
      if (typeof node?.id !== 'string' || !node.id || seen.has(node.id)) continue;
      seen.add(node.id);
      items.push({
        id: node.id,
        key: typeof node.key === 'string' ? node.key : 'Unknown key',
        summary: typeof node.summary === 'string' ? node.summary : 'No summary returned',
        status: typeof node.status?.name === 'string' ? node.status.name : 'Unknown',
      });
    }
    groups.push({ key, label, items, has_more: connection.pageInfo.hasNextPage });
  }
  return groups;
}

// Fallback for the preview traversal service when its IN evaluator is unavailable.
// Relationship direction comes from Jira, not from the graph. The direct GraphQL
// query then enriches the incident and up to ten related work items.
export function readJiraDependencies(issue, cloudId) {
  const groups = [
    { key: 'upstream', label: 'Upstream / parent', items: [], has_more: false },
    { key: 'downstream', label: 'Downstream / child', items: [], has_more: false },
    { key: 'linked', label: 'Linked work', items: [], has_more: false },
  ];
  function add(group, item) {
    if (!item?.id || !item.key) return;
    const id = jiraIssueAri(cloudId, item.id);
    if (id === jiraIssueAri(cloudId, issue.id) || group.items.some((current) => current.id === id)) return;
    if (group.items.length >= 25) { group.has_more = true; return; }
    group.items.push({
      id, key: item.key, summary: item.fields?.summary || 'No summary returned',
      status: item.fields?.status?.name || 'Unknown', context_source: 'jira_rest',
    });
  }
  const fields = issue.fields || {};
  add(groups[0], fields.parent);
  for (const child of fields.subtasks || []) add(groups[1], child);
  for (const link of fields.issuelinks || []) {
    if (link.inwardIssue) add(link.type?.inward?.toLowerCase() === 'is blocked by' ? groups[0] : groups[2], link.inwardIssue);
    if (link.outwardIssue) add(link.type?.outward?.toLowerCase() === 'blocks' ? groups[1] : groups[2], link.outwardIssue);
  }
  return groups;
}

export function buildDirectContextQuery(incidentAri, groups) {
  const ids = [...new Set([incidentAri, ...groups.flatMap((g) => g.items.map((item) => item.id))])].slice(0, 11);
  const variables = Object.fromEntries(ids.map((id, i) => ['id' + i, id]));
  const params = ids.map((_, i) => '$id' + i + ': ID!').join(', ');
  const fields = ids.map((_, i) =>
    'item' + i + ': jiraWorkItem(id: $id' + i + ') { id key summary status { name } }').join('\n');
  return { query: 'query sentinel_directWorkContext(' + params + ') {\n' + fields + '\n}', variables };
}

export function applyDirectContext(body, variables, groups, incidentAri) {
  if (!body || body.errors?.length || !body.data) throw new Error('Teamwork Graph direct object lookup failed.');
  const found = new Map();
  Object.entries(variables).forEach(([name, ari], i) => {
    const item = body.data['item' + i];
    if (item?.id === ari && typeof item.key === 'string') found.set(ari, item);
  });
  const enriched = groups.map((group) => ({
    ...group,
    items: group.items.map((item) => {
      const graph = found.get(item.id);
      return graph ? {
        ...item, key: graph.key, summary: graph.summary || item.summary,
        status: graph.status?.name || item.status, context_source: 'teamwork_graph',
      } : item;
    }),
  }));
  const incident = found.get(incidentAri);
  return { groups: enriched, graph_count: found.size, incident_context: incident || null };
}
