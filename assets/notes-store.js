import { syncConfig } from '../sync-config.js?v=2';

const storagePrefix = 'gator.study.notes.v1:';
const supabaseScript = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js';
const supabaseIntegrity = 'sha384-A97u3Qnt9GZHURO9YJZRe7VQgGUeFzcv6I1oIGnUTxQrCxnpQMwR0/G8F2zt9abZ';
const pageSize = 250;
const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;

let sdkPromise;

function loadSupabase() {
  if (window.supabase?.createClient) return Promise.resolve(window.supabase);
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = supabaseScript;
    script.integrity = supabaseIntegrity;
    script.crossOrigin = 'anonymous';
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('暂时连不上同步服务，请稍后重试。'));
    };
    const timeout = setTimeout(fail, 12000);
    script.onload = () => {
      if (!window.supabase?.createClient) {
        fail();
        return;
      }
      clearTimeout(timeout);
      resolve(window.supabase);
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => {
    sdkPromise = null;
    throw error;
  });

  return sdkPromise;
}

function getProject() {
  const key = syncConfig.publishableKey.trim();
  if (!syncConfig.url.trim() || !key) return null;
  try {
    const url = new URL(syncConfig.url);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) return null;
    if (key.startsWith('sb_publishable_')) return { url: url.origin, key };
    const jwtPayload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    if (JSON.parse(atob(jwtPayload)).role === 'anon') return { url: url.origin, key };
  } catch {
    // A blank or invalid public configuration leaves local saving available.
  }
  return null;
}

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function userMessage(error) {
  switch (error.code) {
    case 'invalid_credentials': return '邮箱或密码有误。';
    case 'email_not_confirmed': return '请先通过邮箱里的链接确认账号。';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return '请求过于频繁，请稍后重试。';
    default: return '连接同步服务失败，请稍后重试。';
  }
}

function equalNote(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && equalNote(left[key], right[key]));
}

export function createNotesStore() {
  const project = getProject();
  const projectKey = project ? encodeURIComponent(project.url) : '';
  const localScope = `${storagePrefix}local:`;
  const listeners = new Set();
  const unpersisted = new Map();

  function read(key) {
    if (unpersisted.has(key)) return unpersisted.get(key);
    try {
      return JSON.parse(window.localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  function write(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(value));
      unpersisted.delete(key);
      return true;
    } catch {
      unpersisted.set(key, value);
      return false;
    }
  }

  function entries(scope) {
    const keys = new Set(unpersisted.keys());
    try {
      const storage = window.localStorage;
      for (let index = 0; index < storage.length; index += 1) keys.add(storage.key(index));
    } catch {
      // Keep annotations accessible in the current tab when storage is blocked.
    }
    return [...keys].filter(key => key?.startsWith(scope)).map(read).filter(Boolean);
  }

  let user = null;
  let authenticated = false;
  let authEvent = 0;
  let verification;
  let status = project ? 'loading' : 'local';
  let cloudError = null;
  let client;
  let connecting;
  let syncTask;
  let syncRequested = false;

  const accountScope = id => `${storagePrefix}account:${projectKey}:${id}:`;
  const activeScope = () => user ? accountScope(user.id) : project ? null : localScope;
  const localEntries = () => entries(localScope)
    .filter(entry => !entry.deleted && uuidPattern.test(entry.id) && entry.note?.id === entry.id);

  function writableScope() {
    const scope = activeScope();
    if (!scope) throw new Error('请先登录私人笔记账号。');
    return scope;
  }

  function getState() {
    const storageError = unpersisted.size ? '浏览器暂时无法保存部分批注。请保留此页面，并检查浏览器的存储设置。' : null;
    return {
      configured: Boolean(project),
      canAnnotate: Boolean(activeScope()),
      localNotes: user ? localEntries().length : 0,
      user,
      status: storageError ? 'error' : status,
      error: storageError || cloudError,
    };
  }

  function emit() {
    const state = getState();
    for (const listener of listeners) listener(state);
  }

  function setStatus(nextStatus, error = null) {
    if (status === nextStatus && cloudError === error) return;
    status = nextStatus;
    cloudError = error;
    emit();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function list(chapterId) {
    const scope = activeScope();
    if (!scope) return [];
    return entries(scope)
      .filter(entry => !entry.deleted && (!chapterId || entry.note.chapterId === chapterId))
      .map(entry => entry.note)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  function save(input) {
    const scope = writableScope();
    if (!input?.chapterId || typeof input.chapterId !== 'string') throw new Error('缺少批注所属章节。');
    if (input.id && !uuidPattern.test(input.id)) throw new Error('批注编号不正确。');

    const id = input.id || newId();
    const previous = read(scope + id);
    if (previous?.deleted) throw new Error('这条批注已经删除。');

    const now = new Date().toISOString();
    const note = JSON.parse(JSON.stringify({ ...previous?.note, ...input, id, createdAt: previous?.note?.createdAt || now, updatedAt: now }));
    write(scope + id, { id, note, deleted: false, version: previous?.version || 0, mutation: newId() });
    emit();
    if (user) void sync();
    return note;
  }

  function remove(id) {
    const scope = writableScope();
    const previous = read(scope + id);
    if (!previous || previous.deleted) return;

    if (user) write(scope + id, { id, note: null, deleted: true, version: previous.version, mutation: newId() });
    else write(scope + id, null);
    emit();
    if (user) void sync();
  }

  async function applySession(session) {
    const nextUser = session?.user ? { id: session.user.id, email: session.user.email } : null;
    if (!nextUser) {
      const changed = !authenticated || user || verification;
      verification = null;
      authenticated = true;
      user = null;
      if (changed) {
        status = 'local';
        cloudError = null;
        emit();
      }
      return false;
    }
    if (user?.id === nextUser.id) return true;
    if (verification?.id === nextUser.id) return verification.task;

    user = null;
    authenticated = false;
    const check = { id: nextUser.id };
    verification = check;
    check.task = Promise.resolve().then(async () => {
      try {
        const { data, error } = await client.rpc('gator_is_note_owner');
        if (verification !== check) return false;
        if (error) throw error;
        authenticated = true;
        user = data === true ? nextUser : null;
        status = user ? 'syncing' : 'local';
        cloudError = null;
        emit();
        return Boolean(user);
      } catch {
        if (verification !== check) return false;
        const message = '暂时无法验证私人笔记权限，请稍后重试。';
        setStatus(navigator.onLine ? 'error' : 'offline', message);
        throw new Error(message);
      } finally {
        if (verification === check) verification = null;
      }
    });
    setStatus('loading');
    return check.task;
  }

  async function connect() {
    if (!project) throw new Error('跨设备同步尚未配置。');
    if (client && authenticated) return client;
    if (connecting) return connecting;

    connecting = (async () => {
      if (!client) {
        const sdk = await loadSupabase();
        client = sdk.createClient(project.url, project.key, {
          auth: { storageKey: `gator-study-auth:${projectKey}`, flowType: 'implicit' },
        });
        client.auth.onAuthStateChange((event, session) => {
          if (event === 'INITIAL_SESSION') return;
          const seen = ++authEvent;
          if (!session) {
            void applySession(null);
            return;
          }
          if (verification && verification.id !== session.user.id) verification = null;
          if (user && user.id !== session.user.id) {
            user = null;
            authenticated = false;
            setStatus('loading');
          }
          setTimeout(async () => {
            if (seen !== authEvent) return;
            try {
              if (await applySession(session)) void sync();
            } catch {
              // applySession reports verification errors through the store state.
            }
          }, 0);
        });
      }
      const seen = authEvent;
      const { data, error } = await client.auth.getSession();
      if (seen === authEvent) {
        if (error) throw new Error(userMessage(error));
        await applySession(data.session);
      }
      return client;
    })().finally(() => {
      connecting = null;
    });

    return connecting;
  }

  async function signIn(email, password) {
    const supabase = await connect();
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(userMessage(error));
    if (!await applySession(data.session)) throw new Error('这个账号未开通私人笔记。');
    void sync();
  }

  async function signOut() {
    const supabase = await connect();
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw new Error(userMessage(error));
    await applySession(null);
  }

  async function importLocal() {
    if (!user) throw new Error('请先登录私人笔记账号。');
    if (!navigator.onLine) throw new Error('请联网后再导入本机笔记。');
    const userId = user.id;
    const scope = accountScope(userId);
    await sync();
    if (user?.id !== userId || status !== 'synced') {
      throw new Error('请先完成同步，再导入本机笔记。');
    }

    const candidates = [];
    for (const entry of localEntries()) {
      const key = scope + entry.id;
      const existing = read(key);
      if (existing) {
        if (!existing.deleted && equalNote(existing.note, entry.note)) candidates.push(entry);
      } else if (write(key, entry)) {
        candidates.push(entry);
      } else {
        // Keep the original when the account copy cannot be saved on this device.
        unpersisted.delete(key);
      }
    }
    if (!candidates.length) return 0;

    emit();
    await sync();
    if (user?.id !== userId || status !== 'synced') {
      throw new Error('本机笔记仍在，请完成同步后重试导入。');
    }

    let imported = 0;
    for (const entry of candidates) {
      const localKey = localScope + entry.id;
      const original = read(localKey);
      const accountKey = scope + entry.id;
      const synced = read(accountKey);
      if (!original || original.mutation !== entry.mutation || synced?.deleted || synced?.mutation
          || !synced?.version || unpersisted.has(accountKey) || !equalNote(synced.note, entry.note)) continue;
      if (write(localKey, null)) imported += 1;
      else unpersisted.set(localKey, original);
    }
    emit();
    return imported;
  }

  function applyRemote(scope, row) {
    const id = row.note_id;
    write(scope + id, { id, note: row.note, deleted: row.deleted, version: row.revision, mutation: null });
  }

  async function uploadPending(supabase, userId, scope) {
    for (const entry of entries(scope)) {
      if (user?.id !== userId) return;
      if (!entry.mutation || read(scope + entry.id)?.mutation !== entry.mutation) continue;

      const { data: row, error } = await supabase.rpc('gator_apply_note', {
        p_user_id: userId,
        p_note_id: entry.id,
        p_note: entry.note,
        p_deleted: entry.deleted,
        p_expected_revision: entry.version,
        p_mutation_id: entry.mutation,
      });
      if (user?.id !== userId) return;
      if (error) throw error;

      const current = read(scope + entry.id);
      const applied = row.mutation_id === entry.mutation;
      if (current?.mutation !== entry.mutation) {
        if (applied && current?.mutation && current.version < row.revision) {
          write(scope + entry.id, { ...current, version: row.revision });
        }
        continue;
      }

      if (!applied && !row.deleted && !entry.deleted) {
        const id = newId();
        const copy = { ...entry, id, note: { ...entry.note, id }, version: 0, mutation: newId() };
        write(scope + id, copy);
        syncRequested = true;
      }
      applyRemote(scope, row);
    }
  }

  async function downloadNotes(supabase, userId, scope) {
    let lastId;
    do {
      let query = supabase.from('gator_study_notes').select('note_id, note, deleted, revision')
        .eq('user_id', userId).order('note_id').limit(pageSize);
      if (lastId) query = query.gt('note_id', lastId);
      const { data, error } = await query;
      if (user?.id !== userId) return;
      if (error) throw error;

      for (const row of data) {
        const current = read(scope + row.note_id);
        if (!current || (!current.mutation && row.revision > current.version)) applyRemote(scope, row);
      }
      lastId = data.length === pageSize ? data.at(-1).note_id : null;
    } while (lastId);
  }

  async function syncOnce() {
    const initialId = user?.id;
    if (!navigator.onLine) {
      if (user || !authenticated) setStatus('offline');
      return;
    }

    try {
      const supabase = await connect();
      if (!user) return;
      const userId = user.id;
      const scope = accountScope(userId);
      setStatus('syncing');
      await uploadPending(supabase, userId, scope);
      if (user?.id !== userId) return;
      await downloadNotes(supabase, userId, scope);
      if (user?.id === userId) setStatus('synced');
    } catch {
      if (user?.id !== initialId && initialId) return;
      if (!user && cloudError) return;
      if (navigator.onLine) setStatus('error', '同步暂未完成。本机批注会在重新连接后继续同步。');
      else setStatus('offline');
    }
  }

  function sync() {
    if (!project) return Promise.resolve();
    syncRequested = true;
    if (!syncTask) {
      syncTask = Promise.resolve().then(async () => {
        while (syncRequested) {
          syncRequested = false;
          await syncOnce();
        }
      }).finally(() => {
        syncTask = null;
      });
    }
    return syncTask;
  }

  window.addEventListener('storage', event => {
    const scope = activeScope();
    if (!scope) return;
    if (event.key && !event.key.startsWith(scope) && !(user && event.key.startsWith(localScope))) return;
    emit();
    if (user && entries(scope).some(entry => entry.mutation)) void sync();
  });

  if (project) {
    window.addEventListener('online', sync);
    window.addEventListener('offline', () => {
      if (user || !authenticated) setStatus('offline');
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && user) void sync();
    });
    window.setInterval(() => {
      if (!document.hidden && user) void sync();
    }, 30000);
    void sync();
  }

  return { getState, subscribe, list, save, remove, signIn, signOut, sync, importLocal };
}
