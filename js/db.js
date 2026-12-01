/* 本地数据库：IndexedDB
   - 正常模式与私密模式各用一个独立的库，互不相通
   - items：元数据 + 缩小后的缩略图（列表读取很轻）
   - media：原始视频 / 图片 Blob（只在打开详情时读取）
   - groups：连接分组（两段及以上共用关键词）
   - kwcats：关键词类别（用户自定义归类，仅存本机）
   所有数据仅保存在当前浏览器，不会发起任何网络请求。 */

const DB_NAME = 'yingxia-vault';
const PRIVATE_DB_NAME = 'yingxia-vault-private';
const DB_VERSION = 3;
const TRASH_DAYS = 7;

let activeName = DB_NAME;
let dbPromise = null;

export function databaseName(space) {
  return space === 'private' ? PRIVATE_DB_NAME : DB_NAME;
}

/* 切换数据空间：先关闭旧连接，再让后续操作打开新库 */
export async function switchSpace(space) {
  const name = databaseName(space);
  if (name === activeName) return;

  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch (err) { /* 连接本来就没打开成功，忽略 */ }
  }
  dbPromise = null;
  activeName = name;
}

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(activeName, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('items')) {
        const store = db.createObjectStore('items', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
        store.createIndex('pinned', 'pinned');
      }
      if (!db.objectStoreNames.contains('media')) {
        db.createObjectStore('media', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('groups')) {
        const groups = db.createObjectStore('groups', { keyPath: 'id' });
        groups.createIndex('createdAt', 'createdAt');
        groups.createIndex('pinned', 'pinned');
      }
      if (!db.objectStoreNames.contains('kwcats')) {
        db.createObjectStore('kwcats', { keyPath: 'id' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('无法打开本地数据库'));
    req.onblocked = () => reject(new Error('本地数据库被其他页面占用，请关闭其他影匣页面后重试'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });

  return dbPromise;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('本地数据库写入失败'));
    tx.onabort = () => reject(tx.error || new Error('本地数据库操作被中止'));
  });
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/* 影像流只读取未删除的记录，已删除的进回收站 */
export async function listItems() {
  const db = await openDB();
  const tx = db.transaction('items', 'readonly');
  const all = await request(tx.objectStore('items').getAll());
  return (Array.isArray(all) ? all : []).filter((item) => item && !item.deletedAt);
}

export async function listDeletedItems() {
  const db = await openDB();
  const tx = db.transaction('items', 'readonly');
  const all = await request(tx.objectStore('items').getAll());
  return (Array.isArray(all) ? all : [])
    .filter((item) => item && item.deletedAt)
    .sort((a, b) => b.deletedAt - a.deletedAt);
}

export async function getItem(id) {
  const db = await openDB();
  const tx = db.transaction('items', 'readonly');
  return request(tx.objectStore('items').get(id));
}

export async function getMedia(id) {
  const db = await openDB();
  const tx = db.transaction('media', 'readonly');
  const record = await request(tx.objectStore('media').get(id));
  return record ? record.blob : null;
}

export async function saveItem(item, blob) {
  const db = await openDB();
  const tx = db.transaction(['items', 'media'], 'readwrite');
  tx.objectStore('items').put(item);
  tx.objectStore('media').put({ id: item.id, blob });
  await done(tx);
  return item;
}

export async function updateItem(id, patch) {
  const db = await openDB();
  const tx = db.transaction('items', 'readwrite');
  const store = tx.objectStore('items');
  const current = await request(store.get(id));
  if (!current) return null;
  const next = Object.assign({}, current, patch, { id });
  store.put(next);
  await done(tx);
  return next;
}

export async function listGroups() {
  const db = await openDB();
  const tx = db.transaction('groups', 'readonly');
  const all = await request(tx.objectStore('groups').getAll());
  return Array.isArray(all) ? all : [];
}

export async function saveGroup(group) {
  const db = await openDB();
  const tx = db.transaction('groups', 'readwrite');
  tx.objectStore('groups').put(group);
  await done(tx);
  return group;
}

export async function updateGroup(id, patch) {
  const db = await openDB();
  const tx = db.transaction('groups', 'readwrite');
  const store = tx.objectStore('groups');
  const current = await request(store.get(id));
  if (!current) return null;
  const next = Object.assign({}, current, patch, { id });
  store.put(next);
  await done(tx);
  return next;
}

export async function deleteGroup(id) {
  const db = await openDB();
  const tx = db.transaction('groups', 'readwrite');
  tx.objectStore('groups').delete(id);
  await done(tx);
}

export async function deleteItem(id) {
  const db = await openDB();
  const tx = db.transaction(['items', 'media'], 'readwrite');
  tx.objectStore('items').delete(id);
  tx.objectStore('media').delete(id);
  await done(tx);
}

/* 软删除：记录 deletedAt，原文件暂时留在 media 里，便于恢复 */
export async function softDeleteItem(id, deletedAt = Date.now()) {
  const db = await openDB();
  const tx = db.transaction('items', 'readwrite');
  const store = tx.objectStore('items');
  const current = await request(store.get(id));
  if (!current) return null;
  const next = Object.assign({}, current, { deletedAt, pinned: false, pinnedAt: 0 });
  store.put(next);
  await done(tx);
  return next;
}

export async function restoreItem(id) {
  const db = await openDB();
  const tx = db.transaction('items', 'readwrite');
  const store = tx.objectStore('items');
  const current = await request(store.get(id));
  if (!current) return null;
  const next = Object.assign({}, current, { deletedAt: 0 });
  store.put(next);
  await done(tx);
  return next;
}

/* 清掉回收站里超过保留期的记录，返回清理数量 */
export async function purgeExpiredTrash(days = TRASH_DAYS) {
  const db = await openDB();
  const tx = db.transaction('items', 'readonly');
  const all = await request(tx.objectStore('items').getAll());
  const cutoff = Date.now() - days * 86400000;
  const expired = (Array.isArray(all) ? all : [])
    .filter((item) => item && item.deletedAt && item.deletedAt < cutoff)
    .map((item) => item.id);
  if (!expired.length) return 0;

  const tx2 = db.transaction(['items', 'media'], 'readwrite');
  for (const id of expired) {
    tx2.objectStore('items').delete(id);
    tx2.objectStore('media').delete(id);
  }
  await done(tx2);
  return expired.length;
}

export async function listKwCats() {
  const db = await openDB();
  const tx = db.transaction('kwcats', 'readonly');
  const all = await request(tx.objectStore('kwcats').getAll());
  return Array.isArray(all) ? all : [];
}

export async function saveKwCat(cat) {
  const db = await openDB();
  const tx = db.transaction('kwcats', 'readwrite');
  tx.objectStore('kwcats').put(cat);
  await done(tx);
  return cat;
}

export async function updateKwCat(id, patch) {
  const db = await openDB();
  const tx = db.transaction('kwcats', 'readwrite');
  const store = tx.objectStore('kwcats');
  const current = await request(store.get(id));
  if (!current) return null;
  const next = Object.assign({}, current, patch, { id });
  store.put(next);
  await done(tx);
  return next;
}

export async function deleteKwCat(id) {
  const db = await openDB();
  const tx = db.transaction('kwcats', 'readwrite');
  tx.objectStore('kwcats').delete(id);
  await done(tx);
}

export async function clearAll() {
  const db = await openDB();
  const tx = db.transaction(['items', 'media', 'groups', 'kwcats'], 'readwrite');
  tx.objectStore('items').clear();
  tx.objectStore('media').clear();
  tx.objectStore('groups').clear();
  tx.objectStore('kwcats').clear();
  await done(tx);
}

/* 忘记密码时使用：连私密空间一起销毁，避免重设密码后私密内容被重新打开 */
export async function resetAllSpaces() {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch (err) { /* 忽略 */ }
  }
  dbPromise = null;
  activeName = DB_NAME;

  for (const name of [DB_NAME, PRIVATE_DB_NAME]) {
    await new Promise((resolve) => {
      let req;
      try {
        req = indexedDB.deleteDatabase(name);
      } catch (err) {
        resolve();
        return;
      }
      const finish = () => resolve();
      req.onsuccess = finish;
      req.onerror = finish;
      req.onblocked = finish;
    });
  }
}

export async function storageInfo() {
  const info = { usage: 0, quota: 0, supported: false };
  if (!navigator.storage || !navigator.storage.estimate) return info;
  info.supported = true;
  try {
    const est = await navigator.storage.estimate();
    info.usage = est.usage || 0;
    info.quota = est.quota || 0;
  } catch (err) { /* 忽略统计失败 */ }
  return info;
}
