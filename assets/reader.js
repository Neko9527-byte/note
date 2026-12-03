import { createNotesStore } from './notes-store.js?v=3';
import { buildChapter, element, makeChapterIndex, routeLink } from './course-reader.js?v=3';
import { noteColor, openContainers, readSelection, resolveNote, updateMarks } from './annotations.js?v=2';
import { createChapterStore } from './chapter-store.js?v=2';
import { createChapterEditor } from './chapter-editor.js?v=2';

const select = (id) => document.getElementById(id);
const article = select('article');
const chapterList = select('chapter-list');
const editChapters = select('open-chapter-editor');
const chapterEditorDialog = select('chapter-editor');
const pagination = select('chapter-pagination');
const noteList = select('note-list');
const selectionMenu = select('selection-menu');
const noteDialog = select('note-dialog');
const searchDialog = select('search-dialog');
const syncDialog = select('sync-dialog');
const figureDialog = select('figure-dialog');
const searchInput = select('search-query');
const courseUrl = new URL('../data/course.json?v=4', import.meta.url);
const bookmarksKey = 'gator-course:last-chapter:v1';
const store = createNotesStore();

let course;
let chapterDirectory;
let directoryOrder = [];
let directoryPositions = new Map();
let currentChapter;
let chapterView;
let markSignature = new Map();
let routeVersion = 0;
let noteScope = 'chapter';
let noteFingerprint;
let panel;
let panelOpener;
let activeSelection;
let selectionTimer;
let editedNote;
let toastTimer;
let searchTimer;
let searchLoad;
let searchFailures = 0;
let authBusy = false;
let importArmed = false;
let noteAccount;
let editorDeleteArmed = false;
const chapterLoads = new Map();
const searchIndex = new Map();
const articlesById = new Map();
const indexedChapters = new Set();

function showToast(message) {
  const toast = select('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

function loadJson(url) {
  return fetch(url).then((response) => {
    if (!response.ok) throw new Error('课程内容加载失败（' + response.status + '）');
    return response.json();
  });
}

function detailFor(chapter) {
  const cached = chapterLoads.get(chapter.id);
  if (cached) return cached;
  const load = (chapter.file
    ? loadJson(new URL(chapter.file, document.baseURI)).then((detail) => ({ ...chapter, ...detail }))
    : Promise.resolve(chapter))
    .then((detail) => {
      if (!Array.isArray(detail.sections)) throw new Error('章节内容缺少小节');
      searchIndex.set(chapter.id, makeChapterIndex(chapter, detail));
      indexedChapters.add(chapter.id);
      return detail;
    })
    .catch((error) => {
      chapterLoads.delete(chapter.id);
      throw error;
    });
  chapterLoads.set(chapter.id, load);
  return load;
}

function renderError(message, retry) {
  const box = element('div', 'load-message');
  box.append(element('p', '', message));
  const button = element('button', 'secondary-button', '重试');
  button.type = 'button';
  button.addEventListener('click', retry);
  box.append(button);
  article.replaceChildren(box);
  article.setAttribute('aria-busy', 'false');
}

function directoryItems(nodes, openGroups) {
  return nodes.map((node) => {
    if (node.type === 'article') {
      const link = element('a', 'chapter-link', node.title);
      link.href = routeLink(node.id);
      link.dataset.chapter = node.id;
      return link;
    }
    const group = element('details', 'directory-group');
    group.dataset.directoryGroup = node.id;
    group.open = openGroups.has(node.id);
    const title = element('summary', 'directory-title', node.title);
    const children = element('div', 'directory-children');
    if (node.children.length) children.append(...directoryItems(node.children, openGroups));
    else children.append(element('p', 'directory-empty', '暂无内容'));
    group.append(title, children);
    return group;
  });
}

function renderChapterList() {
  const openGroups = new Set(
    [...chapterList.querySelectorAll('details[open]')].map((group) => group.dataset.directoryGroup),
  );
  directoryOrder = chapterDirectory.getOrder();
  directoryPositions = new Map(directoryOrder.map((id, index) => [id, index]));
  select('chapter-total').textContent = '共 ' + directoryOrder.length + ' 篇';
  chapterList.replaceChildren(...directoryItems(chapterDirectory.getTree(), openGroups));
  if (currentChapter) {
    updateCurrentChapter(currentChapter.id);
    if (chapterView) renderPagination(currentChapter.id);
  }
}

function updateCurrentChapter(id) {
  chapterList.querySelector('[aria-current="page"]')?.removeAttribute('aria-current');
  for (const link of chapterList.querySelectorAll('[data-chapter]')) {
    if (link.dataset.chapter !== id) continue;
    link.setAttribute('aria-current', 'page');
    openContainers(link);
    break;
  }
}

function renderPagination(id) {
  const index = directoryPositions.get(id);
  const items = [
    { position: index - 1, direction: 'prev', label: '上一篇' },
    { position: index + 1, direction: 'next', label: '下一篇' },
  ];
  const links = [];
  for (const item of items) {
    const chapter = articlesById.get(directoryOrder[item.position]);
    if (!chapter) continue;
    const link = element('a');
    link.href = routeLink(chapter.id);
    link.dataset.direction = item.direction;
    link.append(element('span', '', item.label), element('strong', '', chapter.title));
    links.push(link);
  }
  pagination.replaceChildren(...links);
  pagination.hidden = !links.length;
}

function lastChapter() {
  try { return localStorage.getItem(bookmarksKey); } catch { return null; }
}

function rememberChapter(id) {
  try { localStorage.setItem(bookmarksKey, id); } catch { /* The course remains readable. */ }
}

function readRoute() {
  const params = new URLSearchParams(location.hash.slice(1));
  return { chapterId: params.get('chapter'), sectionId: params.get('section'), anchorId: params.get('anchor') };
}

function resetSelection() {
  activeSelection = null;
  selectionMenu.hidden = true;
}

function jumpToTarget(sectionId, anchorId) {
  const node = (anchorId && chapterView?.units.get(anchorId)?.node) || chapterView?.sections.get(sectionId);
  if (!node) return false;
  openContainers(node);
  if (!anchorId) {
    const details = node.querySelector(':scope > details.section-details');
    if (details) details.open = true;
  }
  node.scrollIntoView({ block: 'start' });
  return true;
}

async function openRoute(route, { focus = false, reset = false } = {}) {
  if (!directoryOrder.length) return null;
  const id = route.chapterId || lastChapter();
  const selectedChapter = articlesById.get(id);
  const chapter = selectedChapter || articlesById.get(directoryOrder[0]);
  if (route.chapterId && !selectedChapter) {
    history.replaceState(null, '', routeLink(chapter.id));
  }
  const version = ++routeVersion;
  const sameChapter = chapterView && currentChapter?.id === chapter.id;
  if (!sameChapter) {
    resetSelection();
    currentChapter = chapter;
    chapterView = null;
    markSignature = new Map();
    updateCurrentChapter(chapter.id);
    rememberChapter(chapter.id);
    document.title = chapter.title + ' · 鳄鱼派学习站';
    article.setAttribute('aria-busy', 'true');
    article.replaceChildren(element('p', 'load-message', '正在加载本文…'));
    pagination.hidden = true;
    renderNotes(true);
    try {
      const detail = await detailFor(chapter);
      if (version !== routeVersion) return null;
      chapterView = buildChapter(chapter, detail);
      article.replaceChildren(chapterView.content);
      article.setAttribute('aria-busy', 'false');
      renderPagination(chapter.id);
      renderNotes(true);
    } catch (error) {
      if (version !== routeVersion) return null;
      renderError('本文暂时无法打开，请重试。', () => { void openRoute(route, { focus, reset: true }); });
      return null;
    }
  }
  if (focus) article.focus({ preventScroll: true });
  if (!jumpToTarget(route.sectionId, route.anchorId) && (!sameChapter || reset)) {
    window.scrollTo({ top: 0 });
  }
  return chapter;
}

function go(chapterId, sectionId, anchorId, options) {
  const hash = routeLink(chapterId, sectionId, anchorId);
  if (hash !== location.hash) history.pushState(null, '', hash);
  return openRoute({ chapterId, sectionId, anchorId }, options);
}

function renderNotes(force = false, state = store.getState()) {
  const canAnnotate = state.canAnnotate;
  const notes = canAnnotate ? store.list() : [];
  const highlights = currentChapter ? notes.filter((note) => note.chapterId === currentChapter.id) : [];
  const list = noteScope === 'chapter' ? highlights : notes;
  const fingerprint = JSON.stringify([currentChapter?.id, noteScope, canAnnotate, state.status === 'loading', notes]);
  if (!force && fingerprint === noteFingerprint) return;
  noteFingerprint = fingerprint;

  if (chapterView) markSignature = updateMarks(chapterView.units, highlights, markSignature);
  const count = select('mobile-note-count');
  count.hidden = !notes.length;
  count.textContent = notes.length || '';
  const filters = select('note-filters');
  filters.hidden = !canAnnotate;
  if (!canAnnotate) {
    const loading = state.status === 'loading';
    select('notes-count').textContent = '';
    const message = loading ? '正在检查登录状态…' : '登录私人笔记账号后，可在各设备查看划线和笔记。';
    noteList.replaceChildren(element('p', 'empty-notes', message));
    if (!loading) {
      const login = element('button', 'secondary-button', '打开笔记登录');
      login.type = 'button';
      login.addEventListener('click', openSync);
      noteList.append(login);
    }
    return;
  }
  const written = list.filter((note) => note.note).length;
  select('notes-count').textContent = list.length ? list.length + ' 条划线 · ' + written + ' 条笔记' : '暂无记录';
  for (const button of filters.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.scope === noteScope));
  }

  if (!list.length) {
    const message = notes.length ? '本文还没有划线，可在“全部”中查看其他笔记。'
      : '选中正文中的文字，即可划线或写笔记。';
    noteList.replaceChildren(element('p', 'empty-notes', message));
    return;
  }

  const cards = list.map((note) => {
    const card = element('article', 'note-card');
    card.dataset.color = noteColor(note.color);
    const source = articlesById.get(note.chapterId);
    if (noteScope === 'all') {
      const title = source?.title || note.chapterTitle || course?.legacyChapterTitles?.[note.chapterId];
      const label = source ? title : [title, '旧版笔记 · 未定位'].filter(Boolean).join(' · ');
      card.append(element('p', 'note-card-meta', label));
    }
    const quote = element(source ? 'button' : 'p', source ? 'note-card-quote' : 'note-card-quote is-unlocated', note.quote || '查看划线');
    if (source) {
      quote.type = 'button';
      quote.addEventListener('click', () => { void goToNote(note); });
    }
    card.append(quote);
    if (note.note) card.append(element('p', 'note-card-text', note.note));
    const actions = element('div', 'note-card-actions');
    const edit = element('button', '', note.note ? '编辑笔记' : '添加笔记');
    edit.type = 'button';
    edit.addEventListener('click', () => openEditor(note));
    actions.append(edit);
    card.append(actions);
    return card;
  });
  noteList.replaceChildren(...cards);
}

async function goToNote(note) {
  const state = store.getState();
  if (!state.canAnnotate || !articlesById.has(note.chapterId)) return;
  closeDrawer(false);
  const chapter = await go(note.chapterId, note.sectionId, note.start?.blockId);
  const latest = store.getState();
  if (!latest.canAnnotate || latest.user?.id !== state.user?.id || !chapter || !chapterView || chapter.id !== note.chapterId) return;
  const mark = [...article.querySelectorAll('.reading-mark')].find((node) => node.dataset.noteId === note.id);
  if (mark) {
    openContainers(mark);
    mark.scrollIntoView({ block: 'center', inline: 'nearest' });
    mark.focus({ preventScroll: true });
    mark.classList.add('is-target');
    setTimeout(() => mark.classList.remove('is-target'), 1200);
    return;
  }
  const anchor = resolveNote(note, chapterView.units);
  if (!anchor) showToast('正文已更新，这条笔记的划线位置无法定位。');
  article.focus({ preventScroll: true });
}

function getSelectedText() {
  if (!store.getState().canAnnotate || !currentChapter || !chapterView) return null;
  const result = readSelection(window.getSelection(), chapterView.units, article, currentChapter.id);
  if (result) result.anchor.chapterTitle = currentChapter.title;
  return result;
}

function placeSelectionMenu(result) {
  if (panel || document.querySelector('dialog[open]') || !result) {
    resetSelection();
    return;
  }
  const { rectangle } = result;
  const minTop = select('open-sync').getBoundingClientRect().bottom + 15;
  const maxBottom = window.innerHeight - 12;
  if (rectangle.bottom < minTop || rectangle.top > maxBottom || !rectangle.height) {
    resetSelection();
    return;
  }
  activeSelection = result.anchor;
  selectionMenu.hidden = false;
  const rect = selectionMenu.getBoundingClientRect();
  const left = Math.max(10, Math.min(window.innerWidth - rect.width - 10, rectangle.left + (rectangle.width - rect.width) / 2));
  const above = rectangle.top - rect.height - 8;
  const top = above > minTop ? above : Math.min(maxBottom - rect.height, rectangle.bottom + 8);
  selectionMenu.style.left = left + 'px';
  selectionMenu.style.top = top + 'px';
}

function updateSelectionSoon() {
  clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    if (selectionMenu.contains(document.activeElement)) return;
    placeSelectionMenu(getSelectedText());
  }, 95);
}

function takeSelection() {
  const anchor = store.getState().canAnnotate ? activeSelection : null;
  window.getSelection()?.removeAllRanges();
  resetSelection();
  return anchor;
}

function clearNoteEditor() {
  editedNote = undefined;
  editorDeleteArmed = false;
  select('note-quote').textContent = '';
  select('note-text').value = '';
  select('note-feedback').textContent = '';
}

function openEditor(note) {
  if (!store.getState().canAnnotate) return;
  editedNote = note;
  editorDeleteArmed = false;
  select('note-title').textContent = note.id ? '编辑划线与笔记' : '写笔记';
  select('note-feedback').textContent = '';
  select('note-quote').textContent = note.quote;
  select('note-text').value = note.note || '';
  const del = select('delete-note');
  del.hidden = !note.id;
  del.textContent = '删除';
  for (const button of select('note-form').querySelectorAll('input[name="color"]')) {
    button.checked = button.value === noteColor(note.color);
  }
  if (!noteDialog.open) noteDialog.showModal();
  select('note-text').focus();
}

function saveHighlight(anchor) {
  try {
    store.save({ ...anchor, color: 'gold', note: '' });
    showToast('已添加划线');
  } catch (error) {
    showToast(error.message || '划线保存失败');
  }
}

function openFigure(button) {
  const image = button.querySelector('img');
  const large = select('figure-large');
  large.src = image.currentSrc || image.src;
  large.alt = image.alt;
  setFigureZoom(false);
  figureDialog.showModal();
}

function setFigureZoom(enabled) {
  const scroll = select('figure-scroll');
  scroll.toggleAttribute('data-zoomed', enabled);
  if (!enabled) scroll.scrollTo(0, 0);
  const zoom = select('figure-zoom');
  zoom.setAttribute('aria-pressed', String(enabled));
  zoom.textContent = enabled ? '适合窗口' : '放大';
}

function selectMark(mark) {
  if (window.getSelection() && !window.getSelection().isCollapsed) return;
  const note = store.list(currentChapter?.id).find((item) => item.id === mark.dataset.noteId);
  if (note) openEditor(note);
}

function openDrawer(id, opener) {
  closeDrawer(false);
  panel = select(id);
  panelOpener = opener;
  panel.dataset.open = '';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panelOpener.setAttribute('aria-expanded', 'true');
  select('drawer-backdrop').hidden = false;
  document.body.style.overflow = 'hidden';
  document.querySelector('.topbar').inert = true;
  document.querySelector('.reading-column').inert = true;
  document.querySelector('.mobile-nav').inert = true;
  select(id === 'chapter-pane' ? 'notes-pane' : 'chapter-pane').inert = true;
  resetSelection();
  panel.querySelector('[data-close-drawer]').focus();
  const current = panel.querySelector('[aria-current="page"]');
  if (current && current.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom) {
    panel.scrollTop += current.getBoundingClientRect().top - panel.getBoundingClientRect().top - 66;
  }
}

function closeDrawer(restore = true) {
  if (!panel) return;
  const opener = panelOpener;
  delete panel.dataset.open;
  panel.removeAttribute('role');
  panel.removeAttribute('aria-modal');
  panelOpener.setAttribute('aria-expanded', 'false');
  select('drawer-backdrop').hidden = true;
  document.body.style.overflow = '';
  for (const node of document.querySelectorAll('.topbar, .reading-column, .mobile-nav, .side-pane')) node.inert = false;
  panel = null;
  panelOpener = null;
  if (restore && opener.getClientRects().length) opener.focus();
}

function searchValue() {
  return searchInput.value.trim().toLocaleLowerCase('zh-CN');
}

function markedSnippet(target, entry, query, isHeading) {
  const index = entry.haystack.indexOf(query);
  const start = isHeading ? 0 : Math.max(0, index - 25);
  const end = isHeading ? entry.text.length : Math.min(entry.text.length, index + query.length + 55);
  if (index < 0) {
    target.textContent = entry.text;
    return;
  }
  if (start > 0) target.append('…');
  target.append(entry.text.slice(start, index), element('mark', '', entry.text.slice(index, index + query.length)), entry.text.slice(index + query.length, end));
  if (end < entry.text.length) target.append('…');
}

function renderSearch() {
  const query = searchValue();
  const results = select('search-results');
  const status = select('search-status');
  if (!query) {
    status.textContent = '搜索文章标题与正文。';
    results.replaceChildren();
    return;
  }
  if (!course) {
    status.textContent = '文章目录尚未加载。';
    return;
  }
  const matches = [...searchIndex.values()].flat()
    .filter((entry) => entry.haystack.includes(query))
    .sort((a, b) => Number(b.anchorId === '@chapter-title') - Number(a.anchorId === '@chapter-title')
      || directoryPositions.get(a.chapter.id) - directoryPositions.get(b.chapter.id));
  const display = matches.slice(0, 35);
  const remain = course.chapters.length - indexedChapters.size;
  const counts = display.length < matches.length ? '显示前 ' + display.length + ' 条，共 ' + matches.length + ' 处匹配' : matches.length + ' 处匹配';
  status.textContent = remain > 0 && searchLoad ? counts + '，正在载入正文…'
    : !matches.length ? '没有找到匹配的内容' + (searchFailures ? '，部分文章暂未载入。' : '。')
      : counts + (searchFailures ? '，部分文章暂未载入。' : '。');
  results.replaceChildren(...display.map((entry) => {
    const li = element('li');
    const link = element('a');
    link.href = routeLink(entry.chapter.id, entry.section?.id, entry.anchorId);
    const heading = element('strong');
    const isTitle = entry.anchorId === '@chapter-title';
    if (isTitle) markedSnippet(heading, entry, query, true);
    else heading.textContent = [entry.chapter.title, entry.section?.title].filter(Boolean).join(' · ');
    link.append(heading);
    if (!isTitle) {
      const snippet = element('span');
      markedSnippet(snippet, entry, query, false);
      link.append(snippet);
    }
    li.append(link);
    return li;
  }));
}

function loadSearchIndex() {
  if (!course || searchLoad || indexedChapters.size === course.chapters.length) return;
  searchLoad = Promise.allSettled(course.chapters.map((chapter) => detailFor(chapter)))
    .then((results) => {
      searchFailures = results.filter((result) => result.status === 'rejected').length;
      searchLoad = null;
      if (searchDialog.open) renderSearch();
    });
}

function openSearch() {
  if (!searchDialog.open) searchDialog.showModal();
  searchInput.focus();
  searchInput.select();
  if (searchValue()) loadSearchIndex();
  renderSearch();
}

const syncLabels = {
  local: '仅本机', loading: '连接中', syncing: '同步中', synced: '已同步', offline: '离线保存', error: '待同步',
};

function renderSync(state) {
  const { configured, canAnnotate, user, status, localNotes } = state;
  select('open-sync').dataset.status = status;
  const guest = configured && !canAnnotate;
  if (guest) select('sync-status').textContent = status === 'loading' ? '连接中' : '登录笔记';
  else select('sync-status').textContent = status === 'error' && !configured ? '保存受限' : syncLabels[status] || '仅本机';

  const form = select('auth-form');
  const account = select('sync-account');
  form.hidden = !configured || !!user;
  account.hidden = !user;
  const description = select('sync-description');
  if (!configured) description.textContent = '划线和笔记保存在当前浏览器。';
  else if (!user) description.textContent = '使用你的私人笔记账号登录，可同步各设备的划线和笔记。';
  else if (!canAnnotate) description.textContent = '此账号无法访问私人笔记。请退出后用你的笔记账号登录。';
  else description.textContent = user.email + ' · ' + (syncLabels[status] || '笔记同步')
    + (status === 'offline' ? '。重新联网后会自动同步。' : '。');

  const showImport = configured && canAnnotate && !!user && localNotes > 0;
  if (!showImport) importArmed = false;
  select('local-import').hidden = !showImport;
  select('local-import-description').textContent = !showImport ? '' : importArmed
    ? '将这 ' + localNotes + ' 条记录导入当前账号并同步到你的其他设备？'
    : '此浏览器有 ' + localNotes + ' 条旧划线和笔记可导入。';
  select('cancel-local-import').hidden = !importArmed;
  select('import-local-notes').textContent = importArmed ? '确认导入' : '导入本机记录';
  select('sync-state-error').textContent = state.error || '';
  for (const button of [...form.querySelectorAll('button'), ...account.querySelectorAll('button'),
    ...select('local-import').querySelectorAll('button')]) {
    button.disabled = authBusy || (status === 'loading' && !user);
  }
  select('sync-now').disabled ||= !canAnnotate;
}

async function handleAuth(action, success) {
  if (authBusy) return;
  authBusy = true;
  const feedback = select('auth-feedback');
  feedback.textContent = '';
  renderSync(store.getState());
  try {
    const result = await action();
    feedback.textContent = success(result);
  } catch (error) {
    feedback.textContent = error.message || '操作失败，请稍后重试。';
  } finally {
    authBusy = false;
    renderSync(store.getState());
  }
}

document.addEventListener('selectionchange', updateSelectionSoon);
document.addEventListener('touchend', updateSelectionSoon, { passive: true });
document.addEventListener('mouseup', updateSelectionSoon);
window.addEventListener('scroll', () => {
  if (!selectionMenu.hidden && !matchMedia('(pointer: coarse)').matches) updateSelectionSoon();
}, { passive: true });
selectionMenu.addEventListener('pointerdown', (event) => event.preventDefault());
select('save-highlight').addEventListener('click', () => {
  const anchor = takeSelection();
  if (anchor) saveHighlight(anchor);
});
select('write-note').addEventListener('click', () => {
  const anchor = takeSelection();
  if (anchor) openEditor(anchor);
});

article.addEventListener('click', (event) => {
  const figure = event.target.closest('[data-open-figure]');
  if (figure) {
    openFigure(figure);
    return;
  }
  const mark = event.target.closest('.reading-mark');
  if (!mark) return;
  if (window.getSelection()?.isCollapsed) event.preventDefault();
  selectMark(mark);
});
article.addEventListener('keydown', (event) => {
  const mark = event.target.closest('.reading-mark');
  if (!mark || !['Enter', ' '].includes(event.key)) return;
  event.preventDefault();
  selectMark(mark);
});

select('figure-zoom').addEventListener('click', (event) => {
  setFigureZoom(event.currentTarget.getAttribute('aria-pressed') !== 'true');
});
figureDialog.addEventListener('close', () => select('figure-large').removeAttribute('src'));

noteDialog.addEventListener('close', () => {
  if (!noteDialog.open) clearNoteEditor();
});
select('note-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!editedNote || !store.getState().canAnnotate) return;
  const note = select('note-text').value.trim();
  const color = new FormData(event.currentTarget).get('color');
  try {
    store.save({ ...editedNote, color, note });
    noteDialog.close();
    showToast(note ? '笔记已保存' : '划线已保存');
  } catch (error) {
    select('note-feedback').textContent = error.message || '笔记保存失败';
  }
});
select('delete-note').addEventListener('click', () => {
  if (!editedNote?.id || !store.getState().canAnnotate) return;
  if (!editorDeleteArmed) {
    editorDeleteArmed = true;
    select('delete-note').textContent = '确认删除';
    return;
  }
  try {
    store.remove(editedNote.id);
    noteDialog.close();
    showToast('划线和笔记已删除');
  } catch (error) {
    select('note-feedback').textContent = error.message || '删除失败';
  }
});

select('note-filters').addEventListener('click', (event) => {
  const scope = event.target.closest('button')?.dataset.scope;
  if (!scope || scope === noteScope) return;
  noteScope = scope;
  renderNotes();
});
select('toggle-chapters').addEventListener('click', (event) => openDrawer('chapter-pane', event.currentTarget));
chapterEditorDialog.addEventListener('close', () => {
  if (getComputedStyle(editChapters).visibility === 'visible') editChapters.focus();
  else select('toggle-chapters').focus();
});
select('toggle-notes').addEventListener('click', (event) => openDrawer('notes-pane', event.currentTarget));
select('drawer-backdrop').addEventListener('click', () => closeDrawer());
document.querySelectorAll('[data-close-drawer]').forEach((button) => {
  button.addEventListener('click', () => closeDrawer());
});
for (const size of ['(max-width: 72rem)', '(max-width: 51rem)']) {
  matchMedia(size).addEventListener('change', () => {
    if (panel && !panelOpener.getClientRects().length) closeDrawer(false);
  });
}

document.querySelectorAll('[data-close-dialog]').forEach((button) => {
  button.addEventListener('click', () => button.closest('dialog').close());
});
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    if (document.querySelector('dialog[open]') || panel) return;
    event.preventDefault();
    openSearch();
    return;
  }
  if (event.key === 'Escape' && panel && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    closeDrawer();
    return;
  }
  if (event.key === 'Tab' && panel && !document.querySelector('dialog[open]')) {
    const focusable = [...panel.querySelectorAll('button:not(:disabled), a[href], summary')]
      .filter((node) => node.getClientRects().length);
    const edge = event.shiftKey ? focusable[0] : focusable[focusable.length - 1];
    if (edge && document.activeElement === edge) {
      event.preventDefault();
      (event.shiftKey ? focusable[focusable.length - 1] : focusable[0]).focus();
    }
  }
});

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="#chapter="]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const params = new URLSearchParams(link.hash.slice(1));
  if (searchDialog.open && searchDialog.contains(link)) searchDialog.close();
  const focus = !!panel || !article.contains(link);
  closeDrawer(false);
  void go(params.get('chapter'), params.get('section'), params.get('anchor'), { focus, reset: !params.has('section') });
});
window.addEventListener('hashchange', () => { void openRoute(readRoute(), { reset: true }); });

select('open-search').addEventListener('click', openSearch);
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (searchValue()) loadSearchIndex();
    renderSearch();
  }, 115);
});

function openSync() {
  closeDrawer();
  select('auth-feedback').textContent = '';
  renderSync(store.getState());
  if (!syncDialog.open) syncDialog.showModal();
}

select('open-sync').addEventListener('click', openSync);
syncDialog.addEventListener('close', () => {
  if (syncDialog.open) return;
  importArmed = false;
  select('auth-password').value = '';
});
select('auth-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const email = String(fields.get('email')).trim();
  const password = String(fields.get('password'));
  void handleAuth(() => store.signIn(email, password), () => {
    select('auth-password').value = '';
    return '已登录。';
  });
});
select('import-local-notes').addEventListener('click', () => {
  const state = store.getState();
  if (!state.user || !state.canAnnotate || !state.localNotes) return;
  if (!importArmed) {
    importArmed = true;
    renderSync(state);
    return;
  }
  importArmed = false;
  void handleAuth(() => store.importLocal(), (count) => count
    ? '已导入 ' + count + ' 条记录。' : '暂无可导入的记录。');
});
select('cancel-local-import').addEventListener('click', () => {
  importArmed = false;
  renderSync(store.getState());
  select('import-local-notes').focus();
});
select('sign-out').addEventListener('click', () => {
  void handleAuth(() => store.signOut(), () => {
    select('auth-password').value = '';
    return '已退出登录。';
  });
});
select('sync-now').addEventListener('click', () => {
  void handleAuth(() => store.sync(), () => {
    const state = store.getState();
    return state.status === 'synced' ? '同步完成。' : syncLabels[state.status] + '。';
  });
});

function renderNoteState(state) {
  if (!state.canAnnotate || noteAccount !== state.user?.id) {
    resetSelection();
    if (noteDialog.open) noteDialog.close();
    clearNoteEditor();
  }
  if (noteAccount !== state.user?.id) importArmed = false;
  noteAccount = state.user?.id;
  renderSync(state);
  renderNotes(false, state);
}

store.subscribe(renderNoteState);
renderNoteState(store.getState());

async function init() {
  try {
    const manifest = await loadJson(courseUrl);
    if (!Array.isArray(manifest.chapters) || !manifest.chapters.length) throw new Error('没有可用文章');
    course = manifest;
    for (const chapter of course.chapters) {
      articlesById.set(chapter.id, chapter);
      searchIndex.set(chapter.id, makeChapterIndex(chapter, null));
    }
    chapterDirectory = createChapterStore(course.chapters, { defaultGroup: course.defaultGroup });
    const chapterEditor = createChapterEditor({
      dialog: chapterEditorDialog,
      store: chapterDirectory,
    });
    renderChapterList();
    chapterDirectory.subscribe(renderChapterList);
    editChapters.onclick = chapterEditor.open;
    editChapters.disabled = false;
    const sourceNote = select('course-source-note');
    sourceNote.textContent = course.sourceNote || '';
    sourceNote.hidden = !course.sourceNote;
    await openRoute(readRoute());
  } catch (error) {
    renderError('文章暂时无法加载，请重试。', init);
  }
}

void init();
