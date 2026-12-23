export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(raw: string, knownNodeIds?: Set<string>, knownItemIds?: Set<string>): string {
  // Extract inline code spans first so formatting rules don't touch them
  const codeTokens: string[] = [];
  let text = raw.replace(/`([^`\n]+)`/g, (_, code: string) => {
    const trimmed = code.trim();
    let html: string;
    if (knownNodeIds?.has(trimmed)) {
      html = `<button type="button" class="gtag-chip gtag-chip-node" data-gtag-node="${escapeHtml(trimmed)}" title="点击定位节点 ${escapeHtml(trimmed)}">${escapeHtml(trimmed)}</button>`;
    } else if (knownItemIds?.has(trimmed)) {
      html = `<button type="button" class="gtag-chip gtag-chip-item" data-gtag-item="${escapeHtml(trimmed)}" title="点击查配方 ${escapeHtml(trimmed)}">${escapeHtml(trimmed)}</button>`;
    } else {
      html = `<code>${escapeHtml(code)}</code>`;
    }
    codeTokens.push(html);
    return `\u0000CODE${codeTokens.length - 1}\u0000`;
  });

  text = escapeHtml(text);
  // Bold & italic
  text = text.replace(/\*\*([^\*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^\*\n]+)\*/g, '<em>$1</em>');
  // Auto-link bare node IDs like d1257 / c745 when present in current save
  if (knownNodeIds && knownNodeIds.size > 0) {
    text = text.replace(/\b([dc]\d{1,6})\b/g, (m, id: string) => {
      if (!knownNodeIds.has(id)) return m;
      return `<button type="button" class="gtag-chip gtag-chip-node" data-gtag-node="${id}" title="点击定位节点 ${id}">${id}</button>`;
    });
  }

  return text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx: string) => codeTokens[Number(idx)] ?? '');
}

export function renderAgentMarkdown(
  md: string,
  knownNodeIds?: Set<string>,
  knownItemIds?: Set<string>,
): string {
  if (!md) return '';
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    // Fenced code block
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const lang = fence[1] || '';
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre class="gtag-pre" data-lang="${escapeHtml(lang)}"><code>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // Heading
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const lvl = Math.min(4, hMatch[1].length);
      out.push(`<h${lvl} class="gtag-h">${renderInline(hMatch[2], knownNodeIds, knownItemIds)}</h${lvl}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
      out.push('<hr class="gtag-hr">');
      i++;
      continue;
    }

    // Markdown table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1])) {
      const parseRow = (r: string) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map(h => `<th>${renderInline(h, knownNodeIds, knownItemIds)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${renderInline(c, knownNodeIds, knownItemIds)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      out.push(`<div class="gtag-table-wrap"><table class="gtag-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const qLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote class="gtag-quote">${qLines.map(l => renderInline(l, knownNodeIds, knownItemIds)).join('<br>')}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i++;
      }
      out.push(`<ul class="gtag-list">${items.map(it => `<li>${renderInline(it, knownNodeIds, knownItemIds)}</li>`).join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      out.push(`<ol class="gtag-list">${items.map(it => `<li>${renderInline(it, knownNodeIds, knownItemIds)}</li>`).join('')}</ol>`);
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    // Paragraph
    const para: string[] = [];
    while (
      i < lines.length
      && lines[i].trim()
      && !lines[i].startsWith('```')
      && !/^#{1,4}\s+/.test(lines[i])
      && !/^\s*[-*+]\s+/.test(lines[i])
      && !/^\s*\d+\.\s+/.test(lines[i])
      && !/^>\s?/.test(lines[i])
    ) {
      para.push(lines[i]);
      i++;
    }
    out.push(`<p class="gtag-p">${para.map(l => renderInline(l, knownNodeIds, knownItemIds)).join('<br>')}</p>`);
  }

  return out.join('');
}
