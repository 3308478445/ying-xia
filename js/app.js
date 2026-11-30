import {
  listItems, getMedia, saveItem, updateItem, deleteItem, clearAll,
  listGroups, saveGroup, updateGroup, deleteGroup,
  listKwCats, saveKwCat, updateKwCat, deleteKwCat,
  storageInfo, requestPersist
} from './db.js';
import { analyzeImage, analyzeVideo, fmtBytes, fmtDur, thumbFromVideo, thumbFromImageFile } from './media.js';
import { probeVideoFile } from './mp4.js';
import {
  PIN_LENGTH, hasPasscode, createPasscode, verifyPasscode, removePasscode, passcodeCreatedAt,
  attemptState, registerFailure, resetAttempts, autoLockEnabled, setAutoLock,
} from './lock.js';

const $ = (sel, root = document) => root.querySelector(sel);

const IS_APP = typeof window.AndroidBridge !== 'undefined';
const SWIPE_DIR_KEY = 'yingxia.swipeDirection';
const MEDIA_SIZE_KEY = 'yingxia.mediaSize';
const MEDIA_SIZES = [
  { id: 'small', label: '小', hint: '一屏看更多', bubble: 210, height: 220 },
  { id: 'medium', label: '中', hint: '默认', bubble: 260, height: 300 },
  { id: 'large', label: '大', hint: '更清楚', bubble: 300, height: 360 },
  { id: 'xlarge', label: '特大', hint: '接近原始', bubble: 340, height: 440 },
];
let mediaSize = 'medium';
try {
  const savedSize = localStorage.getItem(MEDIA_SIZE_KEY);
  if (MEDIA_SIZES.some((size) => size.id === savedSize)) mediaSize = savedSize;
} catch (err) { /* 忽略 */ }
let swipeDirection = 'prev';
try {
  const savedDirection = localStorage.getItem(SWIPE_DIR_KEY);
  if (savedDirection === 'prev' || savedDirection === 'next') swipeDirection = savedDirection;
} catch (err) { /* 忽略 */ }

const ICON_PATHS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.2 4.2"/>',
  pin: '<path d="M9.5 3h5l-.7 7 3.7 3v1.5H6.5V13l3.7-3-.7-7Z"/><path d="M12 14.5V21"/>',
  play: '<path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  tag: '<path d="M20 12.5 12.5 20 4 11.5V4h7.5L20 12.5Z"/><circle cx="8.2" cy="8.2" r="1.3"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7"/><path d="M10 11v5M14 11v5"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19h14"/>',
  downloadBox: '<path d="M12 3v10M8 9.5l4 4 4-4"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m4.5 17 4.5-4.4 3.2 3.1 2.6-2.4 4.7 4.2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  harddrive: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 13h18"/><circle cx="7" cy="16.2" r="1" fill="currentColor" stroke="none"/>',
  check: '<path d="M5 12.5 10 17.5 19.5 7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.2"/>',
  link: '<path d="M10.5 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1.5 1.5"/><path d="M13.5 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1.5-1.5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  swipe: '<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
  key: '<circle cx="7.5" cy="15.5" r="3.6"/><path d="m10.4 12.6 8.4-8.4M15.6 4.2h4.4v4.4"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4"/><path d="M8.5 10.5V8.2a3.5 3.5 0 0 1 6.7-1.3"/>',
  clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.1 1.9"/>',
  file: '<path d="M7 3h7l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  pause: '<path d="M9 6v12M15 6v12" stroke-width="3"/>',
  volume: '<path d="M4 9v6h3.5L12 18V6L7.5 9H4Z"/><path d="M16 9.2a4 4 0 0 1 0 5.6"/>',
  mute: '<path d="M4 9v6h3.5L12 18V6L7.5 9H4Z"/><path d="m16 9 5 6M21 9l-5 6"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  back3: '<path d="M20 11a8 8 0 0 0-14.2-4.9L4 8"/><path d="M4 4v4h4"/>',
  forward3: '<path d="M4 11a8 8 0 0 1 14.2-4.9L20 8"/><path d="M20 4v4h-4"/>',
  prev: '<path d="m17 6-8 6 8 6V6Z"/><path d="M6 6v12"/>',
  next: '<path d="m7 6 8 6-8 6V6Z"/><path d="M18 6v12"/>',
  collapse: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  rotate: '<path d="M20 11a8 8 0 0 0-14.2-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.2 4.9L20 16"/><path d="M20 20v-4h-4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
};

function icon(name, size = 16, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;
}

/* ------------------------------------------------------------------ DOM */
const app = $('#app');
const feed = $('#feed');
const brandSub = $('#brandSub');
const pinrail = $('#pinrail');
const pinrailScroll = $('#pinrailScroll');
const searchView = $('#searchView');
const searchInput = $('#searchInput');
const searchBody = $('#searchBody');
const searchClear = $('#searchClear');
const viewer = $('#viewer');
const viewerStage = $('#viewerStage');
const viewerInfo = $('#viewerInfo');
const viewerPinBtn = $('#viewerPinBtn');
const viewerHeading = $('#viewerHeading');
const viewerHint = $('#viewerHint');
const viewerHud = $('#viewerHud');
const viewerRotateBtn = $('#viewerRotateBtn');
const backdrop = $('#backdrop');
const sheet = $('#sheet');
const sheetBody = $('#sheetBody');
const toastEl = $('#toast');
const fileInput = $('#fileInput');
const kwField = $('#kwField');
const kwChips = $('#kwChips');
const kwInput = $('#kwInput');
const kwSuggest = $('#kwSuggest');
const pendingEl = $('#pending');
const pendingStrip = $('#pendingStrip');
const pendingCount = $('#pendingCount');
const sendBtn = $('#sendBtn');
const attachBtn = $('#attachBtn');
const lockScreen = $('#lockScreen');
const lockTitle = $('#lockTitle');
const lockSub = $('#lockSub');
const lockDots = $('#lockDots');
const lockError = $('#lockError');
const lockPad = $('#lockPad');
const lockForgot = $('#lockForgot');
const lockCancel = $('#lockCancel');
const lockHelp = $('#lockHelp');

const GROUP_MAX = 10;

const state = {
  items: [],
  groups: [],
  kwCats: [],
  thumbUrls: new Map(),
  pending: [],
  saving: false,
  query: '',
  searchKw: new Set(),
  viewerId: null,
  viewerUrl: null,
  viewerList: [],
  viewerSwitching: false,
  viewerRotation: 0,
  viewerFullscreen: false,
  viewerBrightness: 1,
  suppressViewerClickUntil: 0,
  sheetItemId: null,
  sheetGroupId: null,
  editGroupId: null,
  editEditor: null,
  confirm: null,
  composer: null,
  lastAddedId: null,
  locked: false,
  lockMode: 'unlock',
  lockBuffer: '',
  lockSetupPin: '',
  lockOnSuccess: null,
  lockBusy: false,
  lockBlocked: false,
  lockBlockedUntil: 0,
  lockTimer: null,
  pickerBusy: false,
  confirmTimer: null,
  kwCatAdding: null,
  kwCatEditName: null,
  kwCatDelArm: null,
};

let toastTimer = null;
let toastRaf = 0;
let searchTimer = null;
let lastAddedTimer = null;

/* --------------------------------------------------------------- 小工具 */
const pad = (n) => String(n).padStart(2, '0');

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function uid() {
  if (window.crypto && crypto.randomUUID) {
    try { return crypto.randomUUID(); } catch (err) { /* 继续降级 */ }
  }
  const bytes = new Uint8Array(16);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function haptic() {
  try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) { /* 忽略 */ }
}

function fmtTime(ts) {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function fmtFull(ts) {
  const d = new Date(ts);
  const now = new Date();
  const year = d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}年`;
  return `${year}${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]} ${fmtTime(ts)}`;
}

function fmtShort(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(ts) {
  const d = new Date(ts);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((today - target) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  const year = d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}年`;
  return `${year}${d.getMonth() + 1}月${d.getDate()}日`;
}

function keywordList() {
  const map = new Map();
  for (const item of state.items) {
    for (const raw of item.keywords || []) {
      const key = String(raw).toLowerCase();
      const found = map.get(key);
      if (found) found.count += 1;
      else map.set(key, { text: raw, count: 1 });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text, 'zh'));
}

/* ------------------------------------------------------------ 关键词类别 */
function kwNormalize(raw) {
  return String(raw || '').trim().replace(/^#+/, '').slice(0, 24);
}

function kwCatsSorted() {
  return [...state.kwCats].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function kwCatMap() {
  const map = new Map();
  for (const cat of state.kwCats) {
    for (const k of cat.keywords || []) map.set(String(k).toLowerCase(), cat.id);
  }
  return map;
}

/* 把关键词按类别分组（类别优先、未归类收尾）。
   excludeSet：从选择器里排除已选过的词（小写）。budget：最多输出多少个词。 */
function kwKeywordGroups(excludeSet, budget = 80) {
  const counts = new Map();
  for (const k of keywordList()) counts.set(k.text.toLowerCase(), k);
  const assigned = kwCatMap();
  const groups = [];
  let used = 0;

  for (const cat of kwCatsSorted()) {
    const kws = [];
    for (const raw of cat.keywords || []) {
      if (used >= budget) break;
      const lower = String(raw).toLowerCase();
      if (excludeSet && excludeSet.has(lower)) continue;
      const found = counts.get(lower);
      kws.push({ text: String(raw), count: found ? found.count : 0 });
      used += 1;
    }
    if (kws.length) groups.push({ cat, kws });
  }

  if (used < budget) {
    const rest = keywordList().filter((k) => {
      const lower = k.text.toLowerCase();
      return !assigned.has(lower) && !(excludeSet && excludeSet.has(lower));
    });
    if (rest.length) groups.push({ cat: null, kws: rest.slice(0, budget - used) });
  }

  return groups;
}

function highlight(text, tokens) {
  const escaped = escapeHtml(text);
  if (!tokens || !tokens.length) return escaped;
  const alts = [...new Set(tokens.map((t) => escapeHtml(t)).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);
  if (!alts.length) return escaped;
  try {
    return escaped.replace(new RegExp(`(${alts.join('|')})`, 'gi'), '<mark>$1</mark>');
  } catch (err) {
    return escaped;
  }
}

function matches(item, tokens) {
  if (!tokens.length) return true;
  const d = new Date(item.createdAt);
  const hay = [
    (item.keywords || []).join(' '),
    item.name || '',
    fmtShort(item.createdAt),
    `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`,
    item.type === 'video' ? '视频' : '照片',
  ].join(' ').toLowerCase();
  return tokens.every((t) => hay.includes(t.toLowerCase()));
}

function uidNameFor(item) {
  const d = new Date(item.createdAt);
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  if (item.type === 'file' && item.name && item.name.includes('.')) {
    const original = item.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
    return `影匣-${stamp}.${original || 'bin'}`;
  }
  const ext = (item.mime && item.mime.includes('/'))
    ? item.mime.split('/')[1].replace('quicktime', 'mov').replace('jpeg', 'jpg')
    : (item.type === 'video' ? 'mp4' : 'jpg');
  return `影匣-${stamp}.${ext}`;
}

/* --------------------------------------------------------------- 弹出提示 */
function hideToast() {
  clearTimeout(toastTimer);
  cancelAnimationFrame(toastRaf);
  toastEl.classList.remove('on');
  setTimeout(() => {
    if (!toastEl.classList.contains('on')) toastEl.hidden = true;
  }, 220);
}

function toast(message, duration = 2000) {
  clearTimeout(toastTimer);
  cancelAnimationFrame(toastRaf);
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastRaf = requestAnimationFrame(() => toastEl.classList.add('on'));
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('on');
    setTimeout(() => {
      if (!toastEl.classList.contains('on')) toastEl.hidden = true;
    }, 220);
  }, duration);
}

/* ------------------------------------------------------------------ 渲染 */
function groupOf(itemId) {
  return state.groups.find((group) => Array.isArray(group.itemIds) && group.itemIds.includes(itemId)) || null;
}

function groupItems(group) {
  if (!group || !Array.isArray(group.itemIds)) return [];
  return group.itemIds.map((id) => state.items.find((item) => item.id === id)).filter(Boolean);
}

function renderBrand() {
  const pinned = feedEntries().filter((entry) => entry.pinned).length;
  const extra = pinned ? ` · ${pinned} 条置顶` : '';
  brandSub.textContent = `仅本机 · ${state.items.length} 项内容${extra}`;
}

function renderPinRail() {
  const pinned = feedEntries()
    .filter((entry) => entry.pinned)
    .sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));

  pinrail.hidden = pinned.length === 0;
  if (!pinned.length) {
    pinrailScroll.innerHTML = '';
    return;
  }

  pinrailScroll.innerHTML = pinned.map((entry) => {
    if (entry.type === 'group') {
      const first = entry.items[0];
      const thumb = state.thumbUrls.get(first.id);
      const keywords = entry.group.keywords || [];
      const label = keywords.length ? keywords.slice(0, 2).join(' · ') : '2 段连接';
      return `<button class="pin-chip" data-gjump="${entry.group.id}" aria-label="查看置顶：${escapeHtml(label)}">
        ${thumb ? `<img src="${thumb}" alt="">` : `<span class="pc-ph">${icon(first.type === 'video' ? 'film' : 'image', 12)}</span>`}
        <span class="pc-text">${escapeHtml(label)}</span>
      </button>`;
    }

    const item = entry.item;
    const thumb = state.thumbUrls.get(item.id);
    const label = (item.keywords && item.keywords.length)
      ? item.keywords.slice(0, 2).join(' · ')
      : (item.type === 'video' ? '视频' : '照片');
    return `<button class="pin-chip" data-jump="${item.id}" aria-label="查看置顶：${escapeHtml(label)}">
      ${thumb ? `<img src="${thumb}" alt="">` : `<span class="pc-ph">${icon(item.type === 'video' ? 'film' : 'image', 12)}</span>`}
      <span class="pc-text">${escapeHtml(label)}</span>
    </button>`;
  }).join('');
}

function feedEntries() {
  const grouped = new Set();
  const entries = [];

  for (const group of state.groups) {
    const items = groupItems(group);
    if (items.length < 2 || items.length > GROUP_MAX) continue;
    items.forEach((item) => grouped.add(item.id));
    entries.push({
      type: 'group',
      group,
      items,
      id: group.id,
      createdAt: Number(group.createdAt) || Math.max(...items.map((item) => item.createdAt || 0)),
      pinned: Boolean(group.pinned),
      pinnedAt: group.pinnedAt || 0,
    });
  }

  for (const item of state.items) {
    if (grouped.has(item.id)) continue;
    entries.push({
      type: 'item',
      item,
      id: item.id,
      createdAt: item.createdAt,
      pinned: Boolean(item.pinned),
      pinnedAt: item.pinnedAt || 0,
    });
  }

  return entries;
}

function renderEntry(entry) {
  return entry.type === 'group' ? renderGroup(entry.group, entry.items) : renderMsg(entry.item);
}

function renderGroup(group, items) {
  if (!items || items.length < 2) return '';

  const first = items[0];
  const keywords = group.keywords || [];
  const noun = typeNoun(first.type);
  const measure = typeMeasure(first.type);
  const totalSize = items.reduce((sum, item) => sum + (item.size || 0), 0);
  const totalDuration = items.reduce((sum, item) => sum + (item.duration || 0), 0);
  const layout = group.layout === 'col' ? 'col' : 'row';
  const many = items.length > 2;

  const kwHtml = keywords.length
    ? keywords.map((keyword) => `<span class="kw"><i>#</i>${escapeHtml(keyword)}</span>`).join('')
    : `<button class="kw-add" data-gedit="${group.id}">${icon('plus', 10)}添加关键词</button>`;

  const cell = (item) => {
    const thumb = state.thumbUrls.get(item.id);
    const video = item.type === 'video';
    return `<button class="media group-cell" data-open="${item.id}" aria-label="查看${typeNoun(item.type)}">
      ${thumb
        ? `<img src="${thumb}" alt="" loading="lazy" decoding="async">`
        : `<span class="ph">${icon(item.type === 'file' ? 'file' : video ? 'film' : 'image', 22)}<em>${typeNoun(item.type)}</em></span>`}
      ${video ? `<span class="play">${icon('play', 15)}</span>${item.duration > 0 ? `<span class="dur">${fmtDur(item.duration)}</span>` : ''}` : ''}
    </button>`;
  };

  const createdAt = Number(group.createdAt) || Math.max(...items.map((item) => item.createdAt || 0));
  return `<article class="msg group" data-group="${group.id}">
    <div class="msg-time">${fmtTime(createdAt)}</div>
    <div class="bubble group-bubble">
      <div class="group-media ${layout}${many ? ' many' : ''}">
        ${items.map(cell).join('')}
        ${group.pinned ? `<span class="pin-flag group-pin">${icon('pin', 10)}置顶</span>` : ''}
      </div>
      <div class="bubble-body">
        <div class="kws">${kwHtml}</div>
        <div class="meta">
          <span>${noun} · ${items.length} ${measure}</span><i>·</i><span>${fmtBytes(totalSize)}</span>
          ${totalDuration > 0 ? `<i>·</i><span>${fmtDur(totalDuration)}</span>` : ''}
          <button class="more" data-gmore="${group.id}" aria-label="更多操作">${icon('more', 14)}</button>
        </div>
      </div>
    </div>
    <div class="avatar" aria-hidden="true">我</div>
  </article>`;
}

function typeNoun(type) {
  return type === 'video' ? '视频' : type === 'file' ? '文件' : '照片';
}

function typeMeasure(type) {
  return type === 'video' ? '段' : type === 'file' ? '个' : '张';
}

function typePhrase(type) {
  return `${typeMeasure(type)}${typeNoun(type)}`;
}

function renderMsg(item) {
  const thumb = state.thumbUrls.get(item.id);
  const keywords = item.keywords || [];
  const isVideo = item.type === 'video';
  const isFile = item.type === 'file';
  const noun = typeNoun(item.type);
  const dur = isVideo && item.duration > 0 ? fmtDur(item.duration) : '';
  const justIn = item.id === state.lastAddedId ? ' just-in' : '';

  const kwHtml = keywords.length
    ? keywords.map((k) => `<span class="kw"><i>#</i>${escapeHtml(k)}</span>`).join('')
    : `<button class="kw-add" data-edit="${item.id}">${icon('plus', 10)}添加关键词</button>`;

  return `<article class="msg${justIn}" data-id="${item.id}">
    <div class="msg-time">${fmtTime(item.createdAt)}</div>
    <div class="bubble${thumb ? ' has-media' : ''}">
      <button class="media${isFile ? ' file-media' : ''}" data-open="${item.id}" aria-label="查看${noun}${keywords.length ? `：${escapeHtml(keywords.join('、'))}` : ''}">
        ${thumb
          ? `<img src="${thumb}" alt="" loading="lazy" decoding="async">`
          : `<span class="ph">${icon(isFile ? 'file' : isVideo ? 'film' : 'image', 26)}<em>${isFile ? (extensionLabel(item.name) || '文件') : noun}</em>${isFile ? `<b>${escapeHtml(item.name || '未命名文件')}</b>` : ''}</span>`}
        ${isVideo ? `<span class="play">${icon('play', 16)}</span>${dur ? `<span class="dur">${dur}</span>` : ''}` : ''}
        ${item.pinned ? `<span class="pin-flag">${icon('pin', 10)}置顶</span>` : ''}
      </button>
      ${isVideo && !thumb ? `<button class="cover-add" data-cover="${item.id}" aria-label="为这段视频添加封面">${icon('image', 11)}加封面</button>` : ''}
      <div class="bubble-body">
        <div class="kws">${kwHtml}</div>
        <div class="meta">
          <span>${isFile ? (extensionLabel(item.name) || '文件') : noun}</span><i>·</i><span>${fmtBytes(item.size)}</span>
          ${dur ? `<i>·</i><span>${dur}</span>` : ''}
          <button class="more" data-more="${item.id}" aria-label="更多操作">${icon('more', 14)}</button>
        </div>
      </div>
    </div>
    <div class="avatar" aria-hidden="true">我</div>
  </article>`;
}

function emptyHTML() {
  return `<div class="empty">
    <svg class="empty-art" viewBox="0 0 220 168" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <g transform="rotate(-7 70 76)">
        <rect x="18" y="28" width="102" height="94" rx="12" fill="#FCF9F1" stroke="#E5DCCB" stroke-width="1.2"/>
        <circle cx="48" cy="55" r="8" fill="#DCA96A" opacity=".9"/>
        <path d="M25 103l23-25 17 16 12-11 16 21" stroke="#BFD3C6" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M26 114h86" stroke="#EAE2D3" stroke-width="1.2" stroke-linecap="round"/>
      </g>
      <g>
        <rect x="76" y="18" width="124" height="114" rx="18" fill="#26503F"/>
        <rect x="76.5" y="18.5" width="123" height="113" rx="17.5" stroke="#173A2D" opacity=".55"/>
        <circle cx="138" cy="67" r="23" fill="#F4EEDF" opacity=".97"/>
        <path d="M132.5 56.5 150 67l-17.5 10.5v-21Z" fill="#1E4638"/>
        <rect x="92" y="108" width="56" height="4" rx="2" fill="#F4EEDF" opacity=".3"/>
        <rect x="92" y="108" width="28" height="4" rx="2" fill="#E3B87A"/>
        <circle cx="180" cy="32" r="4.5" fill="#E3B87A" opacity=".9"/>
      </g>
      <g transform="rotate(-4 74 138)">
        <rect x="40" y="124" width="70" height="24" rx="12" fill="#EBD3A6"/>
        <text x="53" y="140" fill="#7A5A2B" font-size="9.5" letter-spacing=".5"># 日落</text>
      </g>
    </svg>
    <h2>还没有影像或文件</h2>
    <p>点左下角的 +，把照片、视频或文件发给自己<br>加上关键词，以后一搜就到</p>
    <button class="ghost-btn" data-empty-add>${icon('plus', 13)}添加第一项内容</button>
  </div>`;
}

function renderFeed() {
  if (!state.items.length) {
    feed.innerHTML = emptyHTML();
    return;
  }

  const entries = feedEntries();
  const pinned = entries
    .filter((entry) => entry.pinned)
    .sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  const rest = entries
    .filter((entry) => !entry.pinned)
    .sort((a, b) => b.createdAt - a.createdAt);

  let html = '';

  if (pinned.length) {
    html += `<div class="sec-label pin">${icon('pin', 10)}置顶 · ${pinned.length}</div>`;
    html += pinned.map(renderEntry).join('');
  }

  if (rest.length) {
    if (pinned.length) html += `<div class="sec-label">其他影像 · ${rest.length}</div>`;
    let lastDay = null;
    for (const entry of rest) {
      const key = dayKey(entry.createdAt);
      if (key !== lastDay) {
        html += `<div class="day"><span>${dayLabel(entry.createdAt)}</span></div>`;
        lastDay = key;
      }
      html += renderEntry(entry);
    }
  }

  html += `<div class="feed-foot">${icon('lock', 10)}只属于你 · 全部保存在本机</div>`;
  feed.innerHTML = html;
}

async function refresh() {
  const feedTop = feed.scrollTop;
  const [items, groups, kwCats] = await Promise.all([listItems(), listGroups(), listKwCats()]);

  for (const url of state.thumbUrls.values()) URL.revokeObjectURL(url);
  state.thumbUrls.clear();

  state.items = items.sort((a, b) => b.createdAt - a.createdAt);

  const itemIds = new Set(state.items.map((item) => item.id));
  state.groups = groups
    .filter((group) => group
      && Array.isArray(group.itemIds)
      && group.itemIds.length >= 2
      && group.itemIds.length <= GROUP_MAX
      && group.itemIds.every((id) => itemIds.has(id)))
    .sort((a, b) => b.createdAt - a.createdAt);
  state.kwCats = kwCats
    .filter((cat) => cat && cat.id && cat.name && Array.isArray(cat.keywords))
    .map((cat) => ({ ...cat, keywords: [...new Set(cat.keywords.map((k) => String(k).trim()).filter(Boolean))] }))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  for (const item of state.items) {
    if (item.thumb) state.thumbUrls.set(item.id, URL.createObjectURL(item.thumb));
  }

  renderBrand();
  renderPinRail();
  renderFeed();
  renderSuggest();
  if (!searchView.hidden) renderSearch();
  updateSendBtn();
  restoreFeedScroll(feedTop);

  if (state.lastAddedId) {
    clearTimeout(lastAddedTimer);
    lastAddedTimer = setTimeout(() => {
      state.lastAddedId = null;
      feed.querySelectorAll('.just-in').forEach((el) => el.classList.remove('just-in'));
    }, 800);
  }
}

let scrollRestoreToken = 0;

/* 刷新会重建图片 URL，图片短暂未加载时高度会塌缩，
   浏览器会重新计算滚动位置。这里在渲染后把位置恢复回去。 */
function restoreFeedScroll(top) {
  if (top == null || top < 0) return;
  const token = ++scrollRestoreToken;
  const previousBehavior = feed.style.scrollBehavior;

  const apply = () => {
    if (token !== scrollRestoreToken) return;
    if (Math.abs(feed.scrollTop - top) <= 1) return;
    feed.style.scrollBehavior = 'auto';
    feed.scrollTop = top;
    feed.style.scrollBehavior = previousBehavior;
  };

  apply();
  requestAnimationFrame(apply);
  setTimeout(apply, 180);
}

function scrollToItem(id) {
  requestAnimationFrame(() => {
    const el = feed.querySelector(`[data-id="${id}"]`);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}

/* ------------------------------------------------------------ 关键词编辑器 */
function chipEditor(field, chipsEl, input, initial, onChange) {
  let values = [...(initial || [])];

  function paint() {
    chipsEl.innerHTML = values.map((value, index) => `<span class="kw"><i>#</i>${escapeHtml(value)}<button type="button" data-rm="${index}" aria-label="移除关键词 ${escapeHtml(value)}">${icon('close', 8)}</button></span>`).join('');
    const base = field.dataset.placeholder || '输入关键词';
    input.placeholder = values.length ? '' : base;
  }

  function add(raw) {
    const value = String(raw || '').trim().replace(/^#+/, '').slice(0, 24);
    if (!value) return false;
    if (values.some((v) => v.toLowerCase() === value.toLowerCase())) return false;
    if (values.length >= 40) return false;
    values.push(value);
    paint();
    if (onChange) onChange();
    return true;
  }

  function commit() {
    const raw = input.value.trim();
    if (!raw) return;
    raw.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean).forEach(add);
    input.value = '';
    paint();
  }

  function keydown(event) {
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault();
      if (input.value.trim()) {
        add(input.value);
        input.value = '';
      } else if (event.key === 'Enter') {
        input.blur();
      }
      return;
    }
    if (event.key === ' ' && input.value.trim()) {
      event.preventDefault();
      add(input.value);
      input.value = '';
      return;
    }
    if (event.key === 'Backspace' && !input.value && values.length) {
      values.pop();
      paint();
      if (onChange) onChange();
    }
  }

  chipsEl.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-rm]');
    if (!btn) return;
    values.splice(Number(btn.dataset.rm), 1);
    paint();
    if (onChange) onChange();
    input.focus();
  });

  input.addEventListener('keydown', keydown);

  field.addEventListener('click', (event) => {
    if (event.target === field) input.focus();
  });

  paint();

  return {
    values: () => values.slice(),
    add,
    commit,
    clear() {
      values = [];
      input.value = '';
      paint();
      if (onChange) onChange();
    },
    focus: () => input.focus(),
  };
}

function initComposer() {
  state.composer = chipEditor(kwField, kwChips, kwInput, [], renderSuggest);

  kwField.addEventListener('focusin', renderSuggest);
  kwField.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!kwField.contains(document.activeElement) && !state.pending.length) {
        kwSuggest.hidden = true;
      }
    }, 140);
  });

  kwSuggest.addEventListener('pointerdown', (event) => {
    const btn = event.target.closest('[data-sug]');
    if (!btn) return;
    event.preventDefault();
    const wasFocused = kwField.contains(document.activeElement);
    state.composer.add(btn.dataset.sug);
    renderSuggest();
    if (wasFocused) kwInput.focus();
  });
}

function renderSuggest() {
  if (!state.composer) return;

  const focused = kwField.contains(document.activeElement);
  const composing = state.pending.length > 0;

  if (!focused && !composing) {
    kwSuggest.hidden = true;
    return;
  }

  const chosen = new Set(state.composer.values().map((v) => v.toLowerCase()));
  const list = keywordList().filter((k) => !chosen.has(k.text.toLowerCase())).slice(0, 10);

  if (!list.length) {
    kwSuggest.hidden = true;
    return;
  }

  kwSuggest.innerHTML = `<span class="sug-label">常用</span>${list.map((k) => `<button type="button" class="sug-chip" data-sug="${escapeHtml(k.text)}">${escapeHtml(k.text)}</button>`).join('')}`;
  kwSuggest.hidden = false;
}

/* ---------------------------------------------------------------- 添加影像 */
function openAddSheet() {
  showSheet(`
    <div class="sheet-head">
      <h3>添加内容</h3>
      <p>照片、视频和文件都可以多选。内容只写进这台设备的本地数据库，不会上传。</p>
    </div>
    <div class="sheet-list">
      <button class="sheet-row" data-pick="image">${icon('image', 19)}照片<span class="sub">可多选</span></button>
      <button class="sheet-row" data-pick="video">${icon('film', 19)}视频<span class="sub">可多选</span></button>
      <button class="sheet-row" data-pick="file">${icon('file', 19)}文件<span class="sub">任意格式 · 可多选</span></button>
    </div>
    <div class="settings-note">
      <b>支持的格式</b><br>
      照片：JPG、PNG、WebP、GIF、AVIF；视频：MP4（H.264）、WebM（VP8 / VP9）、MOV（H.264）。<br>
      「文件」会按真实格式识别：图片、视频仍按媒体处理；APK、ZIP、PDF 等其他格式会显示对应扩展名。<br>
      iPhone 的 HEIC / HEIF 浏览器读不了，请先转成 JPG，或作为「文件」添加。
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

function markPickerOpen(kind = null) {
  state.pickKind = kind;
  state.pickerBusy = true;
  clearTimeout(state.pickerTimer);
  // 用户可能在系统相册里停留很久，给一个宽松的上限兜底
  state.pickerTimer = setTimeout(() => { state.pickerBusy = false; }, 180000);
}

function markPickerClosed() {
  state.pickerBusy = false;
  clearTimeout(state.pickerTimer);
}

function pickFiles(kind) {
  fileInput.value = '';
  fileInput.accept = kind === 'video' ? 'video/*' : kind === 'file' ? '*/*' : 'image/*';
  markPickerOpen(kind);
  fileInput.click();
}

function guessType(file, pickKind) {
  const name = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  const looksVideo = mime.startsWith('video/') || /\.(mp4|mov|m4v|webm|ogv|avi|mkv|3gp)$/.test(name);
  const looksImage = mime.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|heic|heif|bmp|avif|tif|tiff)$/.test(name);

  if (pickKind === 'file') {
    // 从「文件」入口选进来的，仍先按真实格式判断；
    // 只有浏览器读不了的图片/视频（HEIC、TIFF、AVI 等）才按文件保存
    const playableVideo = /\.(mp4|mov|m4v|webm|ogv)$/.test(name)
      || /^video\/(mp4|webm|quicktime|ogg)$/.test(mime);
    const playableImage = /\.(jpg|jpeg|png|gif|webp|bmp|avif)$/.test(name)
      || /^image\/(jpeg|png|webp|gif|bmp|avif)$/.test(mime);
    if (looksVideo && playableVideo) return 'video';
    if (looksImage && playableImage) return 'image';
    return 'file';
  }

  if (looksVideo) return 'video';
  if (looksImage) return 'image';
  return null;
}

function unsupportedKind(file) {
  const name = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  if (/\.(heic|heif)$/.test(name) || mime === 'image/heic' || mime === 'image/heif') return 'heic';
  if (/\.(tif|tiff)$/.test(name) || mime === 'image/tiff') return 'tiff';
  if (/\.(dng|cr2|cr3|nef|arw|raf|rw2|orf|srw)$/.test(name)) return 'raw';
  return '';
}

function addPending(files, pickKind = null) {
  if (!files.length) return;
  let rejected = 0;
  let added = 0;
  let heic = 0;
  let professional = 0;

  for (const file of files) {
    if (pickKind !== 'file') {
      const blocked = unsupportedKind(file);
      if (blocked === 'heic') { heic += 1; continue; }
      if (blocked) { professional += 1; continue; }
    }

    const type = guessType(file, pickKind);
    if (!type) { rejected += 1; continue; }
    state.pending.push({
      key: uid(),
      file,
      type,
      url: URL.createObjectURL(file),
    });
    added += 1;
  }

  renderPending();
  updateSendBtn();
  renderSuggest();

  const notes = [];
  if (heic) notes.push(`${heic} 个 HEIC 是 iPhone 格式，浏览器读不了，请先在相册里转成 JPG`);
  if (professional) notes.push(`${professional} 个 TIFF / RAW 请先导出成 JPG`);
  if (rejected) notes.push(`${rejected} 个不是照片或视频`);

  if (notes.length) {
    toast(`${added ? `已添加 ${added} 项；` : ''}${notes.join('；')}`, 4600);
  } else if (added === 0) {
    toast('没有可添加的文件');
  }
}

function renderPending() {
  const has = state.pending.length > 0;
  pendingEl.hidden = !has;
  if (!has) {
    pendingStrip.innerHTML = '';
    return;
  }

  const total = state.pending.reduce((sum, p) => sum + p.file.size, 0);
  const firstFile = state.pending.find((p) => p.type === 'file');
  const nameHint = firstFile
    ? ` · ${firstFile.file.name || '未命名文件'}${state.pending.length > 1 ? ' 等' : ''}`
    : '';
  pendingCount.textContent = `已选 ${state.pending.length} 项 · ${fmtBytes(total)}${nameHint}`;

  pendingStrip.innerHTML = state.pending.map((p) => `<div class="pending-item" data-pending="${p.key}">
    ${p.type === 'image'
      ? `<img src="${p.url}" alt="">`
      : `<span class="p-video">${icon(p.type === 'file' ? 'file' : 'film', 19)}</span>`}
    <span class="p-type">${p.type === 'file' ? (extensionLabel(p.file.name) || '文件') : typeNoun(p.type)}</span>
    <button class="p-rm" data-remove="${p.key}" aria-label="移除">${icon('close', 8)}</button>
  </div>`).join('');
}

function clearPending() {
  for (const p of state.pending) URL.revokeObjectURL(p.url);
  state.pending = [];
  renderPending();
  updateSendBtn();
  renderSuggest();
}

function updateSendBtn() {
  if (state.saving) {
    sendBtn.disabled = true;
    sendBtn.classList.add('busy');
    sendBtn.innerHTML = '<span class="spinner"></span>';
  } else {
    sendBtn.classList.remove('busy');
    sendBtn.disabled = state.pending.length === 0;
    sendBtn.innerHTML = icon('arrowUp', 19);
  }
  attachBtn.disabled = state.saving;
}

async function send() {
  if (state.saving || !state.pending.length) return;

  state.composer.commit();
  const keywords = state.composer.values();
  const batch = state.pending.slice();

  state.saving = true;
  updateSendBtn();

  let ok = 0;
  let failed = 0;
  let quotaHit = false;
  let firstFailedName = '';
  const doneKeys = new Set();

  for (let i = 0; i < batch.length; i += 1) {
    const p = batch[i];
    pendingCount.textContent = `正在保存 ${i + 1}/${batch.length}…`;
    try {
      const info = p.type === 'file'
        ? { thumb: null, width: 0, height: 0, duration: 0 }
        : p.type === 'video'
          ? await analyzeVideo(p.file)
          : await analyzeImage(p.file);

      let meta = null;
      if (p.type === 'video') {
        try {
          meta = await probeVideoFile(p.file);
        } catch (err) {
          meta = null;
        }
      }

      const item = {
        id: uid(),
        type: p.type,
        mime: p.file.type || (p.type === 'video' ? 'video/mp4' : p.type === 'file' ? 'application/octet-stream' : 'image/jpeg'),
        name: p.file.name || '',
        size: p.file.size,
        width: info.width || 0,
        height: info.height || 0,
        duration: info.duration || 0,
        keywords: keywords.slice(),
        pinned: false,
        pinnedAt: null,
        createdAt: Date.now(),
        fileModifiedAt: Number(p.file.lastModified) || 0,
        meta,
        thumb: info.thumb || null,
      };
      await saveItem(item, p.file);
      state.lastAddedId = item.id;
      doneKeys.add(p.key);
      ok += 1;
    } catch (err) {
      console.error('保存失败', err);
      failed += 1;
      if (!firstFailedName && p.file.name) firstFailedName = p.file.name;
      if (err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''))) {
        quotaHit = true;
      }
    }
  }

  // 成功的从待发送区移走；失败的原样留下，用户可以移除或重试
  for (const p of batch) {
    if (doneKeys.has(p.key)) URL.revokeObjectURL(p.url);
  }
  state.pending = state.pending.filter((p) => !doneKeys.has(p.key));
  state.saving = false;

  if (!failed) state.composer.clear();
  renderPending();
  updateSendBtn();

  try {
    await refresh();
  } catch (err) {
    console.error(err);
  }

  if (state.lastAddedId) scrollToItem(state.lastAddedId);

  if (quotaHit) {
    toast('本地空间不足，没存下的影像已留在待发送区。请先删除一些大文件', 3600);
  } else if (failed) {
    const ext = (firstFailedName.split('.').pop() || '').toLowerCase();
    const hint = /^(heic|heif)$/.test(ext)
      ? 'HEIC 请先在相册里转成 JPG'
      : '文件可能已损坏或格式不受支持，换一张 JPG / PNG 或 MP4 试试';
    const label = firstFailedName
      ? `「${firstFailedName}」${failed > 1 ? ` 等 ${failed} 个文件` : ''}`
      : `${failed} 个文件`;
    toast(`已保存 ${ok} 项；${label}读不出来，${hint}`, 4400);
  } else if (ok) {
    toast(keywords.length ? `已保存 ${ok} 项` : `已保存 ${ok} 项，未加关键词`, 2000);
  } else {
    toast('保存失败，请检查浏览器存储空间', 2600);
  }

  haptic();
}

/* ------------------------------------------------------------------ 搜索 */
function openSearch() {
  searchView.hidden = false;
  state.query = '';
  state.searchKw.clear();
  searchInput.value = '';
  searchClear.hidden = true;
  renderSearch();
  setTimeout(() => searchInput.focus(), 160);
}

function closeSearch() {
  searchView.hidden = true;
  state.query = '';
  state.searchKw.clear();
  searchInput.value = '';
  searchClear.hidden = true;
}

function renderSearch() {
  const raw = state.query;
  const query = raw.trim();
  const tokens = query ? query.split(/\s+/).filter(Boolean) : [];
  const sel = [...state.searchKw];
  const all = [...state.items].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.createdAt - a.createdAt);

  if (!all.length) {
    searchBody.innerHTML = `<div class="search-empty">
      <div class="se-icon">${icon('search', 24)}</div>
      <h3>还没有影像或文件</h3>
      <p>先回到聊天页添加照片、视频或文件，再用关键词搜索。</p>
    </div>`;
    return;
  }

  // 叠加筛选：影像必须同时包含全部已选关键词
  const kwFilter = (item) => {
    if (!sel.length) return true;
    const set = new Set((item.keywords || []).map((k) => String(k).toLowerCase()));
    return sel.every((s) => set.has(s));
  };

  if (!query) {
    const groups = kwKeywordGroups(null, 60);
    const cloud = groups.length ? `
      <div class="cloud-title-row">
        <span class="cloud-title">按关键词找</span>
        ${sel.length ? `<button type="button" class="cloud-clear" data-kwclear>清除选择 ${sel.length}</button>` : ''}
      </div>
      ${groups.map((g) => `
        ${g.cat || state.kwCats.length ? `<div class="cloud-cat ${g.cat ? '' : 'muted'}">${g.cat ? escapeHtml(g.cat.name) : '未归类'}</div>` : ''}
        <div class="cloud">${g.kws.map((k) => `<button type="button" class="${sel.includes(k.text.toLowerCase()) ? 'on' : ''}" data-kw="${escapeHtml(k.text)}">${escapeHtml(k.text)}${k.count ? `<em>${k.count}</em>` : ''}</button>`).join('')}</div>
      `).join('')}` : '';

    const results = all.filter(kwFilter);

    if (sel.length && !results.length) {
      searchBody.innerHTML = `${cloud}
        <div class="search-empty">
          <div class="se-icon">${icon('search', 24)}</div>
          <h3>没有同时包含这些关键词的影像</h3>
          <p>叠加的关键词越多越精准，可以去掉一两个再试。</p>
        </div>`;
      return;
    }

    const summary = sel.length
      ? `<div class="search-summary">叠加 <b>${sel.length}</b> 个关键词 · 找到 <b>${results.length}</b> 条影像</div>`
      : `<div class="search-summary">全部影像 <b>${all.length}</b></div>`;

    searchBody.innerHTML = `${cloud}${summary}
      <div class="res-grid">${results.map((item) => resultCard(item, sel)).join('')}</div>`;
    return;
  }

  const results = all.filter((item) => matches(item, tokens) && kwFilter(item));

  if (!results.length) {
    const stackNote = sel.length ? '<p>已叠加的关键词也在筛选范围内，可以在下方清除后再试。</p><button type="button" class="cloud-clear" data-kwclear>清除叠加关键词</button>' : '<p>试试更短的关键词，或换一个词。搜索会匹配关键词、文件名和日期。</p>';
    searchBody.innerHTML = `<div class="search-empty">
      <div class="se-icon">${icon('search', 24)}</div>
      <h3>没有找到「${escapeHtml(query)}」</h3>
      ${stackNote}
    </div>`;
    return;
  }

  const summary = sel.length
    ? `<div class="search-summary">叠加 <b>${sel.length}</b> 个关键词 · 找到 <b>${results.length}</b> 条影像 <button type="button" class="cloud-clear" data-kwclear>清除</button></div>`
    : `<div class="search-summary">找到 <b>${results.length}</b> 条影像</div>`;

  searchBody.innerHTML = `${summary}
    <div class="res-grid">${results.map((item) => resultCard(item, [...tokens, ...sel])).join('')}</div>`;
}

function resultCard(item, tokens) {
  const thumb = state.thumbUrls.get(item.id);
  const isVideo = item.type === 'video';
  const isFile = item.type === 'file';
  const hasKw = (item.keywords || []).length > 0;
  const kwText = hasKw ? item.keywords.map((k) => `#${k}`).join('  ') : '未加关键词';

  return `<button class="res-card" data-res="${item.id}" aria-label="查看影像">
    ${thumb ? `<img src="${thumb}" alt="" loading="lazy" decoding="async">` : `<span class="rc-ph">${icon(isFile ? 'file' : isVideo ? 'film' : 'image', 26)}</span>`}
    <span class="rc-shade"></span>
    ${isVideo ? `<span class="rc-play">${icon('play', 10)}</span>` : ''}
    ${isFile ? `<span class="rc-type">${escapeHtml(extensionLabel(item.name) || '文件')}</span>` : ''}
    ${item.pinned ? `<span class="rc-pin">${icon('pin', 11)}</span>` : ''}
    <span class="rc-info">
      <span class="rc-kw">${hasKw ? highlight(kwText, tokens) : `<span class="rc-none">${kwText}</span>`}</span>
      <span class="rc-date">${fmtShort(item.createdAt)}${isVideo && item.duration > 0 ? ` · ${fmtDur(item.duration)}` : ''}</span>
    </span>
  </button>`;
}

/* ------------------------------------------------------------------ 详情 */
function collectViewerList(id) {
  const current = state.items.find((i) => i.id === id);
  const nodes = !searchView.hidden
    ? [...searchBody.querySelectorAll('[data-res]')]
    : [...feed.querySelectorAll('[data-open]')];
  let ids = nodes.map((el) => el.dataset.res || el.dataset.open).filter(Boolean);

  if (!ids.length) {
    ids = state.items.slice().sort((a, b) => b.createdAt - a.createdAt).map((i) => i.id);
  }

  // 视频只在视频之间切换，照片只在照片之间切换
  if (current) {
    ids = ids.filter((x) => {
      const item = state.items.find((i) => i.id === x);
      return item && item.type === current.type;
    });
  }

  if (!ids.includes(id)) ids.unshift(id);
  return ids;
}

function updateViewerHeading() {
  if (!viewerHeading) return;
  const list = state.viewerList || [];
  const index = state.viewerId ? list.indexOf(state.viewerId) : -1;
  viewerHeading.textContent = list.length > 1 && index >= 0
    ? `${index + 1} / ${list.length}`
    : '影像';
}

function openViewer(id, listOverride = null) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;

  state.viewerId = id;
  state.viewerRotation = 0;
  state.viewerFullscreen = false;
  viewer.classList.remove('fullscreen');
  state.viewerList = Array.isArray(listOverride) && listOverride.includes(id)
    ? listOverride.slice()
    : collectViewerList(id);

  viewerStage.style.transform = 'none';
  viewerStage.style.opacity = '1';
  viewer.hidden = false;
  updateViewerHeading();
  viewerStage.innerHTML = `<div class="v-loading"><span class="spinner"></span>读取中</div>`;
  renderViewerInfo(item);
  loadViewerMedia(item);
}

let viewerHintTimer = null;

function showViewerHint(text, duration = 1400) {
  if (!viewerHint) return;
  viewerHint.textContent = text;
  viewerHint.hidden = false;
  requestAnimationFrame(() => viewerHint.classList.add('on'));
  clearTimeout(viewerHintTimer);
  viewerHintTimer = setTimeout(() => {
    viewerHint.classList.remove('on');
    setTimeout(() => {
      if (!viewerHint.classList.contains('on')) viewerHint.hidden = true;
    }, 200);
  }, duration);
}

function hideViewerHint() {
  if (!viewerHint) return;
  clearTimeout(viewerHintTimer);
  viewerHint.classList.remove('on');
  viewerHint.hidden = true;
}

function switchViewer(direction) {
  if (state.viewerSwitching || !state.viewerId) return;

  const list = state.viewerList || [];
  const index = list.indexOf(state.viewerId);
  if (index < 0) return;

  const current = state.items.find((i) => i.id === state.viewerId);
  const isVideo = current && current.type === 'video';
  const phrase = typePhrase(current ? current.type : 'image');
  const onlyText = `这里只有这一${phrase}`;
  const firstText = `已经是第一${phrase}`;
  const lastText = `已经是最后${phrase}`;

  if (list.length <= 1) {
    showViewerHint(onlyText);
    return;
  }

  const target = list[direction === 'prev' ? index - 1 : index + 1];
  if (!target) {
    showViewerHint(direction === 'prev' ? firstText : lastText);
    return;
  }
  if (!state.items.some((i) => i.id === target)) return;

  hideViewerHint();
  haptic();
  state.viewerSwitching = true;

  const video = viewerStage.querySelector('video');
  if (video) {
    try { video.pause(); } catch (err) { /* 忽略 */ }
  }

  const fromId = state.viewerId;
  viewerStage.style.transform = `translateX(${direction === 'prev' ? '-6%' : '6%'})`;
  viewerStage.style.opacity = '0.3';

  window.setTimeout(() => {
    if (state.viewerId !== fromId) {
      state.viewerSwitching = false;
      viewerStage.style.transform = 'none';
      viewerStage.style.opacity = '1';
      return;
    }
    openViewer(target, list);
    window.setTimeout(() => { state.viewerSwitching = false; }, 300);
  }, 150);
}

let viewerGesture = null;
let viewerTapTimer = null;
let lastViewerTap = 0;

let viewerHudTimer = null;

function showViewerHud(iconName, percent) {
  if (!viewerHud) return;
  viewerHud.innerHTML = `${icon(iconName, 16)}<b>${Math.round(percent)}%</b>`;
  viewerHud.hidden = false;
  requestAnimationFrame(() => viewerHud.classList.add('on'));
  clearTimeout(viewerHudTimer);
  viewerHudTimer = setTimeout(() => {
    viewerHud.classList.remove('on');
    setTimeout(() => {
      if (!viewerHud.classList.contains('on')) viewerHud.hidden = true;
    }, 180);
  }, 900);
}

function viewerMediaEl() {
  return viewerStage.querySelector('.v-video-wrap video, .viewer-stage > img');
}

function applyViewerBrightness() {
  const media = viewerMediaEl();
  if (!media) return;
  const value = Math.max(0.15, Number(state.viewerBrightness) || 1);
  media.style.filter = value < 0.99 ? `brightness(${value})` : '';
}

function toggleViewerPlayback() {
  const video = viewerStage.querySelector('video');
  if (!video) return;
  if (video.paused) {
    video.play().catch(() => { /* 自动播放被拦截时静默失败 */ });
  } else {
    video.pause();
  }
}

function seekViewerBy(seconds) {
  const video = viewerStage.querySelector('video');
  if (!video) return;
  const total = Number.isFinite(video.duration) ? video.duration : 0;
  const target = total > 0
    ? Math.max(0, Math.min(total, video.currentTime + seconds))
    : Math.max(0, video.currentTime + seconds);
  try {
    video.currentTime = target;
  } catch (err) { /* 元数据未就绪时忽略 */ }
  showViewerHint(seconds < 0 ? '快退 3 秒' : '快进 3 秒');
}

function onViewerPointerDown(event) {
  if (state.viewerSwitching || !state.viewerId) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (event.target.closest('.v-controls, .v-btns')) return;

  const rect = viewerStage.getBoundingClientRect();
  // 底部是视频进度条区域，避免和拖动进度冲突
  if (event.clientY > rect.bottom - 84) return;

  const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
  const side = ratio < 0.42 ? 'left' : ratio > 0.58 ? 'right' : 'center';
  const video = viewerStage.querySelector('video');

  viewerGesture = {
    x: event.clientX,
    y: event.clientY,
    at: Date.now(),
    pointerId: event.pointerId,
    mode: 'pending',
    side,
    startBrightness: Number(state.viewerBrightness) || 1,
    startVolume: video ? (video.muted ? 0 : video.volume) : 0.5,
  };
}

function onViewerPointerMove(event) {
  if (!viewerGesture || event.pointerId !== viewerGesture.pointerId) return;
  if (viewerGesture.mode === 'none') return;

  const dx = event.clientX - viewerGesture.x;
  const dy = event.clientY - viewerGesture.y;

  if (viewerGesture.mode === 'pending') {
    if (Math.abs(dy) < 12) return;
    if (Math.abs(dy) <= Math.abs(dx) * 1.2) {
      viewerGesture.mode = 'none';
      return;
    }
    if (viewerGesture.side === 'center') {
      viewerGesture.mode = 'none';
      return;
    }
    viewerGesture.mode = 'vertical';
  }

  const delta = -dy / 120;
  const start = viewerGesture.side === 'left'
    ? viewerGesture.startBrightness
    : viewerGesture.startVolume;
  const value = Math.max(0.05, Math.min(1, start + delta));

  if (viewerGesture.side === 'left') {
    state.viewerBrightness = value;
    applyViewerBrightness();
    showViewerHud('sun', value * 100);
  } else {
    const video = viewerStage.querySelector('video');
    if (video) {
      video.muted = false;
      video.volume = value;
      showViewerHud('volume', value * 100);
    } else {
      showViewerHud('mute', 0);
    }
  }
}

function onViewerPointerUp(event) {
  if (!viewerGesture || event.pointerId !== viewerGesture.pointerId) return;

  const dx = event.clientX - viewerGesture.x;
  const dy = event.clientY - viewerGesture.y;
  const elapsed = Date.now() - viewerGesture.at;
  const mode = viewerGesture.mode;
  viewerGesture = null;

  if (mode === 'vertical') {
    // 竖向滑动后紧跟的 click 不应触发播放/暂停或隐藏控件
    state.suppressViewerClickUntil = Date.now() + 450;
    return;
  }

  if (elapsed > 1400) return;
  if (Math.abs(dx) < 60) return;
  if (Math.abs(dx) <= Math.abs(dy) * 1.2) return;

  const swipedLeft = dx < 0;
  const goPrevious = swipeDirection === 'prev' ? swipedLeft : !swipedLeft;
  switchViewer(goPrevious ? 'prev' : 'next');
}

function onViewerPointerCancel(event) {
  if (viewerGesture && event && event.pointerId !== viewerGesture.pointerId) return;
  if (viewerGesture && viewerGesture.mode === 'vertical') {
    state.suppressViewerClickUntil = Date.now() + 450;
  }
  viewerGesture = null;
}

function bindViewerControls(video) {
  const controls = $('#vControls');
  const seek = $('#vSeek');
  const cur = $('#vCur');
  const dur = $('#vDur');
  const playBtn = $('#vPlay');
  const backBtn = $('#vBack');
  const forwardBtn = $('#vForward');
  const prevBtn = $('#vPrev');
  const nextBtn = $('#vNext');
  const rotateBtn = $('#vRotate');
  const muteBtn = $('#vMute');
  const fullBtn = $('#vFull');
  if (!controls || !seek || !cur || !dur || !playBtn || !backBtn || !forwardBtn
    || !prevBtn || !nextBtn || !rotateBtn || !muteBtn || !fullBtn) return;

  const format = (seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };

  const paintPlay = () => {
    playBtn.innerHTML = icon(video.paused ? 'play' : 'pause', 17);
    playBtn.setAttribute('aria-label', video.paused ? '播放' : '暂停');
  };

  const paintTime = () => {
    const total = Number.isFinite(video.duration) ? video.duration : 0;
    if (total > 0) {
      dur.textContent = format(total);
      seek.value = String(Math.max(0, Math.min(1000, Math.round((video.currentTime / total) * 1000))));
    }
    cur.textContent = format(video.currentTime || 0);
  };

  const paintMute = () => {
    muteBtn.innerHTML = icon(video.muted || video.volume === 0 ? 'mute' : 'volume', 17);
  };

  playBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleViewerPlayback();
  });
  backBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    seekViewerBy(-3);
  });
  forwardBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    seekViewerBy(3);
  });
  prevBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    switchViewer('prev');
  });
  nextBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    switchViewer('next');
  });
  video.addEventListener('play', paintPlay);
  video.addEventListener('pause', paintPlay);
  video.addEventListener('ended', paintPlay);
  video.addEventListener('timeupdate', paintTime);
  video.addEventListener('loadedmetadata', paintTime);
  video.addEventListener('durationchange', paintTime);

  seek.addEventListener('pointerdown', (event) => event.stopPropagation());
  seek.addEventListener('input', () => {
    const total = Number.isFinite(video.duration) ? video.duration : 0;
    if (total > 0) {
      video.currentTime = (Number(seek.value) / 1000) * total;
      paintTime();
    }
  });

  muteBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    video.muted = !video.muted;
    paintMute();
  });

  rotateBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleViewerRotation();
  });

  const paintFull = () => {
    fullBtn.innerHTML = icon(state.viewerFullscreen ? 'collapse' : 'expand', 17);
    fullBtn.setAttribute('aria-label', state.viewerFullscreen ? '退出全屏' : '全屏');
  };
  fullBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleViewerFullscreen();
    paintFull();
  });
  paintFull();

  paintPlay();
  paintTime();
  paintMute();
}

function applyViewerRotation() {
  if (viewer.hidden || state.viewerRotation !== 90) return;

  const item = state.items.find((i) => i.id === state.viewerId);
  const media = viewerStage.querySelector('.v-video-wrap video, .viewer-stage > img');
  if (!item || !media || item.type === 'file') return;

  const vw = Number(item.width) || media.videoWidth || media.naturalWidth || 720;
  const vh = Number(item.height) || media.videoHeight || media.naturalHeight || 1280;
  const rect = viewerStage.getBoundingClientRect();
  const availW = Math.max(120, rect.width - 20);
  const availH = Math.max(120, rect.height - 72);
  const scale = Math.min(availW / vh, availH / vw);

  // 旋转后视觉宽高互换：先按未旋转的比例定 CSS 尺寸，再转 90°
  media.style.width = `${Math.max(1, Math.round(vw * scale))}px`;
  media.style.height = `${Math.max(1, Math.round(vh * scale))}px`;
  media.style.transform = 'rotate(90deg)';
}

function clearViewerRotation() {
  viewerStage.querySelectorAll('.v-video-wrap video, .viewer-stage > img').forEach((media) => {
    media.style.width = '';
    media.style.height = '';
    media.style.transform = '';
  });
}

function toggleViewerFullscreen() {
  state.viewerFullscreen = !state.viewerFullscreen;
  viewer.classList.toggle('fullscreen', state.viewerFullscreen);
  requestAnimationFrame(() => {
    if (state.viewerRotation === 90) applyViewerRotation();
  });
}

function toggleViewerRotation() {
  if (!state.viewerId) return;
  const item = state.items.find((i) => i.id === state.viewerId);
  if (!item || item.type === 'file') {
    toast('文件不需要旋转');
    return;
  }

  if (state.viewerRotation === 90) {
    state.viewerRotation = 0;
    clearViewerRotation();
    showViewerHint('已切换到竖屏');
  } else {
    state.viewerRotation = 90;
    applyViewerRotation();
    showViewerHint('已切换到横屏');
  }
  haptic();
}

async function loadViewerMedia(item) {
  let blob = null;
  try {
    blob = await getMedia(item.id);
  } catch (err) {
    console.error(err);
  }

  if (state.viewerId !== item.id) return;

  if (!blob) {
    viewerStage.innerHTML = `<div class="v-loading">文件已丢失</div>`;
    return;
  }

  releaseViewerUrl();
  state.viewerUrl = URL.createObjectURL(blob);
  const thumb = state.thumbUrls.get(item.id);

  if (item.type === 'video') {
    viewerStage.innerHTML = `
      <div class="v-video-wrap">
        <video src="${state.viewerUrl}" playsinline preload="metadata"${thumb ? ` poster="${thumb}"` : ''}></video>
        <div class="v-controls" id="vControls">
          <input type="range" class="v-seek" id="vSeek" min="0" max="1000" value="0" step="1" aria-label="播放进度">
          <div class="v-time"><span id="vCur">0:00</span><span id="vDur">0:00</span></div>
          <div class="v-btns">
            <button type="button" id="vBack" aria-label="后退 3 秒">${icon('back3', 17)}<em>3</em></button>
            <button type="button" id="vPrev" aria-label="上一段">${icon('prev', 17)}</button>
            <button type="button" id="vPlay" aria-label="播放">${icon('play', 17)}</button>
            <button type="button" id="vNext" aria-label="下一段">${icon('next', 17)}</button>
            <button type="button" id="vForward" aria-label="前进 3 秒">${icon('forward3', 17)}<em>3</em></button>
            <button type="button" id="vRotate" aria-label="切换横竖屏">${icon('rotate', 17)}</button>
            <button type="button" id="vMute" aria-label="静音">${icon('volume', 17)}</button>
            <button type="button" id="vFull" aria-label="全屏">${icon('expand', 17)}</button>
          </div>
        </div>
      </div>`;
    const video = viewerStage.querySelector('video');
    if (video) {
      bindViewerControls(video);
      video.addEventListener('loadedmetadata', () => applyViewerRotation());
      applyViewerRotation();
      applyViewerBrightness();
      video.play().catch(() => { /* 自动播放被拦截时由用户点播放 */ });
    }
  } else if (item.type === 'file') {
    viewerStage.innerHTML = `
      <div class="v-file">
        <div class="v-file-icon">${icon('file', 44)}</div>
        <div class="v-file-name">${escapeHtml(item.name || '未命名文件')}</div>
        <div class="v-file-sub">${fmtBytes(item.size)} · ${escapeHtml(mediaFormatLabel(item))}</div>
        <button type="button" class="v-file-export" data-file-export="${item.id}">${icon('downloadBox', 15)}导出原文件</button>
      </div>`;
  } else {
    viewerStage.innerHTML = `<img src="${state.viewerUrl}" alt="${escapeHtml((item.keywords || []).join('、') || '照片')}">`;
    const img = viewerStage.querySelector('img');
    if (img) {
      img.addEventListener('load', () => applyViewerRotation(), { once: true });
      applyViewerRotation();
    }
    applyViewerBrightness();
  }
}

function renderViewerInfo(item) {
  if (!item) return;
  const group = groupOf(item.id);
  const keywords = group ? (group.keywords || []) : (item.keywords || []);
  const pinned = group ? Boolean(group.pinned) : Boolean(item.pinned);
  viewerPinBtn.classList.toggle('on', pinned);
  viewerPinBtn.setAttribute('aria-label', pinned ? '取消置顶' : '置顶');

  viewerInfo.innerHTML = `
    <div class="v-kws">${keywords.length
      ? keywords.map((k) => `<span class="kw"><i>#</i>${escapeHtml(k)}</span>`).join('')
      : `<span class="v-empty-kw">还没有关键词</span>`}</div>
    <div class="v-meta">${fmtFull(item.createdAt)} · ${typeNoun(item.type)}${item.duration > 0 ? ` · ${fmtDur(item.duration)}` : ''} · ${fmtBytes(item.size)}${group ? ' · 已连接' : ''}</div>
    <div class="v-actions">
      <button class="v-act" data-vact="edit">${icon('tag', 14)}关键词</button>
      <button class="v-act" data-vact="export">${icon('downloadBox', 14)}导出</button>
      <button class="v-act danger" data-vact="delete">${icon('trash', 14)}删除</button>
    </div>`;
}

function releaseViewerUrl() {
  if (state.viewerUrl) {
    URL.revokeObjectURL(state.viewerUrl);
    state.viewerUrl = null;
  }
}

function closeViewer() {
  const video = viewerStage.querySelector('video');
  if (video) {
    try { video.pause(); } catch (err) { /* 忽略 */ }
  }
  viewerStage.innerHTML = '';
  viewerStage.style.transform = '';
  viewerStage.style.opacity = '';
  releaseViewerUrl();
  viewer.hidden = true;
  hideViewerHint();
  state.viewerId = null;
  state.viewerList = [];
  state.viewerRotation = 0;
  state.viewerFullscreen = false;
  viewer.classList.remove('fullscreen');
  state.viewerSwitching = false;
  viewerGesture = null;
  clearTimeout(viewerTapTimer);
  viewerTapTimer = null;
  lastViewerTap = 0;
  if (viewerHeading) viewerHeading.textContent = '影像';
}

/* --------------------------------------------------------------- 置顶/编辑 */
async function togglePin(id, scrollBack = false) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;

  const nextPinned = !item.pinned;
  await updateItem(id, { pinned: nextPinned, pinnedAt: nextPinned ? Date.now() : null });
  await refresh();

  if (state.viewerId === id) {
    const fresh = state.items.find((i) => i.id === id);
    if (fresh) renderViewerInfo(fresh);
  }

  toast(nextPinned ? '已置顶' : '已取消置顶', 1400);
  haptic();
  if (scrollBack) scrollToItem(id);
}

function extensionLabel(name) {
  const clean = String(name || '').trim();
  const dot = clean.lastIndexOf('.');
  if (dot < 1 || dot === clean.length - 1) return '';
  const ext = clean.slice(dot + 1).toLowerCase();
  return ext.length <= 6 && /^[a-z0-9]+$/.test(ext) ? ext.toUpperCase() : '';
}

function mediaFormatLabel(item) {
  const mime = (item.mime || '').toLowerCase();
  const table = [
    ['mp4', 'MP4'], ['webm', 'WebM'], ['quicktime', 'MOV'], ['ogg', 'OGV'],
    ['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP'], ['gif', 'GIF'],
    ['avif', 'AVIF'], ['bmp', 'BMP'], ['heic', 'HEIC'], ['heif', 'HEIF'],
  ];
  for (const [key, label] of table) {
    if (mime.includes(key)) return label;
  }
  const ext = extensionLabel(item.name);
  if (ext) return ext;
  return item.type === 'video' ? '视频' : item.type === 'file' ? '文件' : '图片';
}

function mediaFacts(item) {
  const cells = [];
  if (item.type === 'file') {
    return `<div class="media-facts">
      <span><b>${fmtBytes(item.size)}</b><em>大小</em></span>
      <span><b>${escapeHtml(mediaFormatLabel(item))}</b><em>格式</em></span>
    </div>
    <button class="facts-link" data-act="info">${icon('info', 13)}<span>查看全部参数</span><em>文件信息</em></button>`;
  }
  const duration = (item.meta && item.meta.duration) || item.duration;
  const width = (item.meta && item.meta.width) || item.width;
  const height = (item.meta && item.meta.height) || item.height;
  if (item.type === 'video' && duration > 0) {
    cells.push(`<span><b>${fmtDur(duration)}</b><em>时长</em></span>`);
  }
  if (width > 0 && height > 0) {
    cells.push(`<span><b>${width}×${height}</b><em>分辨率</em></span>`);
  }
  cells.push(`<span><b>${fmtBytes(item.size)}</b><em>大小</em></span>`);
  cells.push(`<span><b>${escapeHtml(mediaFormatLabel(item))}</b><em>格式</em></span>`);
  return `<div class="media-facts">${cells.join('')}</div>
    <button class="facts-link" data-act="info">${icon('info', 13)}<span>查看全部参数</span><em>帧率 · 码率 · 音频</em></button>`;
}

/* ------------------------------------------------------------ 详细信息 */
function fmtDateTime(ts) {
  const value = Number(ts);
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function mediaTypeText(item) {
  const label = mediaFormatLabel(item);
  if (label === '视频' || label === '图片') return label;
  return `${label} ${item.type === 'video' ? '视频' : item.type === 'file' ? '文件' : '图片'}`;
}

function bitrateText(bps) {
  const value = Number(bps) || 0;
  if (!value) return '';
  const kbps = Math.floor(value / 1000);
  return kbps >= 1 ? `${kbps} kbps` : `${Math.round(value)} bps`;
}

function channelText(count) {
  const value = Number(count) || 0;
  if (!value) return '';
  if (value === 1) return '1（单声道）';
  if (value === 2) return '2（立体声）';
  if (value === 6) return '6（5.1）';
  if (value === 8) return '8（7.1）';
  return `${value} 声道`;
}

function infoRow(label, value) {
  const text = value === 0 || value ? String(value) : '—';
  return `<div class="info-row"><span>${escapeHtml(label)}</span><b>${escapeHtml(text)}</b></div>`;
}

function fileInfoGroup(item) {
  return `<div class="info-group">
    <div class="info-title">文件</div>
    ${infoRow('名称', item.name || '未命名')}
    ${infoRow('类型', mediaTypeText(item))}
    ${infoRow('大小', fmtBytes(item.size))}
    ${infoRow('修改时间', item.fileModifiedAt ? fmtDateTime(item.fileModifiedAt) : '')}
    ${infoRow('加入时间', fmtFull(item.createdAt))}
  </div>`;
}

function videoInfoGroup(item, meta) {
  const width = (meta && meta.width) || item.width;
  const height = (meta && meta.height) || item.height;
  const duration = (meta && meta.duration) || item.duration;
  const approx = meta && meta.estimated ? '约 ' : '';
  return `<div class="info-group" id="infoTech">
    <div class="info-title">视频</div>
    ${infoRow('时长', duration ? fmtDur(duration) : '')}
    ${infoRow('分辨率', width && height ? `${width} × ${height}` : '')}
    ${infoRow('帧速率', meta && Number(meta.fps) ? `${approx}${Number(meta.fps).toFixed(2)} 帧/秒` : '')}
    ${infoRow('数据速率', meta ? `${approx}${bitrateText(meta.videoBitrate)}` : '')}
    ${infoRow('总比特率', meta ? `${approx}${bitrateText(meta.totalBitrate)}` : '')}
    ${infoRow('视频编码', meta ? meta.videoCodec : '')}
    ${meta && meta.estimated ? '<div class="info-note">这是合成视频，帧率和码率为估算值。</div>' : ''}
  </div>`;
}

function audioInfoGroup(meta) {
  if (!meta || !meta.hasAudio) return '';
  return `<div class="info-group">
    <div class="info-title">音频</div>
    ${infoRow('比特率', bitrateText(meta.audioBitrate))}
    ${infoRow('声道', channelText(meta.channels))}
    ${infoRow('采样率', meta.sampleRate ? `${(meta.sampleRate / 1000).toFixed(1)} kHz` : '')}
    ${infoRow('音频编码', meta.audioCodec)}
  </div>`;
}

function imageInfoGroup(item) {
  return `<div class="info-group" id="infoTech">
    <div class="info-title">图像</div>
    ${infoRow('分辨率', item.width && item.height ? `${item.width} × ${item.height}` : '')}
    ${infoRow('格式', mediaFormatLabel(item))}
  </div>`;
}

async function ensureVideoMeta(item) {
  if (item.meta && item.meta.duration) return item.meta;
  try {
    const blob = await getMedia(item.id);
    if (!blob) return null;
    const file = new File([blob], item.name || 'video.mp4', {
      type: item.mime || blob.type || 'video/mp4',
    });
    const meta = await probeVideoFile(file);
    if (!meta) return null;
    const next = await updateItem(item.id, { meta });
    const index = state.items.findIndex((i) => i.id === item.id);
    if (index >= 0 && next) state.items[index] = next;
    return meta;
  } catch (err) {
    console.warn('读取视频参数失败', err);
    return null;
  }
}

async function openMediaInfo(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;

  state.sheetItemId = id;
  const isVideo = item.type === 'video';
  const cached = isVideo && item.meta && item.meta.duration ? item.meta : null;

  const tech = item.type === 'file'
    ? `<div class="info-group">
        <div class="info-title">说明</div>
        <div class="info-note">文件按原样保存在本机，不解析内容。可以用「导出」取回原文件。</div>
      </div>`
    : !isVideo
      ? imageInfoGroup(item)
    : cached
      ? videoInfoGroup(item, cached) + audioInfoGroup(cached)
      : `<div class="info-group" id="infoTech">
          <div class="info-title">视频</div>
          <div class="info-loading"><span class="spinner"></span>正在读取文件参数…</div>
        </div>`;

  showSheet(`
    <div class="sheet-head info-head">
      <div>
        <h3>详细信息</h3>
        <p>${escapeHtml(item.name || (isVideo ? '这段视频' : item.type === 'file' ? '这个文件' : '这张照片'))}</p>
      </div>
      <button class="info-close" data-close aria-label="关闭">${icon('close', 14)}</button>
    </div>
    ${fileInfoGroup(item)}
    <div id="infoTechWrap">${tech}</div>
    <div class="sheet-actions"><button class="btn ghost" data-close>关闭</button></div>
  `);

  if (!isVideo || cached) return;

  const meta = await ensureVideoMeta(item);
  if (state.sheetItemId !== id) return;
  const wrap = $('#infoTechWrap');
  if (!wrap) return;

  if (meta) {
    wrap.innerHTML = videoInfoGroup(item, meta) + audioInfoGroup(meta);
  } else {
    wrap.innerHTML = `<div class="info-group" id="infoTech">
      <div class="info-title">视频</div>
      ${infoRow('时长', item.duration ? fmtDur(item.duration) : '')}
      ${infoRow('分辨率', item.width && item.height ? `${item.width} × ${item.height}` : '')}
      <div class="info-note">这个文件读不到更多参数（可能是 WebM 或特殊编码），但不影响播放。</div>
    </div>`;
  }
}

/* ------------------------------------------------------------ 连接成一组 */
let connectPair = null;

function connectThumbHtml(item) {
  const thumb = state.thumbUrls.get(item.id);
  const isVideo = item.type === 'video';
  return `${thumb ? `<img src="${thumb}" alt="" loading="lazy">` : `<span class="cc-ph">${icon(item.type === 'file' ? 'file' : isVideo ? 'film' : 'image', 22)}</span>`}
    ${isVideo && item.duration > 0 ? `<span class="cc-dur">${fmtDur(item.duration)}</span>` : ''}`;
}

function openConnectPicker(id) {
  const source = state.items.find((item) => item.id === id);
  if (!source) return;

  const existing = groupOf(id);
  if (existing) {
    openAddToGroupPicker(existing.id);
    return;
  }

  const candidates = state.items
    .filter((item) => item.id !== id && item.type === source.type && !groupOf(item.id))
    .sort((a, b) => b.createdAt - a.createdAt);

  if (!candidates.length) {
    toast(`还需要一${typePhrase(source.type)}才能连接`, 2600);
    return;
  }

  state.sheetItemId = id;
  const isVideo = source.type === 'video';
  showSheet(`
    <div class="sheet-head">
      <h3>连接另一${typePhrase(source.type)}</h3>
      <p>选${typePhrase(source.type)}，会放进同一个卡片，共用一套关键词，原来的两份都保留。</p>
    </div>
    <div class="connect-grid ${candidates.length === 1 ? 'one' : candidates.length === 2 ? 'two' : ''}">
      ${candidates.map((candidate) => `<button class="connect-cell" data-connect="${candidate.id}" aria-label="选择 ${escapeHtml(candidate.name || typeNoun(source.type))}">
        ${connectThumbHtml(candidate)}
        <span class="cc-kw">${escapeHtml((candidate.keywords && candidate.keywords[0]) || candidate.name || '未命名')}</span>
      </button>`).join('')}
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

function openAddToGroupPicker(groupId) {
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) return;

  if (group.itemIds.length >= GROUP_MAX) {
    toast(`一组最多连接 ${GROUP_MAX} 个`, 2600);
    return;
  }

  const first = state.items.find((item) => item.id === group.itemIds[0]);
  if (!first) return;

  const candidates = state.items
    .filter((item) => item.type === first.type && !groupOf(item.id))
    .sort((a, b) => b.createdAt - a.createdAt);

  if (!candidates.length) {
    toast(`没有可添加的${typeNoun(first.type)}了`, 2600);
    return;
  }

  state.sheetGroupId = groupId;
  showSheet(`
    <div class="sheet-head">
      <h3>添加到这组</h3>
      <p>当前已连接 ${group.itemIds.length} 个，最多 ${GROUP_MAX} 个。新加的会共用同一套关键词。</p>
    </div>
    <div class="connect-grid ${candidates.length === 1 ? 'one' : candidates.length === 2 ? 'two' : ''}">
      ${candidates.map((candidate) => `<button class="connect-cell" data-gconnect="${candidate.id}" aria-label="添加 ${escapeHtml(candidate.name || typeNoun(first.type))}">
        ${connectThumbHtml(candidate)}
        <span class="cc-kw">${escapeHtml((candidate.keywords && candidate.keywords[0]) || candidate.name || '未命名')}</span>
      </button>`).join('')}
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

async function addToGroup(groupId, targetId) {
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) return;

  if (group.itemIds.length >= GROUP_MAX) {
    toast(`一组最多连接 ${GROUP_MAX} 个`, 2600);
    return;
  }

  const target = state.items.find((item) => item.id === targetId);
  const first = state.items.find((item) => item.id === group.itemIds[0]);
  if (!target || !first || target.type !== first.type || groupOf(target.id)) {
    toast('这个内容已经不能添加了');
    return;
  }

  const keywords = [];
  const seen = new Set();
  for (const keyword of [...(group.keywords || []), ...(target.keywords || [])]) {
    const key = String(keyword).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      keywords.push(keyword);
    }
  }

  const itemIds = [...group.itemIds, target.id];
  const nextPinned = Boolean(group.pinned || target.pinned);

  try {
    await updateGroup(groupId, {
      itemIds,
      keywords,
      pinned: nextPinned,
      pinnedAt: nextPinned ? (group.pinnedAt || Date.now()) : null,
    });
    for (const id of itemIds) {
      await updateItem(id, { keywords, pinned: false, pinnedAt: null });
    }
  } catch (err) {
    console.error('添加失败', err);
    toast('添加失败，请重试', 2600);
    return;
  }

  hideSheet();
  await refresh();
  scrollToGroup(groupId);
  toast(`已添加，这组现在有 ${itemIds.length} 个`, 2200);
  haptic();
}

function openGroupConfirm(sourceId, targetId) {
  const a = state.items.find((item) => item.id === sourceId);
  const b = state.items.find((item) => item.id === targetId);
  if (!a || !b || a.type !== b.type) return;
  if (groupOf(a.id) || groupOf(b.id)) {
    toast('其中一段已经在连接里');
    return;
  }

  connectPair = { a: sourceId, b: targetId, layout: 'row' };
  state.sheetItemId = sourceId;
  const isVideo = a.type === 'video';

  showSheet(`
    <div class="sheet-head">
      <h3>连接两${typePhrase(a.type)}</h3>
      <p>两份会放进同一个卡片，共用一套关键词；原内容保留，随时可以拆开。</p>
    </div>
    <div class="connect-pair">
      <div class="cp-item">${connectThumbHtml(a)}</div>
      <span class="cp-plus">+</span>
      <div class="cp-item">${connectThumbHtml(b)}</div>
    </div>
    <div class="group-title">排列方式</div>
    <div class="choice-row">
      <button class="choice on" data-glayout="row">左右并排</button>
      <button class="choice" data-glayout="col">上下排列</button>
    </div>
    <div class="connect-note">连接后可以用顶部「大小」调整整个卡片在页面里的显示比例。</div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn primary" id="groupCreate">放到一起</button>
    </div>
  `);
}

async function createGroup() {
  const pair = connectPair;
  if (!pair) return;

  const a = state.items.find((item) => item.id === pair.a);
  const b = state.items.find((item) => item.id === pair.b);
  if (!a || !b || a.type !== b.type) {
    toast('影像已不存在');
    return;
  }
  if (groupOf(a.id) || groupOf(b.id)) {
    toast('其中一段已经在连接里');
    return;
  }

  const keywords = [];
  const seen = new Set();
  for (const keyword of [...(a.keywords || []), ...(b.keywords || [])]) {
    const key = String(keyword).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      keywords.push(keyword);
    }
  }

  const wasPinned = Boolean(a.pinned || b.pinned);
  const group = {
    id: uid(),
    itemIds: [a.id, b.id],
    keywords,
    pinned: wasPinned,
    pinnedAt: wasPinned ? Date.now() : null,
    createdAt: Date.now(),
    layout: pair.layout === 'col' ? 'col' : 'row',
  };

  try {
    await saveGroup(group);
    await updateItem(a.id, { keywords, pinned: false, pinnedAt: null });
    await updateItem(b.id, { keywords, pinned: false, pinnedAt: null });
  } catch (err) {
    console.error('连接失败', err);
    try { await deleteGroup(group.id); } catch (cleanupError) { /* 忽略 */ }
    toast('连接失败，请重试', 2600);
    return;
  }

  connectPair = null;
  hideSheet();
  await refresh();
  scrollToGroup(group.id);
  toast('已放进同一个卡片，共用一套关键词', 2400);
  haptic();
}

function openGroupActions(groupId) {
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) return;
  const items = groupItems(group);
  if (items.length < 2) return;

  const a = items[0];
  const totalSize = items.reduce((sum, item) => sum + (item.size || 0), 0);
  const keywords = group.keywords || [];
  const layoutText = group.layout === 'col' ? '上下排列' : '左右并排';

  state.sheetGroupId = groupId;
  showSheet(`
    <div class="sheet-head">
      <h3>${escapeHtml(keywords[0] || '连接的影像')}</h3>
      <p>${typeNoun(a.type)} · ${items.length} ${typeMeasure(a.type)} · ${fmtBytes(totalSize)} · 共用关键词</p>
    </div>
    <div class="sheet-list">
      ${items.length < GROUP_MAX ? `<button class="sheet-row" data-gact="add">${icon('plus', 18)}继续添加<span class="sub">最多 ${GROUP_MAX} 个</span></button>` : ''}
      <button class="sheet-row" data-gact="pin">${icon('pin', 18)}${group.pinned ? '取消置顶' : '置顶'}<span class="sub">${group.pinned ? '放回影像流' : '把这个卡片固定在顶部'}</span></button>
      <button class="sheet-row" data-gact="edit">${icon('tag', 18)}编辑关键词<span class="sub">${keywords.length} 个 · ${items.length} 个共用</span></button>
      <button class="sheet-row" data-gact="layout">${icon('grid', 18)}排列方式<span class="sub">${layoutText}</span></button>
      <button class="sheet-row" data-gact="swap">${icon('swipe', 18)}换一下顺序<span class="sub">把第一个移到最后</span></button>
      <button class="sheet-row" data-gact="unlink">${icon('link', 18)}拆开连接<span class="sub">${items.length} 个回到影像流</span></button>
      <button class="sheet-row danger" data-gact="delete">${icon('trash', 18)}删除整组<span class="sub">${fmtBytes(totalSize)}</span></button>
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

async function toggleGroupPin(groupId, scrollBack = false) {
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) return;

  const nextPinned = !group.pinned;
  await updateGroup(groupId, {
    pinned: nextPinned,
    pinnedAt: nextPinned ? Date.now() : null,
  });
  await refresh();

  if (state.viewerId && group.itemIds.includes(state.viewerId)) {
    const fresh = state.items.find((item) => item.id === state.viewerId);
    if (fresh) renderViewerInfo(fresh);
  }

  toast(nextPinned ? '已置顶' : '已取消置顶', 1400);
  haptic();
  if (scrollBack) scrollToGroup(groupId);
}

async function toggleGroupLayout(groupId) {
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) return;
  const next = group.layout === 'col' ? 'row' : 'col';
  await updateGroup(groupId, { layout: next });
  await refresh();
  hideSheet();
  toast(next === 'col' ? '已改为上下排列' : '已改为左右并排', 1600);
  haptic();
}

async function swapGroup(groupId) {
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) return;
  await updateGroup(groupId, { itemIds: [...group.itemIds.slice(1), group.itemIds[0]] });
  await refresh();
  hideSheet();
  toast('已调换顺序', 1600);
  haptic();
}

async function unlinkGroup(groupId) {
  await deleteGroup(groupId);
  await refresh();
  hideSheet();
  toast('已拆开，都回到影像流', 2000);
  haptic();
}

function openGroupDeleteConfirm(groupId) {
  const group = state.groups.find((item) => item.id === groupId);
  if (!group) return;
  const items = groupItems(group);
  if (items.length < 2) return;
  const totalSize = items.reduce((sum, item) => sum + (item.size || 0), 0);

  state.sheetGroupId = groupId;
  state.confirm = async () => {
    for (const item of items) {
      await deleteItem(item.id);
    }
    await deleteGroup(groupId);
    if (state.viewerId && items.some((item) => item.id === state.viewerId)) closeViewer();
    hideSheet();
    await refresh();
    toast('已删除整组', 1600);
    haptic();
  };

  showSheet(`
    <div class="sheet-head">
      <h3>删除整组影像？</h3>
      <p>${items.length} 个文件和关键词都会从本机移除，无法恢复。共 ${fmtBytes(totalSize)}。</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-confirm>删除整组</button>
    </div>
  `);
}

function scrollToGroup(groupId) {
  requestAnimationFrame(() => {
    const el = feed.querySelector(`[data-group="${groupId}"]`);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}

function openActions(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;

  const group = groupOf(id);
  if (group) {
    openGroupActions(group.id);
    return;
  }

  state.sheetItemId = id;
  const title = (item.keywords && item.keywords[0]) || (item.type === 'video' ? '这段视频' : '这张照片');

  showSheet(`
    <div class="sheet-head">
      <h3>${escapeHtml(title)}</h3>
      <p>${fmtFull(item.createdAt)}</p>
    </div>
    ${mediaFacts(item)}
    <div class="sheet-list">
      <button class="sheet-row" data-act="pin">${icon('pin', 18)}${item.pinned ? '取消置顶' : '置顶'}<span class="sub">${item.pinned ? '放回影像流' : '固定在顶部'}</span></button>
      <button class="sheet-row" data-act="edit">${icon('tag', 18)}编辑关键词<span class="sub">${(item.keywords || []).length} 个</span></button>
      ${item.type === 'video' ? `<button class="sheet-row" data-act="cover">${icon('image', 18)}封面<span class="sub">${item.thumb ? '自定义一帧或相册图片' : '还没有封面，点此添加'}</span></button>` : ''}
      <button class="sheet-row" data-act="connect">${icon('link', 18)}连接另一${typeMeasure(item.type)}<span class="sub">放进同一个框</span></button>
      <button class="sheet-row" data-act="export">${icon('downloadBox', 18)}导出<span class="sub">${IS_APP ? '存到 下载/影匣' : '存到相册或分享'}</span></button>
      <button class="sheet-row danger" data-act="delete">${icon('trash', 18)}删除</button>
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

function openKeywordEditor(id, groupId = null) {
  let initialKeywords = [];
  let note = '用空格或逗号分隔；也可以直接点下面的历史关键词。';

  if (groupId) {
    const group = state.groups.find((item) => item.id === groupId);
    if (!group) return;
    initialKeywords = group.keywords || [];
    state.sheetItemId = null;
    state.sheetGroupId = groupId;
    state.editGroupId = groupId;
    note = '两段影像共用这套关键词；保存后两段会一起更新。';
  } else {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    initialKeywords = item.keywords || [];
    state.sheetItemId = id;
    state.editGroupId = null;
    note = '用空格或逗号分隔；也可以直接点下面的历史关键词。';
  }

  state.editEditor = null;

  showSheet(`
    <div class="sheet-head">
      <h3>关键词</h3>
      <p>${note}</p>
    </div>
    <div class="edit-wrap">
      <div class="kw-field" id="editField" data-placeholder="例如：海边 日落 旅行">
        <div class="kw-chips" id="editChips"></div>
        <input id="editInput" type="text" autocomplete="off" spellcheck="false" aria-label="编辑关键词">
      </div>
    </div>
    <div class="kw-history" id="kwHistory" hidden>
      <div class="kw-history-head"><span>关键词</span><span>点一下添加</span></div>
      <div class="kw-history-list" id="kwHistoryList"></div>
    </div>
    <button type="button" class="kw-cat-link" data-kwcatmgr>${icon('grid', 12)}管理关键词类别</button>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn primary" id="editSave">保存</button>
    </div>
  `);

  const field = $('#editField');
  const chips = $('#editChips');
  const input = $('#editInput');
  const historyWrap = $('#kwHistory');
  const historyList = $('#kwHistoryList');
  field.dataset.placeholder = '例如：海边 日落 旅行';

  let editor = null;
  const paintHistory = () => {
    if (!editor || !historyWrap || !historyList) return;

    const chosen = new Set(editor.values().map((v) => v.toLowerCase()));
    const groups = kwKeywordGroups(chosen, 80);

    if (!groups.length) {
      historyWrap.hidden = true;
      historyList.innerHTML = '';
      return;
    }

    historyWrap.hidden = false;
    historyList.innerHTML = groups.map((g) => `
      ${g.cat || state.kwCats.length ? `<div class="kw-cat-name ${g.cat ? '' : 'muted'}">${g.cat ? escapeHtml(g.cat.name) : '未归类'}</div>` : ''}
      ${g.kws.map((k) => `<button type="button" class="history-chip" data-history="${escapeHtml(k.text)}" aria-label="添加关键词 ${escapeHtml(k.text)}">${escapeHtml(k.text)}</button>`).join('')}
    `).join('');
  };

  editor = chipEditor(field, chips, input, initialKeywords, paintHistory);
  state.editEditor = editor;
  paintHistory();

  historyList.addEventListener('pointerdown', (event) => {
    const btn = event.target.closest('[data-history]');
    if (!btn) return;
    event.preventDefault();
    if (editor.add(btn.dataset.history)) haptic();
  });

  historyList.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const btn = event.target.closest('[data-history]');
    if (!btn) return;
    event.preventDefault();
    if (editor.add(btn.dataset.history)) haptic();
  });

  // 有历史词时先展示列表，不自动弹键盘；没有历史才自动聚焦输入框
  if (historyWrap.hidden) {
    setTimeout(() => input.focus(), 300);
  }
}

async function saveKeywords() {
  const editor = state.editEditor;
  const groupId = state.editGroupId;
  const id = state.sheetItemId;
  if (!editor) return;

  editor.commit();
  const keywords = editor.values();

  if (groupId) {
    const group = state.groups.find((item) => item.id === groupId);
    if (!group) return;
    await updateGroup(groupId, { keywords });
    for (const itemId of group.itemIds) {
      await updateItem(itemId, { keywords });
    }
    state.editGroupId = null;
    hideSheet();
    await refresh();

    if (state.viewerId && group.itemIds.includes(state.viewerId)) {
      const fresh = state.items.find((item) => item.id === state.viewerId);
      if (fresh) renderViewerInfo(fresh);
    }

    toast(keywords.length ? '整组关键词已更新' : '已清空整组关键词', 1600);
    haptic();
    return;
  }

  if (!id) return;
  await updateItem(id, { keywords });

  state.editEditor = null;
  hideSheet();
  await refresh();

  if (state.viewerId === id) {
    const fresh = state.items.find((i) => i.id === id);
    if (fresh) renderViewerInfo(fresh);
  }

  toast(keywords.length ? '关键词已更新' : '已清空关键词', 1600);
  haptic();
}

/* ------------------------------------------------------- 关键词类别管理 */
function openKwCatManager() {
  state.kwCatAdding = null;
  state.kwCatEditName = null;
  state.kwCatDelArm = null;
  renderKwCatManager();
}

function renderKwCatManager() {
  const known = keywordList();
  const assigned = kwCatMap();
  const unassigned = known.filter((k) => !assigned.has(k.text.toLowerCase()));
  const cats = kwCatsSorted();

  const newBlock = `
    <div class="kwcat-newrow">
      <input class="kwcat-input" id="kwCatNewName" type="text" maxlength="12" placeholder="新类别名称，如：角色、场景" autocomplete="off">
      <button type="button" class="btn mini primary" id="kwCatCreate">创建</button>
    </div>`;

  const catBlocks = cats.map((cat) => {
    const keywords = cat.keywords || [];
    const adding = state.kwCatAdding === cat.id;
    const renaming = state.kwCatEditName === cat.id;
    const armed = state.kwCatDelArm === cat.id;

    const head = renaming
      ? `<div class="kwcat-inputrow">
           <input class="kwcat-input" id="kwCatNameInput" type="text" maxlength="12" value="${escapeHtml(cat.name)}" autocomplete="off">
           <button type="button" class="btn mini primary" data-kwcatrename="${cat.id}">保存</button>
         </div>`
      : `<div class="kwcat-head">
           <b>${escapeHtml(cat.name)}</b><span class="sub">${keywords.length} 个</span>
           <span class="kwcat-act">
             <button type="button" class="kwcat-icon" data-kwcatedit="${cat.id}" aria-label="重命名类别">${icon('info', 13)}</button>
             <button type="button" class="kwcat-icon danger" data-kwcatdel="${cat.id}" aria-label="删除类别">${icon('trash', 13)}</button>
           </span>
         </div>`;

    const chips = keywords.length
      ? `<div class="kwcat-chips">${keywords.map((k) => `
          <span class="kwcat-chip">${escapeHtml(k)}
            <button type="button" data-kwcatrm="${escapeHtml(k)}" data-catid="${cat.id}" aria-label="移出关键词 ${escapeHtml(k)}">${icon('close', 9)}</button>
          </span>`).join('')}</div>`
      : '<div class="kwcat-chips"><span class="kwcat-empty">还没有关键词</span></div>';

    const adder = adding ? `
      <div class="kwcat-adder">
        <div class="kwcat-un">
          ${unassigned.length
            ? unassigned.map((k) => `<button type="button" class="history-chip" data-kwcatpick="${escapeHtml(k.text)}" data-catid="${cat.id}">${escapeHtml(k.text)}</button>`).join('')
            : '<span class="kwcat-empty">影像里的关键词都归类完了，也可以直接输入新词。</span>'}
        </div>
        <div class="kwcat-inputrow">
          <input class="kwcat-input" id="kwCatNewKw" type="text" maxlength="24" placeholder="输入新关键词，回车加入「${escapeHtml(cat.name)}」" autocomplete="off">
          <button type="button" class="btn mini primary" data-kwcatadd="${cat.id}">加入</button>
        </div>
      </div>` : '';

    const delRow = armed ? `
      <div class="kwcat-delrow">
        <span>删除「${escapeHtml(cat.name)}」？关键词本身不受影响。</span>
        <span class="kwcat-delbtns">
          <button type="button" class="btn mini ghost" data-kwcatdelno>取消</button>
          <button type="button" class="btn mini danger" data-kwcatdel2="${cat.id}">删除</button>
        </span>
      </div>` : '';

    return `<div class="kwcat-block">
      ${head}
      ${chips}
      ${!renaming && !adding ? `<button type="button" class="kwcat-addbtn" data-kwcatadding="${cat.id}">+ 归类关键词到这里</button>` : ''}
      ${adder}
      ${delRow}
    </div>`;
  }).join('');

  showSheet(`
    <div class="sheet-head">
      <h3>关键词类别</h3>
      <p>把关键词手动归到类别里，比如「角色」「场景」。添加关键词和搜索时按类别挑选，搜索还能叠加多个类别精准筛选。</p>
    </div>
    ${newBlock}
    ${catBlocks || '<div class="kwcat-empty-block">还没有类别。先创建一个，比如「角色」或「场景」。</div>'}
    <div class="kwcat-hint">归类只影响挑选方式，不改影像上的关键词；删除类别后，里面的词会回到未归类状态。</div>
    <div class="sheet-actions"><button class="btn ghost" data-close>完成</button></div>
  `);

  const bindEnter = (selector, action) => {
    const el = $(selector);
    if (!el) return;
    el.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        action();
      }
    });
  };

  bindEnter('#kwCatNewName', () => kwCatCreate());
  bindEnter('#kwCatNameInput', () => {
    const el = $('#kwCatNameInput');
    if (el) kwCatRename(state.kwCatEditName, el.value);
  });
  bindEnter('#kwCatNewKw', () => {
    const el = $('#kwCatNewKw');
    if (el && state.kwCatAdding) kwCatAddKeyword(state.kwCatAdding, el.value);
  });
}

async function kwCatCreate() {
  const input = $('#kwCatNewName');
  const name = kwNormalize(input ? input.value : '');
  if (!name) {
    toast('先填一个类别名称', 1400);
    return;
  }
  if (state.kwCats.some((c) => c.name === name)) {
    toast('已经有这个名字的类别了', 1600);
    return;
  }
  if (state.kwCats.length >= 12) {
    toast('类别最多 12 个', 1600);
    return;
  }
  const cat = { id: uid(), name, keywords: [], createdAt: Date.now() };
  await saveKwCat(cat);
  state.kwCats.push(cat);
  state.kwCatAdding = cat.id;
  haptic();
  renderKwCatManager();
}

async function kwCatRename(id, raw) {
  const name = kwNormalize(raw);
  const cat = state.kwCats.find((c) => c.id === id);
  if (!cat) return;
  if (!name) {
    state.kwCatEditName = null;
    renderKwCatManager();
    return;
  }
  if (state.kwCats.some((c) => c.id !== id && c.name === name)) {
    toast('已经有这个名字的类别了', 1600);
    return;
  }
  cat.name = name;
  await updateKwCat(id, { name });
  state.kwCatEditName = null;
  haptic();
  renderKwCatManager();
}

async function kwCatDelete(id) {
  const cat = state.kwCats.find((c) => c.id === id);
  if (!cat) return;
  await deleteKwCat(id);
  state.kwCats = state.kwCats.filter((c) => c.id !== id);
  if (state.kwCatAdding === id) state.kwCatAdding = null;
  state.kwCatDelArm = null;
  toast(`已删除类别「${cat.name}」`, 1600);
  haptic();
  renderKwCatManager();
}

async function kwCatAddKeyword(catId, raw) {
  const cat = state.kwCats.find((c) => c.id === catId);
  if (!cat) return;
  const value = kwNormalize(raw);
  if (!value) return;

  const lower = value.toLowerCase();
  const owner = state.kwCats.find((c) => c.id !== catId && (c.keywords || []).some((k) => k.toLowerCase() === lower));
  if (owner) {
    owner.keywords = owner.keywords.filter((k) => k.toLowerCase() !== lower);
    await updateKwCat(owner.id, { keywords: owner.keywords });
    toast(`已从「${owner.name}」移到「${cat.name}」`, 1800);
  }

  cat.keywords = cat.keywords || [];
  if (!cat.keywords.some((k) => k.toLowerCase() === lower)) {
    cat.keywords.push(value);
    await updateKwCat(catId, { keywords: cat.keywords });
  }
  haptic();
  renderKwCatManager();
}

async function kwCatRemoveKeyword(catId, keyword) {
  const cat = state.kwCats.find((c) => c.id === catId);
  if (!cat) return;
  const lower = String(keyword).toLowerCase();
  const before = (cat.keywords || []).length;
  cat.keywords = (cat.keywords || []).filter((k) => k.toLowerCase() !== lower);
  if (cat.keywords.length === before) return;
  await updateKwCat(catId, { keywords: cat.keywords });
  haptic();
  renderKwCatManager();
}

/* ------------------------------------------------------------------ 导出 */
function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function exportToAndroid(blob, name, mime) {
  const bridge = window.AndroidBridge;
  if (!bridge || typeof bridge.beginExport !== 'function') return false;

  toast('正在导出…', 1200);
  let started = false;
  try {
    started = bridge.beginExport(name, mime);
    if (!started) {
      toast('导出失败：无法创建文件');
      return false;
    }

    const chunk = 512 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunk) {
      const buffer = await blob.slice(offset, offset + chunk).arrayBuffer();
      bridge.writeExportChunk(bufferToBase64(buffer));
      if (offset % (chunk * 8) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const saved = bridge.endExport();
    if (!saved) {
      toast('导出失败，请检查手机存储空间');
      return false;
    }

    // 旧版本桥接只会返回 true，这里兜底拼出路径
    const location = saved === true ? `下载/影匣/${name}` : String(saved);
    showExportDone(location);
    return true;
  } catch (err) {
    console.error('导出失败', err);
    try { if (started) bridge.endExport(); } catch (e) { /* 忽略 */ }
    toast('导出失败');
    return false;
  }
}

function openExportConfirm(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;

  const name = uidNameFor(item);
  const destination = IS_APP ? `下载/影匣/${name}` : '系统分享或浏览器下载记录';

  state.sheetItemId = id;
  state.confirm = async () => {
    hideSheet();
    await exportItem(id);
  };

  showSheet(`
    <div class="sheet-head">
      <h3>导出这份文件？</h3>
      <p>导出只是在本机复制一份，原件仍然留在影匣里。</p>
    </div>
    <div class="info-group">
      <div class="info-title">将导出</div>
      ${infoRow('文件', item.name || '未命名')}
      ${infoRow('类型', mediaTypeText(item))}
      ${infoRow('大小', fmtBytes(item.size))}
      ${infoRow('保存位置', destination)}
    </div>
    <div class="settings-note">
      ${IS_APP
        ? '导出完成后会显示实际保存路径，也可以在「文件管理 → 下载 → 影匣」找到。'
        : '浏览器会调起系统分享，或直接下载；具体保存位置取决于你选择的应用。'}
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn primary" data-confirm>开始导出</button>
    </div>
  `);
}

function showExportDone(location) {
  hideToast();
  showSheet(`
    <div class="sheet-head">
      <h3>已导出</h3>
      <p>文件已经保存到手机，可以在文件管理里找到。</p>
    </div>
    <div class="info-group">
      <div class="info-title">保存位置</div>
      ${infoRow('路径', location)}
    </div>
    <div class="settings-note">
      找不到时，打开手机的「文件管理」→「下载」→「影匣」。
    </div>
    <div class="sheet-actions"><button class="btn primary" data-close>知道了</button></div>
  `);
}

async function exportItem(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;

  let blob = null;
  try {
    blob = await getMedia(id);
  } catch (err) {
    toast('读取文件失败');
    return;
  }
  if (!blob) {
    toast('文件已丢失');
    return;
  }

  const name = uidNameFor(item);

  if (IS_APP) {
    await exportToAndroid(blob, name, item.mime || blob.type || 'application/octet-stream');
    return;
  }

  const file = new File([blob], name, { type: item.mime || blob.type || 'application/octet-stream' });

  if (navigator.canShare && navigator.share) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        toast('已通过分享保存，具体位置取决于你选择的相册或文件应用', 3000);
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
  toast('已开始下载，可在浏览器的下载记录里查看', 2600);
}

/* ------------------------------------------------------------------ 弹层 */
function showSheet(html) {
  hideToast();
  cleanupCoverPicker();
  sheetBody.innerHTML = html;
  sheet.scrollTop = 0;

  // 如果上一个弹层还在收起动画里，这里要重新把它拉起来，
  // 否则新的内容会被 320ms 后的清理一起清掉。
  const reopening = !sheet.classList.contains('on');
  if (sheet.hidden) {
    sheet.hidden = false;
    backdrop.hidden = false;
  }
  if (reopening) {
    backdrop.hidden = false;
    requestAnimationFrame(() => {
      backdrop.classList.add('on');
      sheet.classList.add('on');
    });
  }
}

function hideSheet() {
  if (sheet.hidden) return;
  connectPair = null;
  cleanupCoverPicker();
  sheet.classList.remove('on');
  backdrop.classList.remove('on');
  state.editEditor = null;
  state.editGroupId = null;
  state.sheetGroupId = null;
  state.confirm = null;
  state.sheetItemId = null;
  clearInterval(state.confirmTimer);
  state.confirmTimer = null;

  setTimeout(() => {
    if (!sheet.classList.contains('on')) {
      sheet.hidden = true;
      backdrop.hidden = true;
      sheetBody.innerHTML = '';
    }
  }, 320);
}

function openDeleteConfirm(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  const group = groupOf(id);

  state.sheetItemId = id;
  state.confirm = async () => {
    await deleteItem(id);
    if (group) await deleteGroup(group.id);
    if (state.viewerId === id) closeViewer();
    hideSheet();
    await refresh();
    toast(group ? '已删除并拆开连接' : '已删除', 1600);
    haptic();
  };

  const kindText = item.type === 'video' ? '视频' : item.type === 'file' ? '文件' : '照片';
  const kwText = (item.keywords || []).length
    ? item.keywords.slice(0, 4).join('、') + ((item.keywords || []).length > 4 ? ' 等' : '')
    : '';

  showSheet(`
    <div class="sheet-head">
      <h3>删除这份${kindText}？</h3>
      <p>删除后无法恢复。${group ? '它在连接里，删除会同时拆开连接，另一份会回到影像流。' : '文件会从本机永久移除。'}</p>
    </div>
    <div class="info-group">
      <div class="info-title">将删除</div>
      ${infoRow('文件', item.name || '未命名')}
      ${infoRow('类型', mediaTypeText(item))}
      ${infoRow('大小', fmtBytes(item.size))}
      ${kwText ? infoRow('关键词', kwText) : ''}
    </div>
    <div class="settings-note">
      如果还想留一份，请先取消，再点「导出」保存到手机。
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-confirm>永久删除</button>
    </div>
  `);
}

/* ------------------------------------------------------------------ 设置 */
/* ------------------------------------------------------------ 密码锁 */
const LOCK_TITLES = {
  unlock: ['输入密码', '输入 4 位数字解锁'],
  setup: ['设置密码', '输入 4 位数字，以后每次打开都要用'],
  confirm: ['再输一次', '确认刚才输入的密码'],
  verify: ['输入当前密码', '验证通过后才能继续'],
};

function paintLockPad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  lockPad.innerHTML = keys.map((key) => {
    if (!key) return '<span class="lock-key blank" aria-hidden="true"></span>';
    if (key === 'del') return `<button type="button" class="lock-key del" data-lock="del" aria-label="删除一位">⌫</button>`;
    return `<button type="button" class="lock-key" data-lock="${key}" aria-label="${key}">${key}</button>`;
  }).join('');
}

function paintLockTitles() {
  const [title, sub] = LOCK_TITLES[state.lockMode] || LOCK_TITLES.unlock;
  lockTitle.textContent = title;
  lockSub.textContent = state.lockMode === 'verify' && state.lockReason ? state.lockReason : sub;
}

function paintLockDots() {
  lockDots.innerHTML = Array.from({ length: PIN_LENGTH }, (_, index) => (
    `<i class="${index < state.lockBuffer.length ? 'on' : ''}"></i>`
  )).join('');
}

function setLockError(text, shake = false) {
  lockError.textContent = text || '';
  lockError.hidden = !text;
  if (shake) {
    lockDots.classList.remove('shake');
    void lockDots.offsetWidth;
    lockDots.classList.add('shake');
  }
}

function updateLockKeys() {
  const disabled = state.lockBusy || state.lockBlocked;
  lockPad.querySelectorAll('.lock-key[data-lock]').forEach((el) => {
    el.disabled = disabled;
  });
}

function startLockCooldown() {
  state.lockBlocked = true;
  updateLockKeys();
  clearInterval(state.lockTimer);

  const tick = () => {
    const left = Math.ceil((state.lockBlockedUntil - Date.now()) / 1000);
    if (left <= 0) {
      clearInterval(state.lockTimer);
      state.lockTimer = null;
      state.lockBlocked = false;
      updateLockKeys();
      setLockError('');
      return;
    }
    setLockError(`试错次数太多，请 ${left} 秒后再试`);
  };

  tick();
  state.lockTimer = setInterval(tick, 1000);
}

async function submitPin() {
  if (state.lockBusy || state.lockBlocked) return;
  if (state.lockBuffer.length !== PIN_LENGTH) return;

  const pin = state.lockBuffer;
  state.lockBusy = true;
  updateLockKeys();

  try {
    if (state.lockMode === 'setup') {
      state.lockSetupPin = pin;
      state.lockMode = 'confirm';
      state.lockBuffer = '';
      paintLockTitles();
      paintLockDots();
      setLockError('');
      return;
    }

    if (state.lockMode === 'confirm') {
      if (pin === state.lockSetupPin) {
        createPasscode(pin);
        const done = state.lockOnSuccess;
        state.lockSetupPin = '';
        closeLockScreen();
        toast('密码锁已开启', 2000);
        haptic();
        if (done) await done();
        return;
      }

      state.lockMode = 'setup';
      state.lockSetupPin = '';
      state.lockBuffer = '';
      paintLockTitles();
      paintLockDots();
      setLockError('两次输入不一致，请重新设置', true);
      return;
    }

    if (state.lockMode === 'verify') {
      if (verifyPasscode(pin)) {
        resetAttempts();
        const done = state.lockOnSuccess;
        closeLockScreen();
        if (done) await done();
        return;
      }

      const info = registerFailure();
      state.lockBuffer = '';
      paintLockDots();
      if (info.blocked) {
        state.lockBlockedUntil = Date.now() + info.remainingMs;
        startLockCooldown();
      } else {
        setLockError(`密码不对，还可以试 ${info.triesLeft} 次`, true);
      }
      return;
    }

    if (verifyPasscode(pin)) {
      resetAttempts();
      closeLockScreen();
      haptic();
      return;
    }

    const info = registerFailure();
    state.lockBuffer = '';
    paintLockDots();
    if (info.blocked) {
      state.lockBlockedUntil = Date.now() + info.remainingMs;
      startLockCooldown();
    } else {
      setLockError(`密码不对，还可以试 ${info.triesLeft} 次`, true);
    }
  } finally {
    state.lockBusy = false;
    updateLockKeys();
  }
}

function openLockScreen(mode, options = {}) {
  state.lockMode = mode;
  state.lockBuffer = '';
  state.lockSetupPin = '';
  state.lockOnSuccess = options.onSuccess || null;
  state.lockReason = options.reason || '';
  state.lockBusy = false;
  state.lockBlocked = false;
  state.lockBlockedUntil = 0;
  clearInterval(state.lockTimer);
  state.lockTimer = null;

  lockScreen.hidden = false;
  lockHelp.hidden = true;
  lockHelp.innerHTML = '';
  lockForgot.hidden = mode !== 'unlock';
  lockCancel.hidden = !options.cancelable;

  paintLockPad();
  paintLockTitles();
  paintLockDots();
  setLockError('');
  updateLockKeys();

  if (mode === 'unlock') {
    const attempt = attemptState();
    if (attempt.remainingMs > 0) {
      state.lockBlockedUntil = attempt.until;
      startLockCooldown();
    }
  }
}

function closeLockScreen() {
  clearInterval(state.lockTimer);
  state.lockTimer = null;
  state.lockBlocked = false;
  state.lockBlockedUntil = 0;
  state.lockBuffer = '';
  state.lockSetupPin = '';
  state.lockOnSuccess = null;
  state.lockBusy = false;
  state.locked = false;
  lockScreen.hidden = true;
  lockHelp.hidden = true;
  lockHelp.innerHTML = '';
}

function lockApp() {
  if (!hasPasscode() || !lockScreen.hidden) return false;
  if (state.pickerBusy) return false;

  hideSheet();
  if (!viewer.hidden) closeViewer();
  if (!searchView.hidden) closeSearch();
  if (!kwSuggest.hidden) kwSuggest.hidden = true;

  state.locked = true;
  openLockScreen('unlock');
  return true;
}

function openPasscodeSetup() {
  hideSheet();
  openLockScreen('setup', { onSuccess: () => openSettings() });
}

function openVerifyLock(reason, onSuccess) {
  hideSheet();
  openLockScreen('verify', { reason, cancelable: true, onSuccess });
}

function openLockSettings() {
  const on = hasPasscode();
  const auto = autoLockEnabled();
  const created = on ? passcodeCreatedAt() : 0;

  showSheet(`
    <div class="sheet-head">
      <h3>密码锁</h3>
      <p>打开 App 时先输入 4 位数字。密码只在本机校验，不会上传；它锁住的是界面，文件本身没有加密。</p>
    </div>
    <div class="sheet-list">
      ${on ? `<button class="sheet-row" data-lockact="now">${icon('lock', 18)}立即锁定<span class="sub">马上锁住界面</span></button>` : ''}
      <button class="sheet-row" data-lockact="${on ? 'change' : 'set'}">${icon('key', 18)}${on ? '修改密码' : '设置密码'}<span class="sub">4 位数字</span></button>
      ${on ? `<button class="sheet-row" data-lockact="auto">${icon('clock', 18)}自动锁定<span class="sub">${auto ? '离开 15 秒后' : '已关闭'}</span></button>` : ''}
      ${on ? `<button class="sheet-row danger" data-lockact="off">${icon('unlock', 18)}关闭密码锁<span class="sub">需要输入当前密码</span></button>` : ''}
    </div>
    <div class="settings-note">
      <b>请记住密码</b><br>
      密码只存在这台设备上，没有找回入口。忘记后只能清空全部影像重新开始${created ? `；当前密码设置于 ${fmtFull(created)}` : ''}。
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>关闭</button></div>
  `);
}

function openForgotPasscode() {
  lockHelp.hidden = false;
  lockHelp.innerHTML = `
    <div class="lock-help-card">
      <h3>密码无法找回</h3>
      <p>密码只保存在这台设备上，没有云端、也没有找回入口。唯一的办法是<b>清空全部影像</b>，再重新设置密码。</p>
      <div class="lock-help-actions">
        <button class="btn ghost" data-lockhelp="cancel">返回</button>
        <button class="btn danger" data-lockhelp="wipe">清空并重设</button>
      </div>
    </div>`;
}

async function forgotWipe() {
  try {
    await clearAll();
    removePasscode();
    resetAttempts();
    closeLockScreen();
    await refresh();
    toast('已清空全部影像，可以重新设置密码', 3200);
  } catch (err) {
    console.error('清空失败', err);
    toast('清空失败，请重试', 2600);
  }
}

function bindLockEvents() {
  lockPad.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-lock]');
    if (!btn || state.lockBusy || state.lockBlocked) return;

    const key = btn.dataset.lock;
    if (key === 'del') {
      state.lockBuffer = state.lockBuffer.slice(0, -1);
    } else if (state.lockBuffer.length < PIN_LENGTH) {
      state.lockBuffer += key;
      haptic();
    }

    setLockError('');
    paintLockDots();

    if (state.lockBuffer.length === PIN_LENGTH) {
      setTimeout(() => { submitPin(); }, 90);
    }
  });

  lockForgot.addEventListener('click', openForgotPasscode);
  lockCancel.addEventListener('click', () => closeLockScreen());

  lockHelp.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-lockhelp]');
    if (!btn) return;
    const action = btn.dataset.lockhelp;

    if (action === 'cancel') {
      lockHelp.hidden = true;
      lockHelp.innerHTML = '';
      return;
    }

    if (action === 'wipe') {
      lockHelp.innerHTML = `
        <div class="lock-help-card">
          <h3>再确认一次</h3>
          <p>清空后，<b>${state.items.length} 段影像</b>、全部关键词、关键词类别和连接分组都会永久删除，无法恢复。</p>
          <div class="lock-help-actions">
            <button class="btn ghost" data-lockhelp="cancel">取消</button>
            <button class="btn danger" data-lockhelp="confirm">永久清空</button>
          </div>
        </div>`;
      return;
    }

    if (action === 'confirm') {
      btn.disabled = true;
      btn.textContent = '正在清空…';
      forgotWipe();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (lockScreen.hidden) return;

    if (event.key === 'Backspace') {
      event.preventDefault();
      if (state.lockBuffer.length) {
        state.lockBuffer = state.lockBuffer.slice(0, -1);
        paintLockDots();
        setLockError('');
      }
      return;
    }

    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      if (state.lockBusy || state.lockBlocked || state.lockBuffer.length >= PIN_LENGTH) return;
      state.lockBuffer += event.key;
      setLockError('');
      paintLockDots();
      if (state.lockBuffer.length === PIN_LENGTH) setTimeout(() => { submitPin(); }, 90);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      state.hiddenAt = Date.now();
      return;
    }
    if (!hasPasscode() || !autoLockEnabled()) return;
    if (state.pickerBusy) return;
    if (Date.now() - (state.hiddenAt || 0) < 15000) return;
    lockApp();
  });
}

function openSettings() {
  const totalSize = state.items.reduce((sum, i) => sum + (i.size || 0), 0);
  const kws = keywordList().length;

  const noteHtml = IS_APP
    ? '数据保存在这个 App 内，卸载 App 会一起清除，不会上传到任何服务器。'
    : '全部存在当前手机浏览器的本地数据库（IndexedDB）里，不上传、不联网。清除浏览器数据、卸载浏览器会一起清除。';

  showSheet(`
    <div class="sheet-head">
      <h3>设置</h3>
      <p>一个不联网的私人影像匣。数据只留在你自己的设备上。</p>
    </div>
    <div class="storage-card">
      <div class="storage-top">
        <b>${state.items.length} 段影像 · ${fmtBytes(totalSize)}</b>
        <span id="storageQuota">统计中…</span>
      </div>
      <div class="bar"><i id="storageBar"></i></div>
    </div>
    <div class="group-title">浏览</div>
    <div class="sheet-list">
      <button class="sheet-row" id="swipeDirBtn">${icon('swipe', 18)}滑动方向<span class="sub" id="swipeDirState">${swipeDirectionLabel()}</span></button>
      <button class="sheet-row" id="kwCatBtn">${icon('grid', 18)}关键词类别<span class="sub" id="kwCatState">${state.kwCats.length ? `${state.kwCats.length} 个类别` : '未创建'}</span></button>
    </div>
    <div class="group-title">数据</div>
    <div class="sheet-list">
      <button class="sheet-row" id="passcodeBtn">${icon('lock', 18)}密码锁<span class="sub" id="passcodeState">${hasPasscode() ? '已开启' : '未设置'}</span></button>
      <button class="sheet-row" id="persistBtn">${icon('harddrive', 18)}存储保护<span class="sub" id="persistState">检查中</span></button>
      <div class="sheet-row">${icon('key', 18)}关键词<span class="sub">${kws} 个</span></div>
    </div>
    <div class="settings-note">
      <b>数据存在哪里？</b><br>
      ${noteHtml}${hasPasscode() ? '<br>密码锁只锁住界面，文件没有加密；忘记密码无法找回。' : ''}
    </div>
    <div class="sheet-list">
      <button class="sheet-row danger" id="wipeBtn">${icon('trash', 18)}清空全部影像<span class="sub">${state.items.length} 段</span></button>
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>关闭</button></div>
  `);

  loadStorageUI();
}

async function loadStorageUI() {
  const info = await storageInfo();
  const quotaEl = $('#storageQuota');
  const barEl = $('#storageBar');
  const persistEl = $('#persistState');
  if (!quotaEl || !barEl || !persistEl) return;

  if (info.supported && info.usage) {
    const usedLabel = IS_APP ? '已用' : '浏览器已用';
    quotaEl.textContent = `${usedLabel} ${fmtBytes(info.usage)}${info.quota ? ` / ${fmtBytes(info.quota)}` : ''}`;
  } else {
    quotaEl.textContent = '浏览器未提供容量信息';
  }

  if (barEl) {
    const percent = state.items.length === 0
      ? 0
      : (info.quota ? Math.min(100, Math.max(1.6, (info.usage / info.quota) * 100)) : 0);
    barEl.style.width = `${percent}%`;
  }

  persistEl.textContent = info.persisted ? '已保护' : '未保护';
}

/* ------------------------------------------------------- 滑动方向 / 视频封面 */
function swipeDirectionLabel() {
  return swipeDirection === 'prev' ? '左滑上一条' : '左滑下一条';
}

function setSwipeDirection(value) {
  if (value !== 'prev' && value !== 'next') return;
  swipeDirection = value;
  try {
    localStorage.setItem(SWIPE_DIR_KEY, value);
  } catch (err) { /* 忽略 */ }
  const label = $('#swipeDirState');
  if (label) label.textContent = swipeDirectionLabel();
  toast(value === 'prev' ? '已设为：左滑上一条' : '已设为：左滑下一条', 1600);
}

function applyMediaSize() {
  const size = MEDIA_SIZES.find((item) => item.id === mediaSize) || MEDIA_SIZES[1];
  const root = document.documentElement;
  root.style.setProperty('--bubble-max', `${size.bubble}px`);
  root.style.setProperty('--media-max-h', `${size.height}px`);
}

function setMediaSize(id) {
  const size = MEDIA_SIZES.find((item) => item.id === id);
  if (!size) return;
  mediaSize = id;
  try {
    localStorage.setItem(MEDIA_SIZE_KEY, id);
  } catch (err) { /* 忽略 */ }
  applyMediaSize();
  toast(`影像大小：${size.label}`, 1400);
  haptic();
}

function openMediaSizeSheet() {
  const rows = MEDIA_SIZES.map((size) => {
    const active = size.id === mediaSize;
    return `<button class="sheet-row ${active ? 'is-active' : ''}" data-size="${size.id}">
      <span class="size-glyph ${size.id}" aria-hidden="true"></span>
      <span>${size.label}</span>
      <span class="sub">${size.hint}</span>
      ${active ? `<span class="row-check size-check">${icon('check', 15)}</span>` : ''}
    </button>`;
  }).join('');

  showSheet(`
    <div class="sheet-head">
      <h3>影像大小</h3>
      <p>调整照片和视频在页面里的显示大小，选择会记住。</p>
    </div>
    <div class="sheet-list">${rows}</div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

function openSwipeDirectionSheet() {
  const isPrev = swipeDirection === 'prev';
  showSheet(`
    <div class="sheet-head">
      <h3>滑动方向</h3>
      <p>选择播放页左右滑动时切换影像的方向，立即生效，并会记住。</p>
    </div>
    <div class="sheet-list">
      <button class="sheet-row ${isPrev ? 'is-active' : ''}" data-swipe="prev">
        ${icon('swipe', 18)}<span>左滑上一条，右滑下一条</span>
        ${isPrev ? `<span class="row-check">${icon('check', 16)}</span>` : ''}
      </button>
      <button class="sheet-row ${isPrev ? '' : 'is-active'}" data-swipe="next">
        ${icon('swipe', 18)}<span>左滑下一条，右滑上一条</span>
        ${isPrev ? '' : `<span class="row-check">${icon('check', 16)}</span>`}
      </button>
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

let coverPicker = null;

function cleanupCoverPicker() {
  if (!coverPicker) return;
  const { video, url, previewUrl } = coverPicker;
  coverPicker = null;
  try {
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  } catch (err) { /* 忽略 */ }
  if (url) URL.revokeObjectURL(url);
  if (previewUrl) URL.revokeObjectURL(previewUrl);
}

async function openCoverPicker(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item || item.type !== 'video') return;

  state.sheetItemId = id;

  showSheet(`
    <div class="sheet-head">
      <h3>自定义封面</h3>
      <p>拖动进度条挑一帧，也可以从相册选一张图片。</p>
    </div>
    <div class="cover-stage" id="coverStage">
      <div class="cover-loading" id="coverLoading"><span class="spinner"></span>正在读取视频…</div>
    </div>
    <div class="cover-scrub">
      <input type="range" id="coverRange" min="0" max="1000" step="1" value="500" disabled aria-label="选择封面位置">
      <div class="cover-time"><span id="coverTime">--:--</span><span id="coverTotal">--:--</span></div>
    </div>
    <div class="cover-quick">
      <button type="button" class="quick-chip" data-cover-at="start" disabled>第一帧</button>
      <button type="button" class="quick-chip" data-cover-at="middle" disabled>中间帧</button>
      <button type="button" class="quick-chip" data-cover-file>从相册选一张</button>
    </div>
    <div class="cover-note" id="coverPickerStatus" hidden></div>
    <input type="file" id="coverFileInput" accept="image/*" hidden>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn primary" id="coverSave" disabled>设为封面</button>
    </div>
  `);

  const stage = $('#coverStage');
  const loading = $('#coverLoading');
  const range = $('#coverRange');
  const timeEl = $('#coverTime');
  const totalEl = $('#coverTotal');
  const saveBtn = $('#coverSave');
  const statusEl = $('#coverPickerStatus');
  const fileInput = $('#coverFileInput');
  const startChip = sheetBody.querySelector('[data-cover-at="start"]');
  const middleChip = sheetBody.querySelector('[data-cover-at="middle"]');

  let video = null;
  let duration = item.duration > 0 ? item.duration : 0;
  let pendingThumb = null;
  let previewImg = null;
  let ready = false;
  let seekToken = 0;

  const setStatus = (text, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    statusEl.classList.toggle('is-error', Boolean(text) && isError);
    statusEl.hidden = !text;
  };

  const refreshSave = () => {
    saveBtn.disabled = !(pendingThumb || ready);
  };

  const showPreviewImage = (thumb) => {
    if (video) video.style.visibility = 'hidden';
    if (loading) loading.hidden = true;
    if (previewImg) previewImg.remove();
    if (coverPicker && coverPicker.previewUrl) URL.revokeObjectURL(coverPicker.previewUrl);
    const url = URL.createObjectURL(thumb);
    if (coverPicker) coverPicker.previewUrl = url;
    previewImg = document.createElement('img');
    previewImg.className = 'cover-image';
    previewImg.src = url;
    previewImg.alt = '封面预览';
    stage.appendChild(previewImg);
  };

  const backToVideo = () => {
    if (previewImg) {
      previewImg.remove();
      previewImg = null;
    }
    if (coverPicker && coverPicker.previewUrl) {
      URL.revokeObjectURL(coverPicker.previewUrl);
      coverPicker.previewUrl = null;
    }
    if (video) video.style.visibility = '';
    pendingThumb = null;
    setStatus('');
    refreshSave();
  };

  const seekTo = (ratio) => {
    if (!video || !duration) return;
    const t = Math.max(0, Math.min(duration - 0.03, duration * ratio));
    const token = ++seekToken;
    timeEl.textContent = fmtDur(t);
    setStatus('');
    ready = false;
    refreshSave();
    try {
      video.currentTime = t;
    } catch (err) {
      setStatus('这段视频不支持拖动预览，可以点「从相册选一张」', true);
      return;
    }

    // 大视频跳转偶尔很慢：只要已经有画面，就允许先保存当前这一帧
    setTimeout(() => {
      if (token !== seekToken || ready || pendingThumb) return;
      if (video && video.readyState >= 2 && video.videoWidth) {
        ready = true;
        refreshSave();
        setStatus('这段视频跳转较慢，可以直接保存当前画面');
      } else {
        setStatus('这段视频比较大，正在定位画面。可以点「第一帧」先取开头的一帧');
      }
    }, 8000);
  };

  try {
    const blob = await getMedia(id);
    if (!blob) throw new Error('文件已丢失');

    const url = URL.createObjectURL(blob);
    coverPicker = { video: null, url, previewUrl: null };

    video = document.createElement('video');
    video.className = 'cover-video';
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.preload = 'auto';
    coverPicker.video = video;
    stage.appendChild(video);

    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeEventListener('error', onError);
        fn(arg);
      };
      const onMeta = () => finish(resolve);
      const onError = () => finish(reject, new Error('视频读取失败'));
      const timer = setTimeout(() => finish(reject, new Error('读取超时')), 25000);
      video.addEventListener('loadedmetadata', onMeta);
      video.addEventListener('error', onError);
    });

    const realDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (realDuration) duration = realDuration;
    if (!duration) throw new Error('读不到时长');

    video.addEventListener('seeked', () => {
      if (!video) return;
      if (loading) loading.hidden = true;
      timeEl.textContent = fmtDur(video.currentTime);
      if (video.readyState >= 2) {
        ready = true;
        refreshSave();
      }
    });

    video.addEventListener('loadeddata', () => {
      if (!video) return;
      if (loading) loading.hidden = true;
      if (video.currentTime <= 0.01) {
        ready = true;
        refreshSave();
      }
    });

    totalEl.textContent = fmtDur(duration);
    range.disabled = false;
    startChip.disabled = false;
    middleChip.disabled = false;
    range.value = '500';
    seekTo(0.5);
  } catch (err) {
    console.error('封面预览失败', err);
    if (loading) loading.hidden = true;
    setStatus('这段视频预览不了，可以从相册选一张图片作为封面。', true);
  }

  range.addEventListener('input', () => {
    if (!duration || range.disabled) return;
    timeEl.textContent = fmtDur((Number(range.value) / 1000) * duration);
  });

  range.addEventListener('change', () => {
    if (range.disabled) return;
    backToVideo();
    seekTo(Number(range.value) / 1000);
  });

  startChip.addEventListener('click', () => {
    if (startChip.disabled || !video) return;
    backToVideo();
    range.value = '0';
    seekTo(0);
  });

  middleChip.addEventListener('click', () => {
    if (middleChip.disabled || !video) return;
    backToVideo();
    range.value = '500';
    seekTo(0.5);
  });

  sheetBody.querySelector('[data-cover-file]').addEventListener('click', () => {
    markPickerOpen();
    fileInput.click();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    setStatus('正在读取图片…');
    try {
      const info = await thumbFromImageFile(file);
      pendingThumb = info.thumb;
      showPreviewImage(info.thumb);
      setStatus('将使用这张图片作为封面');
      refreshSave();
    } catch (err) {
      console.error('封面图片读取失败', err);
      setStatus('这张图片读取失败，换一张试试', true);
    } finally {
      fileInput.value = '';
    }
  });

  saveBtn.addEventListener('click', async () => {
    if (saveBtn.disabled) return;
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';

    try {
      let thumb = pendingThumb;
      if (!thumb) {
        if (!video) throw new Error('视频还没准备好');
        thumb = await thumbFromVideo(video);
      }

      await updateItem(id, { thumb });
      await refresh();
      hideSheet();
      toast('封面已更新', 1800);
      haptic();
    } catch (err) {
      console.error('保存封面失败', err);
      setStatus(`保存失败：${err.message || '请重试'}`, true);
      saveBtn.textContent = '设为封面';
      refreshSave();
    }
  });
}

function openWipeConfirm() {
  const count = state.items.length;
  const groups = state.groups.length;
  const totalSize = state.items.reduce((sum, item) => sum + (item.size || 0), 0);
  const keywords = keywordList().length;

  if (!count && !groups) {
    toast('现在没有影像可以清空', 1800);
    return;
  }

  state.sheetItemId = null;
  showSheet(`
    <div class="sheet-head">
      <h3>清空全部影像？</h3>
      <p>删除后没有回收站，也无法恢复。</p>
    </div>
    <div class="wipe-list">
      <div><span>影像</span><b>${count} 段 · ${fmtBytes(totalSize)}</b></div>
      <div><span>关键词</span><b>${keywords} 个</b></div>
      <div><span>连接分组</span><b>${groups} 组</b></div>
    </div>
    <div class="settings-note">
      <b>删除前请确认</b><br>
      重要的影像先用「导出」存到手机。清空后这些内容都会一起消失，无法找回。
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-wipe-next>继续</button>
    </div>
  `);
}

function openWipeFinal() {
  const count = state.items.length;
  const totalSize = state.items.reduce((sum, item) => sum + (item.size || 0), 0);

  state.confirm = async () => {
    await clearAll();
    if (!viewer.hidden) closeViewer();
    if (!searchView.hidden) closeSearch();
    hideSheet();
    await refresh();
    resetAttempts();
    toast('已清空全部影像', 2400);
    haptic();
  };

  showSheet(`
    <div class="sheet-head">
      <h3>最后确认</h3>
      <p>${count} 段影像（${fmtBytes(totalSize)}）和全部关键词将被永久删除，无法恢复。</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-confirm id="wipeConfirm" disabled>请稍候 3</button>
    </div>
  `);

  clearInterval(state.confirmTimer);
  let left = 3;
  state.confirmTimer = setInterval(() => {
    left -= 1;
    const btn = $('#wipeConfirm');
    if (!btn) {
      clearInterval(state.confirmTimer);
      state.confirmTimer = null;
      return;
    }
    if (left > 0) {
      btn.textContent = `请稍候 ${left}`;
    } else {
      btn.textContent = '永久清空';
      btn.disabled = false;
      clearInterval(state.confirmTimer);
      state.confirmTimer = null;
    }
  }, 1000);
}

/* ------------------------------------------------------------------ 绑定 */
let pressTimer = null;
let pressId = null;
let pressStart = null;
let longPressFired = false;
let suppressClickUntil = 0;

function bindEvents() {
  bindLockEvents();
  const sizeBtn = $('#sizeBtn');
  if (sizeBtn) sizeBtn.addEventListener('click', openMediaSizeSheet);
  $('#searchBtn').addEventListener('click', openSearch);
  $('#settingsBtn').addEventListener('click', openSettings);
  attachBtn.addEventListener('click', openAddSheet);
  sendBtn.addEventListener('click', send);
  $('#clearPending').addEventListener('click', clearPending);

  fileInput.addEventListener('change', () => {
    markPickerClosed();
    addPending([...fileInput.files], state.pickKind);
    state.pickKind = null;
    fileInput.value = '';
  });

  pendingStrip.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn) return;
    const key = btn.dataset.remove;
    const found = state.pending.find((p) => p.key === key);
    if (found) URL.revokeObjectURL(found.url);
    state.pending = state.pending.filter((p) => p.key !== key);
    renderPending();
    updateSendBtn();
    renderSuggest();
  });

  feed.addEventListener('click', (event) => {
    if (Date.now() < suppressClickUntil) {
      suppressClickUntil = 0;
      return;
    }
    const emptyAdd = event.target.closest('[data-empty-add]');
    if (emptyAdd) { openAddSheet(); return; }

    const coverAdd = event.target.closest('[data-cover]');
    if (coverAdd) { openCoverPicker(coverAdd.dataset.cover); return; }

    const groupMore = event.target.closest('[data-gmore]');
    if (groupMore) { openGroupActions(groupMore.dataset.gmore); return; }

    const groupEdit = event.target.closest('[data-gedit]');
    if (groupEdit) { openKeywordEditor(null, groupEdit.dataset.gedit); return; }

    const open = event.target.closest('[data-open]');
    if (open) { openViewer(open.dataset.open); return; }

    const more = event.target.closest('[data-more]');
    if (more) { openActions(more.dataset.more); return; }

    const edit = event.target.closest('[data-edit]');
    if (edit) { openKeywordEditor(edit.dataset.edit); }
  });

  pinrailScroll.addEventListener('click', (event) => {
    const groupChip = event.target.closest('[data-gjump]');
    if (groupChip) {
      scrollToGroup(groupChip.dataset.gjump);
      return;
    }
    const chip = event.target.closest('[data-jump]');
    if (chip) scrollToItem(chip.dataset.jump);
  });

  // 长按弹出操作
  feed.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const el = event.target.closest('[data-open]');
    if (!el) return;
    pressStart = { x: event.clientX, y: event.clientY };
    longPressFired = false;
    pressId = el.dataset.open;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      longPressFired = true;
      pressTimer = null;
      haptic();
    }, 520);
  });

  feed.addEventListener('pointermove', (event) => {
    if (!pressTimer || !pressStart) return;
    const dist = Math.hypot(event.clientX - pressStart.x, event.clientY - pressStart.y);
    if (dist > 10) {
      clearTimeout(pressTimer);
      pressTimer = null;
      longPressFired = false;
    }
  });

  const cancelPress = (event) => {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    if (longPressFired && pressId) {
      // 长按结束后浏览器通常还会补一个 click，先压住它，再打开操作面板
      suppressClickUntil = Date.now() + 700;
      const id = pressId;
      setTimeout(() => openActions(id), 80);
    }
    longPressFired = false;
    pressId = null;
    pressStart = null;
  };

  feed.addEventListener('pointerup', cancelPress);
  feed.addEventListener('pointercancel', cancelPress);
  feed.addEventListener('pointerleave', () => {
    clearTimeout(pressTimer);
    pressTimer = null;
    longPressFired = false;
    pressId = null;
    pressStart = null;
  });

  $('#searchBack').addEventListener('click', closeSearch);
  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    searchClear.hidden = !state.query;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderSearch, 90);
  });
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    state.query = '';
    searchClear.hidden = true;
    renderSearch();
    searchInput.focus();
  });

  searchBody.addEventListener('click', (event) => {
    const kw = event.target.closest('[data-kw]');
    if (kw) {
      const key = String(kw.dataset.kw || '').toLowerCase();
      if (state.searchKw.has(key)) state.searchKw.delete(key);
      else state.searchKw.add(key);
      haptic();
      renderSearch();
      return;
    }
    const kwClear = event.target.closest('[data-kwclear]');
    if (kwClear) {
      state.searchKw.clear();
      renderSearch();
      return;
    }
    const card = event.target.closest('[data-res]');
    if (card) openViewer(card.dataset.res);
  });

  $('#viewerClose').addEventListener('click', closeViewer);
  if (viewerRotateBtn) viewerRotateBtn.addEventListener('click', toggleViewerRotation);
  window.addEventListener('resize', () => applyViewerRotation());
  window.addEventListener('orientationchange', () => setTimeout(() => applyViewerRotation(), 200));
  feed.addEventListener('wheel', () => { scrollRestoreToken += 1; }, { passive: true });
  feed.addEventListener('touchstart', () => { scrollRestoreToken += 1; }, { passive: true });

  viewerStage.addEventListener('pointerdown', onViewerPointerDown);
  const applySingleViewerTap = (event) => {
    if (viewer.hidden || !state.viewerId) return;

    const video = viewerStage.querySelector('video');
    if (video && event.target === video) {
      const rect = video.getBoundingClientRect();
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      let inside = true;

      if (vw && vh && rect.width && rect.height) {
        const scale = Math.min(rect.width / vw, rect.height / vh);
        const renderedW = vw * scale;
        const renderedH = vh * scale;
        const left = rect.left + (rect.width - renderedW) / 2;
        const top = rect.top + (rect.height - renderedH) / 2;
        inside = event.clientX >= left && event.clientX <= left + renderedW
          && event.clientY >= top && event.clientY <= top + renderedH;
      }

      if (inside) return;
      // 点在视频两侧的留黑区域，按空白处理
    }

    const controls = $('#vControls');
    if (!controls) return;
    const hide = !controls.classList.contains('gone');
    controls.classList.toggle('gone', hide);
  };

  viewerStage.addEventListener('click', (event) => {
    if (Date.now() < (state.suppressViewerClickUntil || 0)) return;
    const fileExport = event.target.closest('[data-file-export]');
    if (fileExport) {
      openExportConfirm(fileExport.dataset.fileExport);
      return;
    }

    if (event.target.closest('.v-controls')) {
      lastViewerTap = 0;
      return;
    }

    const video = viewerStage.querySelector('video');
    if (!video) {
      applySingleViewerTap(event);
      return;
    }

    const now = Date.now();
    const isDouble = now - lastViewerTap < 320;
    lastViewerTap = now;

    if (isDouble) {
      clearTimeout(viewerTapTimer);
      viewerTapTimer = null;

      const rect = viewerStage.getBoundingClientRect();
      const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);

      if (ratio >= 1 / 3 && ratio <= 2 / 3) {
        toggleViewerPlayback();
        setTimeout(() => showViewerHint(video.paused ? '已暂停' : '继续播放'), 40);
      } else if (ratio < 1 / 3) {
        seekViewerBy(-3);
      } else {
        seekViewerBy(3);
      }
      return;
    }

    // 等一下再处理单击，避免和双击互相干扰
    clearTimeout(viewerTapTimer);
    const snapshot = { clientX: event.clientX, clientY: event.clientY, target: event.target };
    viewerTapTimer = setTimeout(() => {
      viewerTapTimer = null;
      applySingleViewerTap(snapshot);
    }, 300);
  });
  window.addEventListener('pointermove', onViewerPointerMove);
  window.addEventListener('pointerup', onViewerPointerUp);
  window.addEventListener('pointercancel', onViewerPointerCancel);
  viewerPinBtn.addEventListener('click', () => {
    if (!state.viewerId) return;
    const group = groupOf(state.viewerId);
    if (group) toggleGroupPin(group.id, false);
    else togglePin(state.viewerId, false);
  });
  viewerInfo.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-vact]');
    if (!btn || !state.viewerId) return;
    const id = state.viewerId;
    const group = groupOf(id);
    if (btn.dataset.vact === 'edit') openKeywordEditor(id, group ? group.id : null);
    else if (btn.dataset.vact === 'export') openExportConfirm(id);
    else if (btn.dataset.vact === 'delete') openDeleteConfirm(id);
  });

  backdrop.addEventListener('click', hideSheet);

  sheetBody.addEventListener('click', async (event) => {
    if (event.target.closest('[data-close]')) {
      hideSheet();
      return;
    }

    const pick = event.target.closest('[data-pick]');
    if (pick) {
      const kind = pick.dataset.pick;
      hideSheet();
      pickFiles(kind);
      return;
    }

    const connectCell = event.target.closest('[data-connect]');
    if (connectCell) {
      const sourceId = state.sheetItemId;
      if (sourceId) openGroupConfirm(sourceId, connectCell.dataset.connect);
      return;
    }

    const groupConnect = event.target.closest('[data-gconnect]');
    if (groupConnect && state.sheetGroupId) {
      await addToGroup(state.sheetGroupId, groupConnect.dataset.gconnect);
      return;
    }

    if (event.target.closest('#groupCreate')) {
      await createGroup();
      return;
    }

    const groupLayout = event.target.closest('[data-glayout]');
    if (groupLayout && connectPair) {
      connectPair.layout = groupLayout.dataset.glayout;
      sheetBody.querySelectorAll('[data-glayout]').forEach((el) => {
        el.classList.toggle('on', el === groupLayout);
      });
      return;
    }

    const groupAction = event.target.closest('[data-gact]');
    if (groupAction) {
      const groupId = state.sheetGroupId;
      if (!groupId) return;
      const act = groupAction.dataset.gact;
      if (act === 'add') {
        openAddToGroupPicker(groupId);
      } else if (act === 'pin') {
        await toggleGroupPin(groupId);
        hideSheet();
      } else if (act === 'edit') {
        openKeywordEditor(null, groupId);
      } else if (act === 'layout') {
        await toggleGroupLayout(groupId);
      } else if (act === 'swap') {
        await swapGroup(groupId);
      } else if (act === 'unlink') {
        await unlinkGroup(groupId);
      } else if (act === 'delete') {
        openGroupDeleteConfirm(groupId);
      }
      return;
    }

    const action = event.target.closest('[data-act]');
    if (action) {
      const id = state.sheetItemId;
      if (!id) return;
      const kind = action.dataset.act;
      if (kind === 'info') {
        await openMediaInfo(id);
        return;
      }
      if (kind === 'connect') {
        openConnectPicker(id);
        return;
      }
      if (kind === 'pin') {
        hideSheet();
        await togglePin(id, true);
      } else if (kind === 'edit') {
        openKeywordEditor(id);
      } else if (kind === 'cover') {
        await openCoverPicker(id);
      } else if (kind === 'export') {
        openExportConfirm(id);
      } else if (kind === 'delete') {
        openDeleteConfirm(id);
      }
      return;
    }

    if (event.target.closest('#editSave')) {
      await saveKeywords();
      return;
    }

    if (event.target.closest('[data-kwcatmgr]') || event.target.closest('#kwCatBtn')) {
      openKwCatManager();
      return;
    }

    if (event.target.closest('#kwCatCreate')) {
      await kwCatCreate();
      return;
    }

    const kwcatEdit = event.target.closest('[data-kwcatedit]');
    if (kwcatEdit) {
      state.kwCatEditName = kwcatEdit.dataset.kwcatedit;
      state.kwCatAdding = null;
      state.kwCatDelArm = null;
      renderKwCatManager();
      return;
    }

    const kwcatRenameBtn = event.target.closest('[data-kwcatrename]');
    if (kwcatRenameBtn) {
      const nameInput = $('#kwCatNameInput');
      await kwCatRename(kwcatRenameBtn.dataset.kwcatrename, nameInput ? nameInput.value : '');
      return;
    }

    const kwcatDelBtn = event.target.closest('[data-kwcatdel]');
    if (kwcatDelBtn) {
      state.kwCatDelArm = state.kwCatDelArm === kwcatDelBtn.dataset.kwcatdel ? null : kwcatDelBtn.dataset.kwcatdel;
      state.kwCatAdding = null;
      renderKwCatManager();
      return;
    }

    if (event.target.closest('[data-kwcatdelno]')) {
      state.kwCatDelArm = null;
      renderKwCatManager();
      return;
    }

    const kwcatDelSure = event.target.closest('[data-kwcatdel2]');
    if (kwcatDelSure) {
      await kwCatDelete(kwcatDelSure.dataset.kwcatdel2);
      return;
    }

    const kwcatAddBtn = event.target.closest('[data-kwcatadding]');
    if (kwcatAddBtn) {
      state.kwCatAdding = state.kwCatAdding === kwcatAddBtn.dataset.kwcatadding ? null : kwcatAddBtn.dataset.kwcatadding;
      state.kwCatEditName = null;
      state.kwCatDelArm = null;
      renderKwCatManager();
      return;
    }

    const kwcatPick = event.target.closest('[data-kwcatpick]');
    if (kwcatPick) {
      await kwCatAddKeyword(kwcatPick.dataset.catid, kwcatPick.dataset.kwcatpick);
      return;
    }

    const kwcatAddNew = event.target.closest('[data-kwcatadd]');
    if (kwcatAddNew) {
      const kwInput = $('#kwCatNewKw');
      await kwCatAddKeyword(kwcatAddNew.dataset.kwcatadd, kwInput ? kwInput.value : '');
      return;
    }

    const kwcatRm = event.target.closest('[data-kwcatrm]');
    if (kwcatRm) {
      await kwCatRemoveKeyword(kwcatRm.dataset.catid, kwcatRm.dataset.kwcatrm);
      return;
    }

    if (event.target.closest('#swipeDirBtn')) {
      openSwipeDirectionSheet();
      return;
    }

    const sizeChoice = event.target.closest('[data-size]');
    if (sizeChoice) {
      setMediaSize(sizeChoice.dataset.size);
      hideSheet();
      return;
    }

    const swipeChoice = event.target.closest('[data-swipe]');
    if (swipeChoice) {
      setSwipeDirection(swipeChoice.dataset.swipe);
      hideSheet();
      return;
    }

    if (event.target.closest('#passcodeBtn')) {
      openLockSettings();
      return;
    }

    const lockAction = event.target.closest('[data-lockact]');
    if (lockAction) {
      const action = lockAction.dataset.lockact;
      if (action === 'now') {
        hideSheet();
        lockApp();
      } else if (action === 'set') {
        openPasscodeSetup();
      } else if (action === 'change') {
        openVerifyLock('修改密码前，先输入当前密码', () => openPasscodeSetup());
      } else if (action === 'auto') {
        setAutoLock(!autoLockEnabled());
        openLockSettings();
        toast(autoLockEnabled() ? '离开 15 秒后自动锁定' : '已关闭自动锁定', 1800);
      } else if (action === 'off') {
        openVerifyLock('关闭密码锁前，先输入当前密码', async () => {
          removePasscode();
          resetAttempts();
          toast('密码锁已关闭', 2000);
          openSettings();
        });
      }
      return;
    }

    if (event.target.closest('#persistBtn')) {
      const btn = event.target.closest('#persistBtn');
      btn.disabled = true;
      const ok = await requestPersist();
      toast(ok ? '已锁定，浏览器不会自动清理' : '浏览器暂未授予锁定权限', 2200);
      loadStorageUI();
      return;
    }

    if (event.target.closest('#wipeBtn')) {
      openWipeConfirm();
      return;
    }

    if (event.target.closest('[data-wipe-next]')) {
      openWipeFinal();
      return;
    }

    if (event.target.closest('[data-confirm]')) {
      const fn = state.confirm;
      if (fn) {
        state.confirm = null;
        await fn();
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (!viewer.hidden && sheet.hidden && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      switchViewer(event.key === 'ArrowLeft' ? 'prev' : 'next');
      return;
    }
    if (event.key !== 'Escape') return;
    handleBackNavigation();
  });

  window.addEventListener('beforeunload', (event) => {
    if (state.saving) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

/* ------------------------------------------------------------------ 返回键 */
function handleBackNavigation() {
  if (!lockScreen.hidden) {
    // 解锁界面允许按返回退到后台；设置/验证密码时返回表示取消
    if (state.lockMode === 'unlock') return false;
    closeLockScreen();
    return true;
  }
  if (!sheet.hidden) { hideSheet(); return true; }
  if (!viewer.hidden) { closeViewer(); return true; }
  if (!searchView.hidden) { closeSearch(); return true; }
  if (!kwSuggest.hidden) { kwSuggest.hidden = true; return true; }
  return false;
}
window.__handleBack = handleBackNavigation;

/* ------------------------------------------------------------------ 启动 */
async function boot() {
  if (hasPasscode()) {
    state.locked = true;
    openLockScreen('unlock');
  }

  initComposer();
  bindEvents();
  applyMediaSize();
  updateSendBtn();

  try {
    await refresh();
  } catch (err) {
    console.error(err);
    feed.innerHTML = `<div class="empty">
      <div class="se-icon" style="width:58px;height:58px;border-radius:18px;display:grid;place-items:center;background:rgba(175,69,47,.08);color:#AF452F;margin-bottom:16px">${icon('info', 24)}</div>
      <h2>本地数据库打不开</h2>
      <p>请先双击 start.bat 启动本地服务，<br>再打开终端里显示的地址。<br>直接双击 index.html 无法使用本地存储。</p>
    </div>`;
    toast('本地数据库不可用', 3200);
  }
}

boot();
