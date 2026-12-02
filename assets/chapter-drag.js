const minimumDistance = 6;
const expandDelay = 450;
const rowSelector = '[data-drag-row]';
const controlsSelector = 'button, a, input, select, textarea, [contenteditable]';

function canPlace(item, parent) {
  if (item.node.type === 'article') return !parent || parent.level === 2;
  if (item.level === 1) return !parent;
  return parent?.level === 1;
}

function nearbyRow(pane, x, y) {
  let found = null;
  let smallestDistance = 10;
  for (const row of pane.querySelectorAll(rowSelector)) {
    const bounds = row.getBoundingClientRect();
    if (!bounds.height || x < bounds.left || x > bounds.right) continue;
    const distance = Math.min(Math.abs(y - bounds.top), Math.abs(y - bounds.bottom));
    if (distance < smallestDistance) {
      found = row;
      smallestDistance = distance;
    }
  }
  return found;
}

export function createChapterDrag({ dialog, pane, rootZone, getItem, getSiblings, expandGroup, onDrop }) {
  let session = null;
  let suppressClick = false;
  let marked = null;
  let hover = null;
  let hoverTimer;
  let frame;

  function mark(target) {
    if (marked?.row === target?.row && marked?.mode === target?.mode) return;
    if (marked) delete marked.row.dataset.dragOver;
    marked = target;
    if (marked) marked.row.dataset.dragOver = marked.mode;
  }

  function requestExpand(row, id) {
    if (hover === row) return;
    clearTimeout(hoverTimer);
    hover = row;
    if (!row) return;
    hoverTimer = setTimeout(() => {
      if (!session?.preview || hover !== row || !row.isConnected) return;
      expandGroup(id);
      refreshTarget();
    }, expandDelay);
  }

  function candidate(row, item, parentId, mode) {
    const siblings = getSiblings(parentId).filter((node) => node.id !== session.id);
    const neighbor = mode === 'inside' ? siblings.length : siblings.findIndex((node) => node.id === item.node.id);
    if (neighbor < 0) return null;
    return { row, mode, parentId, index: neighbor + Number(mode === 'after') };
  }

  function targetAtPointer() {
    const { x, y, item, id } = session;
    const hit = document.elementFromPoint(x, y);
    if (rootZone?.contains(hit) && item.node.type === 'article') {
      requestExpand(null);
      return candidate(rootZone, item, null, 'inside');
    }

    const bounds = pane.getBoundingClientRect();
    const overPane = x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
    const row = overPane && (hit?.closest(rowSelector) || nearbyRow(pane, x, y));
    const target = row && getItem(row.dataset.dragRow);
    if (!target || target.node.id === id) {
      requestExpand(null);
      return null;
    }

    const rowBounds = row.getBoundingClientRect();
    const ratio = (y - rowBounds.top) / rowBounds.height;
    const centered = ratio >= .26 && ratio <= .74;
    const group = target.node.type === 'group';
    const canEnter = group && canPlace(item, target);
    const containsDestination = group && target.level === 1 && item.node.type === 'article';
    const collapsed = row.querySelector('[aria-expanded="false"]');
    const canExpand = centered && collapsed && target.node.children?.length
      && (canEnter || containsDestination);
    requestExpand(canExpand ? row : null, target.node.id);

    if (canEnter && centered) return candidate(row, target, target.node.id, 'inside');
    if (containsDestination && centered) return null;

    const parent = target.parentId === null ? null : getItem(target.parentId);
    if (!canPlace(item, parent)) return null;
    return candidate(row, target, target.parentId, ratio < .5 ? 'before' : 'after');
  }

  function refreshTarget() {
    if (session?.preview) mark(targetAtPointer());
  }

  function scrollPane() {
    if (!session?.preview) return;
    const bounds = pane.getBoundingClientRect();
    const { x, y } = session;
    if (x >= bounds.left && x <= bounds.right && y >= bounds.top - 10 && y <= bounds.bottom + 10) {
      const edge = Math.min(48, bounds.height / 4);
      const direction = y < bounds.top + edge ? -1 : y > bounds.bottom - edge ? 1 : 0;
      if (direction) {
        const distance = direction < 0 ? y - bounds.top : bounds.bottom - y;
        const speed = Math.min(18, Math.max(1, (1 - distance / edge) * 18));
        const previous = pane.scrollTop;
        pane.scrollTop += speed * direction;
        if (pane.scrollTop !== previous) refreshTarget();
      }
    }
    frame = requestAnimationFrame(scrollPane);
  }

  function begin(event) {
    if (session || event.button !== 0 || !event.isPrimary) return;
    suppressClick = false;
    if (!(event.target instanceof Element)) return;
    const row = event.target.closest(rowSelector);
    if (!row || !pane.contains(row)) return;
    const handle = event.target.closest('[data-drag-handle]');
    const control = event.target.closest(controlsSelector);
    if (!handle && (event.pointerType !== 'mouse' || (control && !control.matches('.chapter-editor__label')))) return;

    const id = row.dataset.dragRow;
    const item = getItem(id);
    if (!item) return;
    session = { id, item, row, pointer: event.pointerId, startX: event.clientX, startY: event.clientY };
  }

  function startDrag() {
    const { item, row, pointer } = session;
    const preview = document.createElement('div');
    preview.className = 'chapter-editor__drag-preview';
    preview.setAttribute('aria-hidden', 'true');
    preview.textContent = item.node.title;
    dialog.append(preview);
    session.preview = preview;
    dialog.dataset.dragging = item.node.type === 'article' && item.parentId !== null ? 'article' : 'item';
    row.dataset.dragSource = '';
    try { pane.setPointerCapture(pointer); } catch { /* Browser no longer has this pointer. */ }
    frame = requestAnimationFrame(scrollPane);
  }

  function update(event) {
    if (session?.pointer !== event.pointerId) return;
    session.x = event.clientX;
    session.y = event.clientY;
    if (!session.preview) {
      const distance = Math.hypot(session.x - session.startX, session.y - session.startY);
      if (distance < minimumDistance) return;
      startDrag();
    }
    if (event.cancelable) event.preventDefault();
    const { x, y, preview } = session;
    const left = Math.max(0, Math.min(x + 10, window.innerWidth - preview.offsetWidth));
    const top = Math.max(0, Math.min(y + 14, window.innerHeight - preview.offsetHeight));
    preview.style.transform = `translate(${left}px, ${top}px)`;
    refreshTarget();
  }

  function cancel() {
    if (!session) return;
    const { row, preview, pointer } = session;
    session = null;
    if (!preview) return;
    suppressClick = true;
    cancelAnimationFrame(frame);
    requestExpand(null);
    mark(null);
    delete row.dataset.dragSource;
    delete dialog.dataset.dragging;
    preview.remove();
    if (pane.hasPointerCapture(pointer)) pane.releasePointerCapture(pointer);
  }

  function finish(event) {
    if (session?.pointer !== event.pointerId) return;
    session.x = event.clientX;
    session.y = event.clientY;
    const target = session.preview ? targetAtPointer() : null;
    const id = session.id;
    cancel();
    if (target) onDrop(id, target.parentId, target.index);
  }

  function cancelPointer(event) {
    if (session?.pointer === event.pointerId) cancel();
  }

  function cancelModal(event) {
    if (!session?.preview) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  }

  dialog.addEventListener('pointerdown', begin);
  window.addEventListener('pointermove', update, { passive: false });
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', cancelPointer);
  window.addEventListener('blur', cancel);
  pane.addEventListener('lostpointercapture', (event) => {
    // Touch starts captured by the handle. Only cancel if the pane loses its own capture.
    if (event.target === pane) cancelPointer(event);
  });
  dialog.addEventListener('close', cancel);
  dialog.addEventListener('cancel', cancelModal, true);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') cancelModal(event);
  }, true);
  dialog.addEventListener('click', (event) => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  return { cancel };
}
