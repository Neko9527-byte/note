import { element } from './course-reader.js';
import { createChapterDrag } from './chapter-drag.js';

function control(label, action, className = 'secondary-button') {
  const button = element('button', className, label);
  button.type = 'button';
  button.dataset.editorAction = action;
  return button;
}

function field(labelText, input) {
  const label = element('label', 'chapter-editor__field', labelText);
  label.append(input);
  return label;
}

function option(select, value, text) {
  const item = element('option', '', text);
  item.value = value;
  select.append(item);
}

export function createChapterEditor({ dialog, store }) {
  const collapsed = new Set();
  const title = element('h2', '', '管理目录');
  const header = element('header', 'chapter-editor__header');
  const finish = control('完成', 'close', 'primary-button');
  const status = element('p', 'chapter-editor__status');
  const toolbar = element('div', 'chapter-editor__toolbar');
  const addRoot = control('新建一级章', 'add-root');
  const dragHelp = element('p', 'chapter-editor__drag-help', '拖动手柄排序，拖到章节上可移入。');
  const rootZone = element('div', 'chapter-editor__root-drop', '拖到这里移回未归类');
  const list = element('ul', 'chapter-editor__list');
  const treePane = element('div', 'chapter-editor__tree-pane');
  const editorPane = element('div', 'chapter-editor__editor-pane');
  const treeRoot = element('div', 'chapter-editor__tree-root');
  const items = new Map();
  let root = [];
  let editing = false;
  let backTo = null;

  title.id = 'chapter-editor-title';
  dialog.classList.add('modal', 'chapter-editor');
  dialog.setAttribute('aria-labelledby', title.id);
  status.setAttribute('role', 'status');
  header.append(title, finish);
  rootZone.setAttribute('aria-hidden', 'true');
  toolbar.append(addRoot, dragHelp, rootZone);
  treePane.append(list);
  treeRoot.append(toolbar, treePane);
  editorPane.hidden = true;
  dialog.replaceChildren(header, status, treeRoot, editorPane);

  function setStatus(message = '') {
    const persisted = store.getState().persisted;
    status.textContent = persisted ? message : '浏览器暂时无法保存目录。刷新页面后，本次调整可能丢失。';
    status.classList.toggle('chapter-editor__status--error', !persisted);
  }

  function rowControl(row, action, text, titleText) {
    const button = control(text, action, 'chapter-editor__action');
    button.dataset.editorItemId = row.id;
    button.setAttribute('aria-label', titleText);
    return button;
  }

  function makeItem(node, parentId, level) {
    const item = element('li', 'chapter-editor__item');
    const row = element('div', 'chapter-editor__row');
    const rowMain = element('div', 'chapter-editor__row-main');
    const name = element('span', 'chapter-editor__name', node.title);
    const actions = element('div', 'chapter-editor__row-actions');
    const grip = rowControl(node, 'move', '', `移动「${node.title}」`);
    const info = { node, parentId, level: node.type === 'article' ? 3 : level };
    item.dataset.editorItem = node.id;
    item.dataset.level = node.type === 'group' ? level : 'article';
    row.dataset.dragRow = node.id;
    grip.classList.add('chapter-editor__drag-handle');
    grip.dataset.dragHandle = '';
    grip.title = '拖动排序，点击可选择位置';
    rowMain.append(grip);
    items.set(node.id, info);
    if (node.type === 'group') {
      const toggle = element('button', 'chapter-editor__label');
      const branch = element('ul', 'chapter-editor__list chapter-editor__branch');
      const levelLabel = element('span', 'chapter-editor__level', level === 1 ? '一级章' : '二级章');
      toggle.type = 'button';
      toggle.append(levelLabel, name);
      toggle.dataset.editorGroup = node.id;
      branch.id = `chapter-editor-branch-${node.id}`;
      toggle.setAttribute('aria-controls', branch.id);
      branch.hidden = collapsed.has(node.id);
      toggle.setAttribute('aria-expanded', String(!branch.hidden));
      info.setExpanded = (expanded) => {
        branch.hidden = !expanded;
        if (expanded) collapsed.delete(node.id);
        else collapsed.add(node.id);
        toggle.setAttribute('aria-expanded', String(expanded));
      };
      toggle.addEventListener('click', () => info.setExpanded(branch.hidden));
      for (const child of node.children) branch.append(makeItem(child, node.id, level + 1));
      if (level === 1) {
        actions.append(rowControl(node, 'add-child', '新建二级章', `在「${node.title}」中新建二级章`));
      }
      actions.append(rowControl(node, 'rename', '改名', `修改「${node.title}」的名称`));
      rowMain.append(toggle);
      item.append(row, branch);
    } else {
      rowMain.append(name);
      item.append(row);
    }
    row.append(rowMain);
    if (actions.children.length) row.append(actions);
    return item;
  }

  function renderTree() {
    drag.cancel();
    root = store.getTree();
    items.clear();
    list.replaceChildren(...root.map(node => makeItem(node, null, 1)));
  }

  function restoreFocus(target) {
    const id = target?.dataset.editorItemId;
    const action = target?.dataset.editorAction;
    const replacement = id && Array.from(list.querySelectorAll('[data-editor-item-id]')).find(
      button => button.dataset.editorItemId === id && button.dataset.editorAction === action,
    );
    (replacement || addRoot).focus({ preventScroll: !replacement });
  }

  function showTree({ render = false, message = '', groupId } = {}) {
    editing = false;
    editorPane.hidden = true;
    editorPane.replaceChildren();
    treeRoot.hidden = false;
    if (render) renderTree();
    setStatus(message);
    const newGroup = groupId && Array.from(list.querySelectorAll('[data-editor-group]')).find(
      button => button.dataset.editorGroup === groupId,
    );
    if (newGroup) newGroup.focus();
    else if (backTo) restoreFocus(backTo);
    backTo = null;
  }

  function showForm(trigger, heading, fields, submitText, submit) {
    drag.cancel();
    editing = true;
    backTo = trigger;
    const form = element('form', 'chapter-editor__form');
    const error = element('p', 'chapter-editor__form-error');
    const actions = element('div', 'modal-actions');
    const save = element('button', 'primary-button', submitText);
    save.type = 'submit';
    save.dataset.editorSubmit = '';
    error.setAttribute('role', 'alert');
    actions.append(control('取消', 'cancel'), save);
    form.append(element('h3', '', heading), ...fields, error, actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      try {
        showTree({ render: true, ...submit() });
      } catch (failure) {
        error.textContent = failure?.message || '调整目录失败，请重试。';
      }
    });
    setStatus();
    treeRoot.hidden = true;
    editorPane.replaceChildren(form);
    editorPane.hidden = false;
    form.querySelector('input, select').focus();
  }

  function editName(trigger, item, intent) {
    const input = element('input');
    input.id = 'chapter-editor-name';
    input.type = 'text';
    input.required = true;
    input.maxLength = 80;
    if (intent === 'rename') input.value = item.node.title;
    const heading = intent === 'rename' ? '修改章节名称'
      : item ? `在「${item.node.title}」中新建二级章` : '新建一级章';
    showForm(trigger, heading, [field('章节名称', input)], '保存', () => {
      if (intent === 'rename') {
        return { message: store.renameGroup(item.node.id, input.value) ? '已改名' : '' };
      }
      const groupId = store.addGroup(item?.node.id ?? null, input.value);
      if (item) collapsed.delete(item.node.id);
      return { groupId, message: item ? '已新建二级章' : '已新建一级章' };
    });
    if (intent === 'rename') input.select();
  }

  function editPosition(trigger, item) {
    const destination = element('select');
    const position = element('select');
    const isArticle = item.node.type === 'article';
    const groups = root.filter(node => node.type === 'group');
    destination.id = 'chapter-editor-destination';
    position.id = 'chapter-editor-position';
    if (isArticle || item.level === 1) {
      option(destination, '', isArticle ? '未归类（目录顶层）' : '目录顶层');
    }
    for (const group of groups) {
      if (isArticle) {
        for (const child of group.children) option(destination, child.id, `${group.title} / ${child.title}`);
      } else if (item.level === 2) {
        option(destination, group.id, group.title);
      }
    }
    destination.value = item.parentId ?? '';

    function renderPositions() {
      const siblings = destination.value ? items.get(destination.value).node.children : root;
      const rest = siblings.filter(node => node.id !== item.node.id);
      position.replaceChildren();
      option(position, 0, rest.length ? '最前面' : '唯一位置');
      for (const [index, node] of rest.entries()) {
        option(position, index + 1, `在「${node.title}」后面`);
      }
      const sameParent = destination.value === (item.parentId ?? '');
      position.value = String(sameParent ? siblings.findIndex(node => node.id === item.node.id) : rest.length);
    }

    renderPositions();
    destination.addEventListener('change', renderPositions);
    showForm(trigger, `移动「${item.node.title}」`, [field('移到', destination), field('位置', position)], '移动', () => {
      const parentId = destination.value || null;
      const changed = store.move(item.node.id, parentId, Number(position.value));
      revealDestination(parentId);
      return { message: changed ? '已调整目录顺序' : '' };
    });
  }

  function revealDestination(parentId) {
    if (!parentId) return;
    const parent = items.get(parentId);
    collapsed.delete(parentId);
    collapsed.delete(parent?.parentId);
  }

  const drag = createChapterDrag({
    dialog,
    pane: treePane,
    rootZone,
    getItem: (id) => items.get(id),
    getSiblings: (parentId) => parentId === null ? root : items.get(parentId)?.node.children || [],
    expandGroup: (id) => items.get(id)?.setExpanded?.(true),
    onDrop(id, parentId, position) {
      try {
        const wasGrouped = items.get(id)?.parentId != null;
        revealDestination(parentId);
        if (!store.move(id, parentId, position)) return;
        const message = parentId ? '已移动到「' + items.get(parentId).node.title + '」'
          : wasGrouped ? '已移回未归类' : '已调整目录顺序';
        setStatus(message);
      } catch (error) {
        setStatus(error.message || '移动失败，请重试。');
      }
    },
  });

  dialog.addEventListener('click', event => {
    const trigger = event.target.closest('[data-editor-action]');
    if (!trigger) return;
    const action = trigger.dataset.editorAction;
    const item = items.get(trigger.dataset.editorItemId);
    if (action === 'close') dialog.close();
    if (action === 'cancel') showTree({ render: true });
    if (action === 'add-root' || action === 'add-child' || action === 'rename') editName(trigger, item, action);
    if (action === 'move') editPosition(trigger, item);
  });
  dialog.addEventListener('cancel', event => {
    if (!editing) return;
    event.preventDefault();
    showTree({ render: true });
  });
  store.subscribe(() => {
    if (dialog.open && !editing) {
      const focused = document.activeElement;
      renderTree();
      setStatus();
      if (focused?.dataset.editorItemId) restoreFocus(focused);
    }
  });

  return {
    open() {
      if (dialog.open) return;
      backTo = null;
      showTree({ render: true });
      dialog.showModal();
      addRoot.focus();
    },
  };
}
