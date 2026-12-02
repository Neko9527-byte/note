const storageKey = 'gator-course:chapter-layout:v1';
const maxTitleLength = 80;

function browserStorage() {
  try { return globalThis.window?.localStorage; } catch { return null; }
}

function cleanTitle(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function readLayout(serialized, articles, defaultGroup) {
  let saved;
  try { saved = JSON.parse(serialized); } catch { /* Start with the manifest order. */ }
  const seen = new Set();

  function restore(nodes, depth) {
    if (!Array.isArray(nodes)) return [];
    const restored = [];
    for (const node of nodes) {
      if (!node || typeof node.id !== 'string' || seen.has(node.id)) continue;
      if (node.type === 'article' && depth !== 1 && articles.has(node.id)) {
        seen.add(node.id);
        restored.push({ type: 'article', id: node.id });
      } else if (node.type === 'group' && depth < 2 && !articles.has(node.id)) {
        const title = cleanTitle(node.title).slice(0, maxTitleLength);
        if (!title || !node.id) continue;
        seen.add(node.id);
        restored.push({ type: 'group', id: node.id, title, children: restore(node.children, depth + 1) });
      }
    }
    return restored;
  }

  const layout = restore(saved?.items, 0);
  placeImportedArticles(layout, articles, seen, defaultGroup);
  for (const id of articles.keys()) {
    if (!seen.has(id)) layout.push({ type: 'article', id });
  }
  return layout;
}

function placeImportedArticles(layout, articles, seen, group) {
  if (!Array.isArray(group?.children)) return;
  const id = cleanTitle(group.id);
  const title = cleanTitle(group.title).slice(0, maxTitleLength);
  if (!id || !title) return;

  function insertGroup(siblings, preferredId, name, index = siblings.length) {
    let id = preferredId;
    for (let suffix = 2; seen.has(id) || articles.has(id); suffix++) id = preferredId + '-' + suffix;
    const node = { type: 'group', id, title: name, children: [] };
    siblings.splice(index, 0, node);
    seen.add(id);
    return node;
  }

  const folders = layout.filter((node) => node.type === 'group');
  let folder = folders.find((node) => node.id === id) || folders.find((node) => node.title === title);
  const nested = !folder && folders.flatMap((node) => node.children).find((node) => node.title === title);
  for (const section of group.children) {
    const childId = cleanTitle(section?.id);
    const childTitle = cleanTitle(section?.title).slice(0, maxTitleLength);
    if (!childId || !childTitle || !Array.isArray(section.articleIds)) continue;

    const missing = [...new Set(section.articleIds)].filter((id) => articles.has(id) && !seen.has(id));
    if (!missing.length) continue;

    const savedDestination = find(layout, childId);
    let destination = nested || (savedDestination?.depth === 1 && savedDestination.node.type === 'group'
      ? savedDestination.node
      : null);
    if (!destination) {
      const firstArticle = layout.findIndex((node) => node.type === 'article');
      folder ||= insertGroup(layout, id, title, firstArticle < 0 ? layout.length : firstArticle);
      destination = folder.children.find((node) => node.title === childTitle)
        || insertGroup(folder.children, childId, childTitle);
    }
    for (const articleId of missing) {
      destination.children.push({ type: 'article', id: articleId });
      seen.add(articleId);
    }
  }
}

function find(nodes, id, depth = 0) {
  for (const node of nodes) {
    if (node.id === id) return { node, depth, siblings: nodes };
    if (node.type === 'group') {
      const found = find(node.children, id, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function requireTitle(value) {
  const title = cleanTitle(value);
  if (!title) throw new Error('请输入章节名称。');
  if (title.length > maxTitleLength) throw new Error('章节名称最多 80 个字符。');
  return title;
}

export function createChapterStore(chapters, { storage = browserStorage(), defaultGroup } = {}) {
  const articles = new Map(chapters.map((chapter) => [chapter.id, chapter]));
  const listeners = new Set();
  let persisted = !!storage;
  let saved;
  try { saved = storage?.getItem(storageKey); } catch { persisted = false; }
  let layout = readLayout(saved, articles, defaultGroup);

  function notify() {
    for (const listener of listeners) listener();
  }

  function save() {
    try {
      storage?.setItem(storageKey, JSON.stringify({ items: layout }));
      persisted = !!storage;
    } catch {
      persisted = false;
    }
    notify();
  }

  function getTree(nodes = layout) {
    return nodes.map((node) => node.type === 'article'
      ? { ...node, title: articles.get(node.id).title }
      : { ...node, children: getTree(node.children) });
  }

  function getOrder(nodes = layout) {
    return nodes.flatMap((node) => node.type === 'article' ? [node.id] : getOrder(node.children));
  }

  function requireGroup(id) {
    const target = find(layout, id);
    if (target?.node.type !== 'group') throw new Error('找不到这个章节。');
    return target;
  }

  function addGroup(parentId, name) {
    const title = requireTitle(name);
    const parent = parentId === null ? null : requireGroup(parentId);
    if (parent && parent.depth !== 0) throw new Error('请在一级章下新建二级章。');
    const siblings = parent ? parent.node.children : layout;
    const firstArticle = parent ? -1 : layout.findIndex((node) => node.type === 'article');
    let id;
    do {
      const unique = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
      id = 'folder-' + unique;
    } while (articles.has(id) || find(layout, id));
    siblings.splice(firstArticle < 0 ? siblings.length : firstArticle, 0, { type: 'group', id, title, children: [] });
    save();
    return id;
  }

  function renameGroup(id, name) {
    const { node } = requireGroup(id);
    const title = requireTitle(name);
    if (node.title === title) return false;
    node.title = title;
    save();
    return true;
  }

  function move(id, parentId, index) {
    const current = find(layout, id);
    if (!current) throw new Error('找不到要移动的内容。');
    const parent = parentId === null ? null : requireGroup(parentId);
    if (current.node.type === 'article') {
      if (parent && parent.depth !== 1) throw new Error('文章只能放入二级章或移回未归类。');
    } else if (current.depth === 0 ? parent : parent?.depth !== 0) {
      throw new Error('一级章留在目录顶层，二级章可在一级章之间移动。');
    }

    const target = parent ? parent.node.children : layout;
    const sameParent = current.siblings === target;
    const lastPosition = target.length - Number(sameParent);
    const position = index ?? lastPosition;
    if (!Number.isInteger(position) || position < 0 || position > lastPosition) {
      throw new Error('请选择有效的插入位置。');
    }
    const currentPosition = current.siblings.indexOf(current.node);
    if (sameParent && currentPosition === position) return false;

    current.siblings.splice(currentPosition, 1);
    target.splice(position, 0, current.node);
    save();
    return true;
  }

  if (storage) {
    globalThis.window?.addEventListener('storage', (event) => {
      if (event.storageArea !== storage || (event.key !== storageKey && event.key !== null)) return;
      layout = readLayout(event.newValue, articles, defaultGroup);
      persisted = true;
      notify();
    });
  }

  return {
    getTree: () => getTree(),
    getOrder: () => getOrder(),
    getState: () => ({ persisted }),
    addGroup,
    renameGroup,
    move,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
