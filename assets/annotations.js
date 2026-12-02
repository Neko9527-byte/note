const contextLength = 28;
const colorNames = new Set(['gold', 'mint', 'rose']);

export function noteColor(color) {
  return colorNames.has(color) ? color : 'gold';
}

function boundaryOffset(unit, container, offset) {
  const prefix = document.createRange();
  prefix.selectNodeContents(unit.node);
  prefix.setEnd(container, offset);
  return prefix.toString().length;
}

function isVisibleUnit(node) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (parent.tagName !== 'DETAILS' || parent.open) continue;
    if (!parent.firstElementChild?.contains(node)) return false;
  }
  return true;
}

export function readSelection(selection, units, article, chapterId) {
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!article.contains(range.startContainer) || !article.contains(range.endContainer)) return null;

  const portions = [];
  for (const unit of units.values()) {
    if (!range.intersectsNode(unit.node) || !isVisibleUnit(unit.node)) continue;
    const start = unit.node.contains(range.startContainer)
      ? boundaryOffset(unit, range.startContainer, range.startOffset) : 0;
    const end = unit.node.contains(range.endContainer)
      ? boundaryOffset(unit, range.endContainer, range.endOffset) : unit.text.length;
    if (end <= start) continue;
    portions.push({ unit, start, end, text: unit.text.slice(start, end) });
  }
  if (!portions.length) return null;
  const first = portions[0];
  const last = portions[portions.length - 1];
  const quote = portions.map((portion) => portion.text).join('\n');
  if (!quote.trim()) return null;

  const anchor = {
    chapterId, sectionId: first.unit.sectionId,
    start: { blockId: first.unit.id, offset: first.start },
    end: { blockId: last.unit.id, offset: last.end },
    quote,
    prefix: first.unit.text.slice(Math.max(0, first.start - contextLength), first.start),
    suffix: last.unit.text.slice(last.end, last.end + contextLength),
    startText: first.text,
    endText: last.text,
    coveredBlocks: portions.length > 1 ? portions.map(({ unit }) => unit.id) : undefined,
  };
  return { anchor, rectangle: range.getBoundingClientRect() };
}

function findPortion(text, selectedText, offset, prefix, suffix) {
  if (!selectedText) return Math.min(text.length, Math.max(0, offset));
  if (text.slice(offset, offset + selectedText.length) === selectedText) return offset;
  let bestIndex = -1;
  let bestScore = -Infinity;
  let found = text.indexOf(selectedText);
  while (found !== -1) {
    let score = -Math.abs(found - offset);
    if (prefix && text.slice(Math.max(0, found - prefix.length), found) === prefix) score += text.length + 1;
    const after = found + selectedText.length;
    if (suffix && text.slice(after, after + suffix.length) === suffix) score += text.length + 1;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = found;
    }
    found = text.indexOf(selectedText, found + 1);
  }
  return bestIndex;
}

export function resolveNote(note, units) {
  if (!note.start || !note.end) return null;
  const first = units.get(note.start.blockId);
  const last = units.get(note.end.blockId);
  if (!first || !last || first.index > last.index) return null;
  const same = first === last;
  const startText = note.startText || (same ? note.quote : '');
  const endText = note.endText || (same ? note.quote : '');
  const startOffset = findPortion(first.text, startText, note.start.offset, note.prefix, same ? note.suffix : '');
  const endOffset = same && startText
    ? startOffset + startText.length
    : findPortion(last.text, endText, note.end.offset - endText.length, '', note.suffix) + endText.length;
  if (startOffset < 0 || endOffset <= 0 || (!same && endText && endOffset < endText.length)) return null;
  if (same && endOffset <= startOffset) return null;
  return { first, last, startOffset, endOffset };
}

export function updateMarks(units, notes, previous) {
  const intervals = new Map();
  const ordered = [...units.values()];
  // Most recent overlapping note is clickable. All notes remain in the note list.
  const sorted = [...notes].sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)));
  for (const note of sorted) {
    const location = resolveNote(note, units);
    if (!location) continue;
    const { first, last, startOffset, endOffset } = location;
    const covered = Array.isArray(note.coveredBlocks)
      ? note.coveredBlocks.map((id) => units.get(id)).filter(Boolean)
      : ordered.slice(first.index, last.index + 1);
    for (const unit of covered) {
      const start = unit === first ? startOffset : 0;
      const end = unit === last ? endOffset : unit.text.length;
      if (start >= end) continue;
      if (!intervals.has(unit.id)) intervals.set(unit.id, []);
      intervals.get(unit.id).push({ id: note.id, color: noteColor(note.color), start, end });
    }
  }

  const next = new Map();
  const changed = new Set([...previous.keys(), ...intervals.keys()]);
  for (const id of changed) {
    const pieces = intervals.get(id) || [];
    const signature = JSON.stringify(pieces);
    if (pieces.length) next.set(id, signature);
    if (signature === previous.get(id)) continue;
    const unit = units.get(id);
    if (!unit) continue;
    const boundaries = [...new Set([0, unit.text.length, ...pieces.flatMap(({ start, end }) => [start, end])])]
      .sort((left, right) => left - right);
    const content = document.createDocumentFragment();
    for (let index = 0; index + 1 < boundaries.length; index++) {
      const start = boundaries[index];
      const end = boundaries[index + 1];
      const text = unit.text.slice(start, end);
      const primary = pieces.find((piece) => piece.start <= start && piece.end >= end);
      if (!primary) {
        content.append(unit.renderRange ? unit.renderRange(start, end) : text);
        continue;
      }
      const mark = document.createElement('mark');
      mark.className = 'reading-mark';
      mark.dataset.noteId = primary.id;
      mark.dataset.color = primary.color;
      mark.tabIndex = 0;
      mark.setAttribute('role', 'button');
      mark.setAttribute('aria-label', '编辑划线笔记：' + text);
      mark.append(unit.renderRange ? unit.renderRange(start, end, false) : text);
      content.append(mark);
    }
    unit.node.replaceChildren(content);
  }
  return next;
}

export function openContainers(node) {
  if (!node) return;
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (parent.tagName === 'DETAILS') parent.open = true;
  }
}
