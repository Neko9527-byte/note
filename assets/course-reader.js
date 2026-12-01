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

function unitsFor() {
  const units = new Map();
  const attach = (node, id, sectionId, value) => {
    // Keep text and stored offsets in JavaScript's native UTF-16 code units.
    const text = String(value ?? '');
    node.textContent = text;
    if (!text) return node;
    node.dataset.anchor = id;
    units.set(id, { node, id, text, sectionId, index: units.size });
    return node;
  };
  return { units, attach };
}

const blockId = (block, section, index) => block.id || section.id + '-block-' + (index + 1);
const partId = (id, kind, index) => id + ':' + kind + ':' + (index + 1);
const cellId = (id, row, col) => id + ':cell:' + (row + 1) + ':' + (col + 1);
const textValue = (value) => typeof value === 'object' && value !== null ? value.text ?? value.label ?? '' : value ?? '';

function getBlockNode(block, id, sectionId, attach) {
  const unit = (tag, className, anchorId, text) => attach(element(tag, className), anchorId, sectionId, textValue(text));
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
      quote.append(unit('p', '', id, block.text));
      return quote;
    }
    case 'heading':
      return unit('h3', 'block-heading', id, block.text || block.title);
    default:
      return unit('p', 'body-block', id, block.text);
  }
}

export function buildChapter(course, chapter, detail, index) {
  const content = document.createDocumentFragment();
  const sections = new Map();
  const { units, attach } = unitsFor();
  const header = element('header', 'chapter-header');
  const meta = element('div', 'chapter-meta');
  meta.append(element('span', '', '第 ' + (index + 1) + ' 章 / 共 ' + course.chapters.length + ' 章'));
  if (chapter.label) meta.append(element('span', '', chapter.label));
  header.append(meta, attach(element('h1'), '@chapter-title', '', chapter.title));
  const summary = detail.summary || chapter.summary;
  if (summary) header.append(attach(element('p', 'chapter-summary'), '@chapter-summary', '', summary));
  content.append(header);

  const entries = sectionsFor(detail);
  if (entries.length > 1) {
    const jumps = element('nav', 'section-jumps');
    jumps.setAttribute('aria-label', '本章小节');
    for (const section of entries) {
      if (!section.title) continue;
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
    } else if (section.title) {
      sectionNode.append(attach(element('h2', 'section-title'), headingId, section.id, section.title));
    }
    if (section.source) {
      const byNumber = Array.isArray(section.source) && section.source.every(Number.isInteger);
      const images = byNumber ? [...new Set(section.source)].map((number) => 'IMG_' + number) : [];
      const sources = byNumber ? images.join('–')
        : Array.isArray(section.source) ? section.source.join('、') : String(section.source);
      container.append(element('p', 'section-source', /^来源/.test(sources) ? sources : '来源截图 ' + sources));
    }
    for (const [index, block] of (section.blocks || []).entries()) {
      container.append(getBlockNode(block, blockId(block, section, index), section.id, attach));
    }
    content.append(sectionNode);
  }

  if (!entries.length) content.append(element('p', 'body-block', '这章暂无正文。'));
  return { content, units, sections };
}

export function makeChapterIndex(chapter, detail) {
  const index = [];
  function add(value, section, anchorId) {
    const text = String(textValue(value));
    if (text.trim()) index.push({ chapter, section, anchorId, text, haystack: text.toLocaleLowerCase('zh-CN') });
  }
  add(chapter.title, null, '@chapter-title');
  add(detail?.summary || chapter.summary, null, '@chapter-summary');
  if (!detail) return index;
  for (const section of sectionsFor(detail)) {
    add(section.title, section, section.id + ':heading');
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
