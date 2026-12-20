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
