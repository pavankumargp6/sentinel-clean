/**
 * Converts Markdown to Confluence Storage Format (XHTML).
 * Pure function - no side effects, no dependencies.
 *
 * Supported Markdown:
 * - Headings (# ## ### ####)
 * - Paragraphs
 * - Bold (**text**), Italic (*text*)
 * - Code blocks (```lang\ncode\n```)
 * - Inline code (`code`)
 * - Unordered lists (- item)
 * - Ordered lists (1. item)
 * - Links ([text](url))
 * - Tables (| a | b |)
 * - Horizontal rules (---)
 * - Blockquotes (> text)
 */

const ENTITY_MAP = {
  '&': '&',
  '<': '<',
  '>': '>',
  '"': '"',
  "'": '\u0026#39;',
};

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (c) => ENTITY_MAP[c]);
}

/**
 * Convert inline Markdown formatting within a text string.
 * Handles: **bold**, *italic*, `code`, [links](url)
 */
function convertInline(markdown) {
  let text = escapeHtml(markdown);

  // Code spans (must be first to avoid escaping backticks)
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Bold
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  // Italic (single asterisk, not part of bold)
  text = text.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');

  // Links [text](url)
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');

  return text;
}

/**
 * Convert a Markdown table to Confluence storage format table.
 */
function convertTable(lines, startIndex) {
  const rows = [];
  let i = startIndex;

  // Parse header row
  const headerCells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
  rows.push({ type: 'header', cells: headerCells });
  i++;

  // Skip separator row (| --- | --- |)
  if (lines[i] && /^\|?\s*:?-+:?\s*\|/.test(lines[i])) {
    i++;
  }

  // Parse data rows
  while (i < lines.length && lines[i].startsWith('|')) {
    const cells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
    rows.push({ type: 'data', cells });
    i++;
  }

  // Build storage format table
  let tableHtml = '<table>';
  for (const row of rows) {
    tableHtml += '<tr>';
    const tag = row.type === 'header' ? 'th' : 'td';
    for (const cell of row.cells) {
      tableHtml += `<${tag}>${convertInline(cell)}</${tag}>`;
    }
    tableHtml += '</tr>';
  }
  tableHtml += '</table>';

  return { html: tableHtml, nextIndex: i };
}

/**
 * Convert Markdown to Confluence Storage Format.
 * @param {string} markdown - Input Markdown string
 * @returns {string} Confluence Storage Format (XHTML)
 */
export function markdownToStorageFormat(markdown) {
  if (!markdown || typeof markdown !== 'string') {
    return '<p>No content</p>';
  }

  const lines = markdown.split('\n');
  const output = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Empty line - skip (paragraphs are auto-separated)
    if (trimmed === '') {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      output.push('<hr/>');
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(headingMatch[1].length, 6);
      const text = convertInline(headingMatch[2]);
      output.push(`<h${level}>${text}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().slice(1).trim());
        i++;
      }
      const quoteText = quoteLines.join(' ').trim();
      output.push(`<blockquote>${convertInline(quoteText)}</blockquote>`);
      continue;
    }

    // Code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || 'text';
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // Skip closing ```
      const code = codeLines.join('\n');
      output.push(`<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(code)}</code></pre>`);
      continue;
    }

    // Unordered list
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const listItems = [];
      while (i < lines.length && (lines[i].trim().startsWith('- ') || lines[i].trim().startsWith('* '))) {
        const itemText = lines[i].trim().slice(2).trim();
        listItems.push(`<li>${convertInline(itemText)}</li>`);
        i++;
      }
      output.push(`<ul>${listItems.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const listItems = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        listItems.push(`<li>${convertInline(itemText)}</li>`);
        i++;
      }
      output.push(`<ol>${listItems.join('')}</ol>`);
      continue;
    }

    // Table
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const { html, nextIndex } = convertTable(lines, i);
      output.push(html);
      i = nextIndex;
      continue;
    }

    // Paragraph - collect consecutive non-special lines
    const paragraphLines = [];
    while (i < lines.length) {
      const l = lines[i].trim();
      if (
        l === '' ||
        /^#{1,6}\s+/.test(l) ||
        /^---+$/.test(l) ||
        /^\*\*\*+$/.test(l) ||
        l.startsWith('>') ||
        l.startsWith('```') ||
        l.startsWith('- ') ||
        l.startsWith('* ') ||
        /^\d+\.\s+/.test(l) ||
        (l.startsWith('|') && l.endsWith('|'))
      ) {
        break;
      }
      paragraphLines.push(l);
      i++;
    }
    if (paragraphLines.length > 0) {
      const paragraphText = paragraphLines.join(' ').trim();
      if (paragraphText) {
        output.push(`<p>${convertInline(paragraphText)}</p>`);
      }
    }
  }

  return output.join('\n');
}

/**
 * Resolve Confluence space key to space ID.
 * Pure function that constructs the API path.
 * @param {string} spaceKey - Confluence space key (e.g., "OPS")
 * @returns {string} API path for space lookup
 */
export function buildSpaceLookupPath(spaceKey) {
  return `/wiki/api/v2/spaces?keys=${encodeURIComponent(spaceKey)}`;
}

/**
 * Build the page creation request body.
 * @param {object} params
 * @param {string} params.spaceId - Numeric space ID
 * @param {string} params.title - Page title
 * @param {string} params.body - Storage format body
 * @param {string} [params.status='current'] - 'current' or 'draft'
 * @returns {object} Request body for POST /wiki/api/v2/pages
 */
export function buildCreatePageBody({ spaceId, title, body, status = 'current' }) {
  return {
    spaceId: String(spaceId),
    status,
    title,
    body: {
      representation: 'storage',
      value: body,
    },
  };
}