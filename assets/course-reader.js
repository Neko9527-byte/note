export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function routeLink(chapterId, sectionId, anchorId) {
  const params = new URLSearchParams({ chapter: chapterId });
  if (sectionId) params.set('section', sectionId);
  if (anchorId) params.set('anchor', anchorId);
  return '#' + params;
}

function sectionsFor(detail) {
  const base = Array.isArray(detail.sections) ? detail.sections : [];
  const supplements = Array.isArray(detail.supplements) ? detail.supplements : [];
  const extra = supplements.flatMap((supplement, index) => {
    const id = supplement.id || 'supplement-' + (index + 1);
    const title = supplement.title || '补充阅读';
    if (!supplement.sections?.length) return [{ ...supplement, id, title, collapsible: true }];
    return supplement.sections.map((section, sectionIndex) => ({
      ...section, id: id + '-' + (section.id || sectionIndex + 1), collapsible: true,
      title: [title, section.title].filter(Boolean).join(' · '),
    }));
  });
  if (detail.sourceText?.length) {
    extra.push({
      id: 'source-transcripts', title: '来源文字', collapsible: true,
      blocks: detail.sourceText.map((source, index) => ({
        id: source.id || 'source-' + (index + 1), type: 'transcript', title: source.title || source.source || '来源 ' + (index + 1),
        items: Array.isArray(source.items) ? source.items : [source.text || ''],
      })),
    });
  }
  return [...base, ...extra].map((section, index) => ({
    ...section, id: section.id || 'section-' + (index + 1),
  }));
}

const textValue = (value) => typeof value === 'object' && value !== null ? value.text ?? value.label ?? '' : value ?? '';

function externalUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function newTabLink(text, url, className) {
  const link = element('a', className, text);
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function imageUrl(value) {
  if (typeof value !== 'string') return null;
  if (value.startsWith('./assets/figures/')) {
    const root = new URL('./assets/figures/', document.baseURI);
    const url = new URL(value, document.baseURI);
    return url.origin === root.origin && url.pathname.startsWith(root.pathname) ? url : null;
  }
  return externalUrl(value);
}

function documentPdfUrl(value) {
  const folder = './assets/documents/';
  if (typeof value !== 'string' || !value.startsWith(folder) || /[%?#\\]/.test(value)) return null;
  const root = new URL(folder, document.baseURI);
  const url = new URL(value, document.baseURI);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return null;
  return /\.pdf$/i.test(url.pathname) ? url : null;
}

function originalColor(value) {
  if (typeof value !== 'string') return '';
  const hex = /^#(?:[a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})$/i;
  const rgb = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i;
  return hex.test(value) || rgb.test(value) ? value : '';
}

function formatRange(value, text) {
  if (!Array.isArray(value?.runs) || !value.runs.length) return null;
  if (value.runs.some((run) => typeof run?.text !== 'string')) return null;
  if (value.runs.map((run) => run.text).join('') !== text) return null;

  let offset = 0;
  const runs = value.runs.map((run) => {
    const start = offset;
    offset += run.text.length;
    const classes = [];
    if (run.strong) classes.push('original-strong');
    if (run.italic) classes.push('original-italic');
    if (run.underline) classes.push('original-underline');
    if (run.tone === 'red') classes.push('original-red');
    if (run.highlight) classes.push('original-highlight');
    return {
      start, end: offset, className: classes.join(' '), url: externalUrl(run.href),
      color: originalColor(run.color), background: originalColor(run.background),
    };
  });

  return (start, end, links = true) => {
    const result = document.createDocumentFragment();
    for (const run of runs) {
      if (run.start >= end) break;
      if (run.end <= start || run.end === run.start) continue;
      const piece = text.slice(Math.max(start, run.start), Math.min(end, run.end));
      const href = links ? run.url : null;
      const background = links ? run.background : '';
      if (!href && !run.className && !run.color && !background) {
        result.append(piece);
        continue;
      }
      const inline = href ? newTabLink(piece, href, run.className) : element('span', run.className, piece);
      if (run.color) inline.style.color = run.color;
      if (background) inline.style.backgroundColor = background;
      result.append(inline);
    }
    return result;
  };
}

function unitsFor() {
  const units = new Map();
  const attach = (node, id, sectionId, value) => {
    // Keep text and stored offsets in JavaScript's native UTF-16 code units.
    const text = String(textValue(value));
    const renderRange = formatRange(value, text);
    if (renderRange) {
      node.classList.add('rich-text');
      node.append(renderRange(0, text.length));
    } else {
      node.textContent = text;
    }
    if (!text) return node;
    node.dataset.anchor = id;
    units.set(id, { node, id, text, sectionId, index: units.size, renderRange });
    return node;
  };
  return { units, attach };
}

const blockId = (block, section, index) => block.id || section.id + '-block-' + (index + 1);
const partId = (id, kind, index) => id + ':' + kind + ':' + (index + 1);
const cellId = (id, row, col) => id + ':cell:' + (row + 1) + ':' + (col + 1);

function getBlockNode(block, id, sectionId, attach, headingTag) {
  const unit = (tag, className, anchorId, value) => attach(element(tag, className), anchorId, sectionId, value);
  const bodyValue = block.runs ? { text: textValue(block.text || block.title), runs: block.runs } : block.text || block.title;
  const bodyUnit = (tag, className) => {
    const node = element(tag, className);
    if (block.highlight) {
      node.append(attach(element('span', 'original-highlight'), id, sectionId, bodyValue));
    } else {
      attach(node, id, sectionId, bodyValue);
    }
    if (block.tone === 'red') node.classList.add('original-red');
    if (block.strong) node.classList.add('original-strong');
    if (block.underline) node.classList.add('original-underline');
    return node;
  };
  switch (block.type) {
    case 'ul':
    case 'ol': {
      const list = element(block.type, 'body-block');
      for (const [index, item] of (block.items || []).entries()) {
        list.append(unit('li', '', partId(id, 'item', index), item));
      }
      return list;
    }
    case 'table': {
      const region = element('div', 'body-block table-scroll');
      const table = element('table', 'course-table');
      if (block.title || block.text) {
        const caption = unit('caption', '', id + ':title', block.title || block.text);
        table.append(caption);
      }
      if (block.headers?.length) {
        const header = table.createTHead().insertRow();
        for (const [index, item] of block.headers.entries()) {
          const cell = unit('th', '', partId(id, 'header', index), item);
          cell.scope = 'col';
          header.append(cell);
        }
      }
      const body = table.createTBody();
      for (const [rowIndex, values] of (block.rows || []).entries()) {
        const row = body.insertRow();
        for (const [index, item] of values.entries()) {
          row.append(unit('td', '', cellId(id, rowIndex, index), item));
        }
      }
      region.append(table);
      return region;
    }
    case 'image': {
      const figure = element('figure', 'body-block source-figure');
      if (block.unavailable === true) {
        figure.append(element('figcaption', '', '原图在来源页面不可用'));
        return figure;
      }
      const button = element('button', 'source-image-button');
      button.type = 'button';
      button.dataset.openFigure = '';
      const image = element('img');
      const src = imageUrl(block.src);
      if (!src) return element('p', 'body-block', block.alt || '\u539f\u56fe\u6682\u4e0d\u53ef\u7528');
      image.referrerPolicy = 'no-referrer';
      image.src = src.href;
      image.alt = block.alt || '\u539f\u6587\u63d2\u56fe';
      image.loading = 'lazy';
      image.decoding = 'async';
      if (Number.isInteger(block.width) && block.width > 0) image.width = block.width;
      if (Number.isInteger(block.height) && block.height > 0) image.height = block.height;
      button.setAttribute('aria-label', '查看插图：' + image.alt);
      button.append(image);
      figure.append(button);
      if (block.caption) figure.append(unit('figcaption', '', id + ':caption', block.caption));
      return figure;
    }
    case 'diagram': {
      const figure = element('figure', 'body-block diagram');
      const flow = element('div', 'diagram-flow');
      for (const [index, item] of (block.nodes || []).entries()) {
        if (index) flow.append(element('span', 'diagram-arrow', '→'));
        flow.append(unit('span', 'diagram-node', partId(id, 'node', index), item));
      }
      figure.append(flow);
      if (block.caption || block.text || block.title) {
        figure.append(unit('figcaption', '', id + ':caption', block.caption || block.text || block.title));
      }
      return figure;
    }
    case 'transcript': {
      const details = element('details', 'body-block transcript');
      const summary = element('summary');
      summary.append(unit('span', '', id + ':title', block.title || '展开来源文字'));
      const body = element('div', 'transcript-body');
      for (const [index, item] of (block.items || [block.text]).entries()) {
        body.append(unit('p', 'body-block', partId(id, 'item', index), item));
      }
      details.append(summary, body);
      return details;
    }
    case 'callout': {
      const box = element('aside', 'body-block callout');
      if (block.title) box.append(unit('strong', '', id + ':title', block.title));
      if (block.text) box.append(unit('span', '', id, block.text));
      return box;
    }
    case 'quote': {
      const quote = element('blockquote', 'body-block');
      quote.append(unit('p', '', id, bodyValue));
      return quote;
    }
    case 'heading': {
      const { level } = block;
      const tag = Number.isInteger(level) && level >= 1 && level <= 6 ? 'h' + Math.max(2, level) : headingTag;
      return bodyUnit(tag, 'block-heading');
    }
    default:
      return bodyUnit('p', 'body-block');
  }
}

export function buildChapter(chapter, detail) {
  const content = document.createDocumentFragment();
  const sections = new Map();
  const { units, attach } = unitsFor();
  const header = element('header', 'chapter-header');
  header.append(attach(element('h1'), '@chapter-title', '', chapter.title));
  const { publishedDate } = chapter;
  if (typeof publishedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(publishedDate)) {
    const date = element('time', '', publishedDate);
    date.dateTime = publishedDate;
    const label = element('span', 'chapter-published', '发布日期 ');
    label.append(date);
    header.append(label);
  }
  const source = externalUrl(detail.sourceUrl || chapter.sourceUrl);
  const hasSource = source && (source.hostname === 'h5.xiaoeknow.com' || source.hostname.endsWith('.h5.xiaoeknow.com'));
  const sourceType = detail.sourceType || chapter.sourceType;
  if (hasSource) {
    const label = sourceType === '\u6587\u6863' ? '\u5728\u5c0f\u9e45\u901a\u6253\u5f00\u539f\u6587\u6863' : '\u67e5\u770b\u5c0f\u9e45\u901a\u539f\u6587';
    header.append(newTabLink(label, source, 'chapter-source-link'));
  }
  const pdf = documentPdfUrl(chapter.pdf);
  if (pdf) header.append(newTabLink('打开 PDF', pdf, 'chapter-source-link chapter-pdf-link'));
  content.append(header);

  const entries = sectionsFor(detail);
  if (entries.filter((section) => section.title && section.title !== chapter.title).length > 1) {
    const jumps = element('nav', 'section-jumps');
    jumps.setAttribute('aria-label', '文章小节');
    for (const section of entries) {
      if (!section.title || section.title === chapter.title) continue;
      const link = element('a', '', section.title);
      link.href = routeLink(chapter.id, section.id);
      jumps.append(link);
    }
    if (jumps.childElementCount) content.append(jumps);
  }

  for (const section of entries) {
    const sectionNode = element('section', 'course-section');
    const headingId = section.id + ':heading';
    sectionNode.dataset.section = section.id;
    sections.set(section.id, sectionNode);

    let container = sectionNode;
    if (section.collapsible) {
      const details = element('details', 'section-details');
      const heading = element('summary');
      heading.append(attach(element('span', 'section-title'), headingId, section.id, section.title || '展开小节'));
      container = element('div', 'section-details-body');
      details.append(heading, container);
      sectionNode.append(details);
    } else if (section.title && section.title !== chapter.title) {
      sectionNode.append(attach(element('h2', 'section-title'), headingId, section.id, section.title));
    }
    if (entries.length > 1 && section.source) {
      const byNumber = Array.isArray(section.source) && section.source.every(Number.isInteger);
      const images = byNumber ? [...new Set(section.source)].map((number) => 'IMG_' + number) : [];
      const sources = byNumber ? images.join('–')
        : Array.isArray(section.source) ? section.source.join('、') : String(section.source);
      container.append(element('p', 'section-source', /^来源/.test(sources) ? sources : '来源截图 ' + sources));
    }
    const headingTag = section.title && section.title !== chapter.title ? 'h3' : 'h2';
    for (const [index, block] of (section.blocks || []).entries()) {
      container.append(getBlockNode(block, blockId(block, section, index), section.id, attach, headingTag));
    }
    content.append(sectionNode);
  }

  if (!entries.length && !(hasSource && sourceType === '\u6587\u6863')) {
    content.append(element('p', 'body-block', '\u8fd9\u7bc7\u6587\u7ae0\u6682\u65e0\u6b63\u6587\u3002'));
  }
  return { content, units, sections };
}

export function makeChapterIndex(chapter, detail) {
  const index = [];
  function add(value, section, anchorId) {
    const text = String(textValue(value));
    if (text.trim()) index.push({ chapter, section, anchorId, text, haystack: text.toLocaleLowerCase('zh-CN') });
  }
  add(chapter.title, null, '@chapter-title');
  if (!detail) return index;
  for (const section of sectionsFor(detail)) {
    if (section.title !== chapter.title) add(section.title, section, section.id + ':heading');
    for (const [position, block] of (section.blocks || []).entries()) {
      const id = blockId(block, section, position);
      const textAnchor = block.type === 'diagram' ? id + ':caption' : block.type === 'table' ? id + ':title' : id;
      add(block.text, section, textAnchor);
      const titleAnchor = block.type === 'heading' ? id : block.type === 'diagram' ? id + ':caption' : id + ':title';
      add(block.title, section, titleAnchor);
      add(block.caption, section, id + ':caption');
      (block.items || []).forEach((value, item) => add(value, section, partId(id, 'item', item)));
      (block.nodes || []).forEach((value, item) => add(value, section, partId(id, 'node', item)));
      (block.headers || []).forEach((value, item) => add(value, section, partId(id, 'header', item)));
      (block.rows || []).forEach((row, rowIndex) => {
        row.forEach((value, item) => add(value, section, cellId(id, rowIndex, item)));
      });
    }
  }
  return index;
}
