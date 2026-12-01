/**
 * Tests for Markdown to Confluence Storage Format converter.
 * Pure function tests - no network, no Forge dependencies.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  markdownToStorageFormat,
  buildSpaceLookupPath,
  buildCreatePageBody,
} from '../src/confluenceFormat.js';

describe('markdownToStorageFormat', () => {
  it('converts empty string to default paragraph', () => {
    const result = markdownToStorageFormat('');
    assert.equal(result, '<p>No content</p>');
  });

  it('converts null/undefined to default paragraph', () => {
    const result = markdownToStorageFormat(null);
    assert.equal(result, '<p>No content</p>');
  });

  it('converts headings', () => {
    const md = '# H1\n## H2\n### H3';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<h1>H1<\/h1>/);
    assert.match(result, /<h2>H2<\/h2>/);
    assert.match(result, /<h3>H3<\/h3>/);
  });

  it('converts bold and italic', () => {
    const md = '**bold** and *italic*';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<strong>bold<\/strong>/);
    assert.match(result, /<em>italic<\/em>/);
  });

  it('converts inline code', () => {
    const md = 'Use `console.log()` to print';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<code>console\.log\(\)<\/code>/);
  });

  it('converts links', () => {
    const md = 'See [Atlassian](https://atlassian.com)';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<a href="https:\/\/atlassian\.com">Atlassian<\/a>/);
  });

  it('escapes HTML special characters', () => {
    const md = 'AT&T < 5 > 3 & "quotes"';
    const result = markdownToStorageFormat(md);
    assert.match(result, /AT&T/);
    assert.match(result, /< 5 > 3/);
    assert.match(result, /&/);
    assert.match(result, /"quotes"/);
  });

  it('converts code blocks with language', () => {
    const md = '```javascript\nconst x = 1;\n```';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<pre><code class="language-javascript">/);
    assert.match(result, /const x = 1;/);
    assert.match(result, /<\/code><\/pre>/);
  });

  it('converts code blocks without language', () => {
    const md = '```\nplain text\n```';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<pre><code class="language-text">/);
  });

  it('converts unordered lists', () => {
    const md = '- Item 1\n- Item 2\n- Item 3';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<ul>/);
    assert.match(result, /<li>Item 1<\/li>/);
    assert.match(result, /<li>Item 2<\/li>/);
    assert.match(result, /<li>Item 3<\/li>/);
    assert.match(result, /<\/ul>/);
  });

  it('converts ordered lists', () => {
    const md = '1. First\n2. Second\n3. Third';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<ol>/);
    assert.match(result, /<li>First<\/li>/);
    assert.match(result, /<li>Second<\/li>/);
    assert.match(result, /<li>Third<\/li>/);
    assert.match(result, /<\/ol>/);
  });

  it('converts tables', () => {
    const md = '| Header 1 | Header 2 |\n| --- | --- |\n| Cell 1 | Cell 2 |\n| Cell 3 | Cell 4 |';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<table>/);
    assert.match(result, /<th>Header 1<\/th>/);
    assert.match(result, /<th>Header 2<\/th>/);
    assert.match(result, /<td>Cell 1<\/td>/);
    assert.match(result, /<td>Cell 2<\/td>/);
    assert.match(result, /<td>Cell 3<\/td>/);
    assert.match(result, /<td>Cell 4<\/td>/);
    assert.match(result, /<\/table>/);
  });

  it('converts horizontal rules', () => {
    const md = '---';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<hr\/>/);
  });

  it('converts blockquotes', () => {
    const md = '> This is a quote\n> on multiple lines';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<blockquote>This is a quote on multiple lines<\/blockquote>/);
  });

  it('handles mixed content', () => {
    const md = `# Postmortem: INC-123

## Summary
The **checkout service** experienced *high latency* due to a recent deploy.

## Timeline
- 10:00 - Alert fired
- 10:05 - Deploy identified
- 10:10 - Rollback executed

## Root Cause
\`config.cache.ttl\` was set too low.

| Metric | Value |
| --- | --- |
| Duration | 10 min |
| Impact | High |

\`\`\`json
{ "error": "timeout" }
\`\`\`

> **Note:** This is a draft.`;

    const result = markdownToStorageFormat(md);
    assert.match(result, /<h1>Postmortem: INC-123<\/h1>/);
    assert.match(result, /<h2>Summary<\/h2>/);
    assert.match(result, /<strong>checkout service<\/strong>/);
    assert.match(result, /<em>high latency<\/em>/);
    assert.match(result, /<ul>/);
    assert.match(result, /<li>10:00 - Alert fired<\/li>/);
    assert.match(result, /<h2>Root Cause<\/h2>/);
    assert.match(result, /<code>config\.cache\.ttl<\/code>/);
    assert.match(result, /<table>/);
    assert.match(result, /<th>Metric<\/th>/);
    assert.match(result, /<pre><code class="language-json">/);
    assert.match(result, /<blockquote>.*Note:.*<\/blockquote>/);
  });

  it('handles multiple paragraphs', () => {
    const md = 'First paragraph.\n\nSecond paragraph.';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<p>First paragraph\.<\/p>/);
    assert.match(result, /<p>Second paragraph\.<\/p>/);
  });

  it('ignores trailing whitespace', () => {
    const md = 'Text   \n\n   ';
    const result = markdownToStorageFormat(md);
    assert.match(result, /<p>Text<\/p>/);
  });
});

describe('buildSpaceLookupPath', () => {
  it('builds correct path for space key', () => {
    const path = buildSpaceLookupPath('OPS');
    assert.equal(path, '/wiki/api/v2/spaces?keys=OPS');
  });

  it('encodes special characters in space key', () => {
    const path = buildSpaceLookupPath('MY SPACE');
    assert.equal(path, '/wiki/api/v2/spaces?keys=MY%20SPACE');
  });
});

describe('buildCreatePageBody', () => {
  it('builds correct request body', () => {
    const body = buildCreatePageBody({
      spaceId: '123456',
      title: 'Test Page',
      body: '<p>Content</p>',
    });
    assert.deepEqual(body, {
      spaceId: '123456',
      status: 'current',
      title: 'Test Page',
      body: {
        representation: 'storage',
        value: '<p>Content</p>',
      },
    });
  });

  it('defaults status to current', () => {
    const body = buildCreatePageBody({
      spaceId: '123',
      title: 'T',
      body: '<p>B</p>',
    });
    assert.equal(body.status, 'current');
  });

  it('allows draft status', () => {
    const body = buildCreatePageBody({
      spaceId: '123',
      title: 'T',
      body: '<p>B</p>',
      status: 'draft',
    });
    assert.equal(body.status, 'draft');
  });
});