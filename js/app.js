import {
  listItems, getMedia, saveItem, updateItem, deleteItem, clearAll, resetAllSpaces,
  listGroups, saveGroup, updateGroup, deleteGroup,
  listKwCats, saveKwCat, updateKwCat, deleteKwCat,
  storageInfo, switchSpace,
  listDeletedItems, softDeleteItem, restoreItem, purgeExpiredTrash,
} from './db.js';
import { analyzeImage, analyzeVideo, fmtBytes, fmtDur, thumbFromVideo, thumbFromImageFile } from './media.js';
import { probeVideoFile } from './mp4.js';
import { buildZip } from './zip.js';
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
const appEl = $('#app');
const selectTop = $('#selectTop');
const selectCount = $('#selectCount');
const selectAllBtn = $('#selectAll');
const selectActions = $('#selectActions');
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
const queueBar = $('#queueBar');
const queueText = $('#queueText');
const queueCancelBtn = $('#queueCancel');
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
const sideRail = $('#sideRail');
const filterBar = $('#filterBar');

const GROUP_MAX = 10;
/* 消息流首屏只渲染最近的这些条，更早的内容点一下再加载（切换聊天室更快） */
const FEED_PAGE = 40;
/* 大视频先存后补封面：超过这个体积就不在保存时解码取帧，先落地，之后在后台补 */
const LAZY_COVER_BYTES = 120 * 1024 * 1024;
const LAZY_COVER_KEY = 'yingxia.lazyCover';
const SIDE_TYPE_LABEL = { video: '视频', image: '图片', file: '文件' };
const SIDE_ICON_KEY = 'yingxia.sideIcons';
const SIDE_NAME_KEY = 'yingxia.sideNames';
const SIDE_ROOM_KEY = 'yingxia.sideRooms';
const ROOM_CURRENT_KEY = 'yingxia.currentRoom';
const SIDE_DEFAULT_NAME = { all: '全部', video: '视频', image: '图片', file: '文件', pinned: '置顶', cats: '类别' };
/* 可改名的类型项（侧栏已不再显示类型项，保留结构以备用） */
const SIDE_RENAMEABLE = [];
/* 顶部栏只剩聊天室，可自定义图标的位置已经没有了 */
const SIDE_ICON_META = [];
/* 启动时抓一份默认图标 SVG，换成自定义图片后仍可恢复 */
const sideIconDefaults = new Map();

const state = {
  space: 'normal',
  items: [],
  groups: [],
  kwCats: [],
  thumbUrls: new Map(),
  pending: [],
  /* 上传队列：点发送后整批进这里逐条存，期间可以继续选文件再发下一批 */
  uploadQueue: [],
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
  shareMode: 'copy',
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
  kwCatScroll: null,
  selectMode: false,
  selected: new Set(),
  batchIds: [],
  trashCount: 0,
  trashItems: [],
  sideType: 'all',
  sidePinned: false,
  sideCat: null,
  roomId: null,          // null = 主聊天室
  roomCounts: {},
  roomScroll: {},        // 每个聊天室上次停留的滚动位置
  feedLimit: FEED_PAGE,  // 消息流当前渲染到多少条（懒加载用）
  feedTotal: 0,          // 当前房间（筛选后）总条数
  feedRoom: null,        // 上一帧渲染的房间，用于切房间时重置
  thumbKeep: null,       // 上一个房间的条目 id 集合（缩略图 URL 缓存复用）
  roomDraftName: '',
  roomDelArm: null,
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

/* 关键词排序：中文按拼音、英文按字母、数字按大小（qwe2 在 qwe10 前）。
   Intl.Collator 在个别老 WebView 上不可用，退回 localeCompare。 */
const KW_COLLATOR = (() => {
  try {
    return new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });
  } catch (err) {
    return null;
  }
})();

function kwCompare(a, b) {
  const sa = String(a);
  const sb = String(b);
  if (KW_COLLATOR) {
    const r = KW_COLLATOR.compare(sa, sb);
    if (r) return r;
  }
  return sa.localeCompare(sb);
}

function kwSorted(list) {
  return [...list].sort(kwCompare);
}

function kwCatsSorted() {
  return [...state.kwCats]
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map((cat) => ({ ...cat, keywords: kwSorted(cat.keywords || []) }));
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
  const scope = state.space === 'private' ? '私密空间' : '仅本机';
  const room = currentRoom();
  const where = room ? `「${room.name}」· ${state.items.length} 项` : `${state.items.length} 项内容`;
  brandSub.textContent = `${scope} · ${where}${extra}`;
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
      const thumb = thumbUrlFor(first);
      const keywords = entry.group.keywords || [];
      const label = keywords.length ? keywords.slice(0, 2).join(' · ') : '2 段连接';
      return `<button class="pin-chip" data-gjump="${entry.group.id}" aria-label="查看置顶：${escapeHtml(label)}">
        ${thumb ? `<img src="${thumb}" alt="">` : `<span class="pc-ph">${icon(first.type === 'video' ? 'film' : 'image', 12)}</span>`}
        <span class="pc-text">${escapeHtml(label)}</span>
      </button>`;
    }

    const item = entry.item;
    const thumb = thumbUrlFor(item);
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

/* ------------------------------------------------------------ 类型筛选 */
function sideFilterOn() {
  return state.sideType !== 'all' || state.sidePinned || Boolean(state.sideCat);
}

function sideCat() {
  if (!state.sideCat) return null;
  return state.kwCats.find((cat) => cat.id === state.sideCat) || null;
}

function entryInSide(entry) {
  if (state.sidePinned && !entry.pinned) return false;

  if (state.sideType !== 'all') {
    const items = entry.type === 'group' ? entry.items : [entry.item];
    if (!items.some((item) => item.type === state.sideType)) return false;
  }

  const cat = sideCat();
  if (state.sideCat && cat) {
    const set = new Set((cat.keywords || []).map((k) => String(k).toLowerCase()));
    const kws = entry.type === 'group' ? (entry.group.keywords || []) : (entry.item.keywords || []);
    if (!kws.some((k) => set.has(String(k).toLowerCase()))) return false;
  }

  return true;
}

function sideCounts() {
  const counts = { all: state.items.length, video: 0, image: 0, file: 0 };
  for (const item of state.items) {
    if (item.type === 'video') counts.video += 1;
    else if (item.type === 'image') counts.image += 1;
    else if (item.type === 'file') counts.file += 1;
  }
  return counts;
}

function renderSideRail() {
  if (!sideRail) return;

  // 顶部栏只剩聊天室时，跳过筛选按钮那一套计算（省一次 feedEntries）
  if (sideRail.querySelector('[data-side]')) {
    const counts = sideCounts();
    const pinnedCount = feedEntries().filter((entry) => entry.pinned).length;
    const cat = sideCat();

    sideRail.querySelectorAll('[data-side]').forEach((btn) => {
      const kind = btn.dataset.side;
      const countEl = btn.querySelector('.si-count');
      let on = false;

      if (kind === 'pinned') on = state.sidePinned;
      else if (kind === 'cats') on = Boolean(cat);
      else if (kind === 'all') on = state.sideType === 'all' && !state.sidePinned && !cat;
      else on = state.sideType === kind;

      btn.classList.toggle('on', on);
      if (!countEl) return;

      if (kind === 'pinned') countEl.textContent = pinnedCount ? String(pinnedCount) : '';
      else if (kind === 'cats') countEl.textContent = state.kwCats.length ? String(state.kwCats.length) : '';
      else if (kind === 'all') countEl.textContent = String(counts.all);
      else countEl.textContent = String(counts[kind] || 0);
    });
  }

  renderRoomList();
}

function renderFilterBar() {
  if (!filterBar) return;
  const chips = [];
  if (state.sideType !== 'all') chips.push({ key: 'type', label: sideName(state.sideType) });
  if (state.sidePinned) chips.push({ key: 'pinned', label: '置顶' });
  const cat = sideCat();
  if (cat) chips.push({ key: 'cat', label: `类别 · ${cat.name}` });

  filterBar.hidden = chips.length === 0;
  filterBar.innerHTML = chips
    .map((chip) => `<button type="button" class="filter-chip" data-fclear="${chip.key}">${escapeHtml(chip.label)}${icon('close', 8)}</button>`)
    .join('');
}

function sideEmptyHTML() {
  const label = state.sidePinned ? '置顶' : (state.sideType !== 'all' ? sideName(state.sideType) : '');
  const roomName = currentRoomName();
  return `<div class="side-empty">
    <div class="se-icon">${icon('grid', 20)}</div>
    <div>${label ? `还没有${label}内容` : (roomName ? `「${escapeHtml(roomName)}」还没有内容` : '当前筛选下没有内容')}</div>
    <button type="button" data-sideclearall>${label ? '清除筛选' : '显示全部'}</button>
  </div>`;
}

function applySideFilter() {
  renderSideRail();
  renderFilterBar();
  renderFeed();
  feed.scrollTop = 0;
}

function resetSideFilters() {
  state.sideType = 'all';
  state.sidePinned = false;
  state.sideCat = null;
}

function sideCatItemCount(cat) {
  const set = new Set((cat.keywords || []).map((k) => String(k).toLowerCase()));
  return state.items.filter((item) => (item.keywords || []).some((k) => set.has(String(k).toLowerCase()))).length;
}

/* ---------- 类型栏图标：默认 SVG，可换成自己的图片 ---------- */

function captureSideIconDefaults() {
  document.querySelectorAll('.si-ic[data-ic]').forEach((el) => {
    if (!sideIconDefaults.has(el.dataset.ic)) sideIconDefaults.set(el.dataset.ic, el.innerHTML);
  });
}

function loadSideIcons() {
  try {
    const raw = JSON.parse(localStorage.getItem(SIDE_ICON_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function saveSideIcons(map) {
  try {
    localStorage.setItem(SIDE_ICON_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

function applySideIcons() {
  const map = loadSideIcons();
  document.querySelectorAll('.si-ic[data-ic]').forEach((el) => {
    const key = el.dataset.ic;
    const def = sideIconDefaults.get(key);
    const src = typeof map[key] === 'string' ? map[key] : '';
    if (src) el.innerHTML = `<img src="${src}" alt="">`;
    else if (def != null) el.innerHTML = def;
    el.classList.toggle('has-img', Boolean(src));
  });
}

/* ---------- 聊天室：彼此独立的内容空间 ---------- */

function roomStoreKey() {
  return state.space === 'private' ? `${SIDE_ROOM_KEY}.private` : SIDE_ROOM_KEY;
}

function loadSideRooms() {
  try {
    const raw = JSON.parse(localStorage.getItem(roomStoreKey()) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r) => r && typeof r.id === 'string' && typeof r.name === 'string')
      .map((r) => ({ id: r.id, name: String(r.name).slice(0, 5), createdAt: Number(r.createdAt) || 0 }))
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

function saveSideRooms(rooms) {
  try {
    localStorage.setItem(roomStoreKey(), JSON.stringify(rooms));
    return true;
  } catch {
    return false;
  }
}

/* 记住离开时所在的聊天室：下次打开（或切回该空间）直接回到同一个房间 */
function currentRoomKey() {
  return state.space === 'private' ? `${ROOM_CURRENT_KEY}.private` : ROOM_CURRENT_KEY;
}

function persistCurrentRoom() {
  try {
    if (state.roomId) localStorage.setItem(currentRoomKey(), state.roomId);
    else localStorage.removeItem(currentRoomKey());
  } catch (err) { /* 存不下就算了，最多回到主聊天室 */ }
}

function restoreCurrentRoom() {
  let saved = '';
  try {
    saved = localStorage.getItem(currentRoomKey()) || '';
  } catch (err) {
    return;
  }
  if (!saved) return;
  // 房间可能已被删除，只有还存在才恢复
  if (loadSideRooms().some((room) => room.id === saved)) state.roomId = saved;
}

function currentRoom() {
  if (!state.roomId) return null;
  return loadSideRooms().find((room) => room.id === state.roomId) || null;
}

function currentRoomName() {
  const room = currentRoom();
  return room ? room.name : '';
}

/* 可以把内容分享过去的其它聊天室（排除当前所在） */
function shareTargets() {
  const list = [{ id: null, name: '主聊天室' }];
  for (const room of loadSideRooms()) list.push({ id: room.id, name: room.name });
  const here = state.roomId || null;
  return list.filter((target) => (target.id || null) !== here);
}

function roomNameById(id) {
  if (!id) return '主聊天室';
  const room = loadSideRooms().find((r) => r.id === id);
  return room ? room.name : '聊天室';
}

/* 复制前查重：目标聊天室里是否已经有「同文件名 + 同大小」的条目。
   同一条大视频反复复制很容易悄悄多占几百 MB，这里拦一下让用户自己决定。 */
async function findDuplicatesInRoom(items, targetRoomId) {
  const wanted = items.filter(Boolean);
  if (!wanted.length) return [];
  let all = [];
  try {
    all = await listItems();
  } catch (err) {
    return []; // 查重失败不该挡住正常复制
  }
  const hits = [];
  for (const item of wanted) {
    const same = all.find((it) => !it.deletedAt
      && (it.roomId || null) === (targetRoomId || null)
      && it.name === item.name
      && Math.abs((it.size || 0) - (item.size || 0)) < 1);
    if (same) hits.push({ item, same });
  }
  return hits;
}

function shortName(name) {
  const s = String(name || '');
  return s.length > 22 ? `${s.slice(0, 20)}…` : s;
}

/* 已有同样的内容时先问一句，而不是默默再存一份 */
function showDupConfirm({ entries, targetRoomId, run }) {
  const room = roomNameById(targetRoomId);
  const bytes = entries.reduce((sum, e) => sum + (e.item.size || 0), 0);
  const one = entries.length === 1;
  const head = one ? '那边已经有一份了' : `那边已经有 ${entries.length} 条了`;
  const body = one
    ? `「${escapeHtml(shortName(entries[0].item.name))}」在「${escapeHtml(room)}」里已经有一条同名同大小的内容（${fmtBytes(bytes)}）。再复制一份会多占 ${fmtBytes(bytes)} 硬盘空间。`
    : `这一组里有 ${entries.length} 条内容在「${escapeHtml(room)}」里已经存在（合计约 ${fmtBytes(bytes)}）。再复制会让这部分变成两份，多占 ${fmtBytes(bytes)}。`;

  showSheet(`
    <div class="sheet-head">
      <h3>${head}</h3>
      <p>${body}</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>不用了</button>
      <button class="btn primary" data-confirm>仍然复制</button>
    </div>
  `);
  state.confirm = async () => {
    hideSheet();
    await run();
  };
}

/* 复制一条影像到另一个聊天室：内容各存一份，互不影响 */
async function copyItemToRoom(itemId, targetRoomId, opts = {}) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return;

  if (!opts.force) {
    const dups = await findDuplicatesInRoom([item], targetRoomId);
    if (dups.length) {
      showDupConfirm({
        entries: dups,
        targetRoomId,
        run: () => copyItemToRoom(itemId, targetRoomId, { force: true }),
      });
      return;
    }
  }

  hideSheet();
  toast('正在复制…', 60000);

  try {
    const blob = await getMedia(itemId);
    if (!blob) throw new Error('原文件读不出来');

    const copy = {
      ...item,
      id: uid(),
      pinned: false,
      pinnedAt: null,
      createdAt: Date.now(),
      roomId: targetRoomId || null,
    };
    await saveItem(copy, blob);

    hideToast();
    toast(`已分享到「${roomNameById(targetRoomId)}」`, 2200);
    haptic();
    await refresh();
  } catch (err) {
    hideToast();
    const quota = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
    toast(quota ? '本地空间不足，复制不下这一条' : `分享失败：${err.message || '未知错误'}`, 2600);
  }
}

/* 复制整组（含连接关系）到另一个聊天室 */
async function copyGroupToRoom(groupId, targetRoomId, opts = {}) {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return;

  if (!opts.force) {
    const members = group.itemIds.map((id) => state.items.find((i) => i.id === id)).filter(Boolean);
    const dups = await findDuplicatesInRoom(members, targetRoomId);
    if (dups.length) {
      showDupConfirm({
        entries: dups,
        targetRoomId,
        run: () => copyGroupToRoom(groupId, targetRoomId, { force: true }),
      });
      return;
    }
  }

  hideSheet();
  toast('正在复制整组…', 120000);

  try {
    const newIds = [];
    for (const id of group.itemIds) {
      const item = state.items.find((i) => i.id === id);
      const blob = await getMedia(id);
      if (!item || !blob) throw new Error('有内容读不出来');
      const copy = {
        ...item,
        id: uid(),
        pinned: false,
        pinnedAt: null,
        createdAt: Date.now(),
        roomId: targetRoomId || null,
      };
      await saveItem(copy, blob);
      newIds.push(copy.id);
    }

    await saveGroup({
      ...group,
      id: uid(),
      itemIds: newIds,
      pinned: false,
      pinnedAt: null,
      createdAt: Date.now(),
      roomId: targetRoomId || null,
    });

    hideToast();
    toast(`已把整组分享到「${roomNameById(targetRoomId)}」`, 2200);
    haptic();
    await refresh();
  } catch (err) {
    hideToast();
    const quota = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
    toast(quota ? '本地空间不足，这一组复制不下' : `分享失败：${err.message || '未知错误'}`, 2600);
  }
}

function showShareSheet({ title, kind, count }) {
  const targets = shareTargets();
  if (!targets.length) {
    toast('还没有别的聊天室，先在左边新建一个', 2200);
    return;
  }

  const move = state.shareMode === 'move';
  const what = kind === 'group' ? `这 ${count} 个连接的影像（含连接关系）` : `「${escapeHtml(title)}」`;
  const tip = move
    ? `会把${what}整个挪到目标聊天室，当前这个聊天室不再保留。文件只存一份，不占额外空间。`
    : `会把${what}复制一份放进目标聊天室；两边各自独立，删掉一边不影响另一边。`;

  showSheet(`
    <div class="sheet-head">
      <h3>分享到聊天室</h3>
      <p>${tip}</p>
    </div>
    <div class="share-mode">
      <button type="button" class="${move ? '' : 'on'}" data-sharemode="copy">复制一份<span class="sm-sub">两边都留下</span></button>
      <button type="button" class="${move ? 'on' : ''}" data-sharemode="move">移动过去<span class="sm-sub">这边不再保留</span></button>
    </div>
    <div class="sheet-list">
      ${targets.map((target) => `<button class="sheet-row" data-shareto="${target.id || 'home'}" data-sharekind="${kind}">${icon(move ? 'forward3' : 'tag', 18)}${escapeHtml(target.name)}<span class="sub">${state.roomCounts[target.id || 'home'] || 0} 项</span></button>`).join('')}
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>取消</button></div>
  `);
}

function openSharePicker(itemId) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return;
  state.sheetItemId = itemId;
  state.sheetGroupId = null;
  state.shareMode = 'copy';
  const title = (item.keywords && item.keywords[0]) || (item.type === 'video' ? '这段视频' : item.type === 'file' ? '这个文件' : '这张照片');
  showShareSheet({ title, kind: 'item' });
}

function openGroupSharePicker(groupId) {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return;
  state.sheetGroupId = groupId;
  state.sheetItemId = null;
  state.shareMode = 'copy';
  showShareSheet({ title: group.keywords?.[0] || '连接的影像', kind: 'group', count: group.itemIds.length });
}

/* 把一条影像挪到另一个聊天室：原文件不复制，只改归属；
   若它在连接分组里，先从组里摘掉，组内不足两个就整组拆掉（与删除时一致） */
async function moveItemToRoom(itemId, targetRoomId) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item || (item.roomId || null) === (targetRoomId || null)) return;
  hideSheet();
  toast('正在移动…', 60000);

  try {
    for (const group of [...state.groups]) {
      if (!group.itemIds.includes(itemId)) continue;
      const remain = group.itemIds.filter((id) => id !== itemId);
      if (remain.length < 2) await deleteGroup(group.id);
      else await updateGroup(group.id, { itemIds: remain });
    }

    await updateItem(itemId, { roomId: targetRoomId || null });

    hideToast();
    toast(`已移动到「${roomNameById(targetRoomId)}」`, 2200);
    haptic();
    await refresh();
  } catch (err) {
    hideToast();
    toast(`移动失败：${err.message || '未知错误'}`, 2600);
  }
}

/* 把整组挪到另一个聊天室：组结构、连接关系一起搬走 */
async function moveGroupToRoom(groupId, targetRoomId) {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group || (group.roomId || null) === (targetRoomId || null)) return;
  hideSheet();
  toast('正在移动整组…', 60000);

  try {
    for (const id of group.itemIds) {
      await updateItem(id, { roomId: targetRoomId || null });
    }
    await updateGroup(groupId, { roomId: targetRoomId || null });

    hideToast();
    toast(`已把整组移动到「${roomNameById(targetRoomId)}」`, 2200);
    haptic();
    await refresh();
  } catch (err) {
    hideToast();
    toast(`移动失败：${err.message || '未知错误'}`, 2600);
  }
}

function renderRoomList() {
  const box = $('#sideRooms');
  if (box) {
    box.innerHTML = loadSideRooms().map((room) => {
      const on = state.roomId === room.id;
      const count = state.roomCounts[room.id] || 0;
      return `<button type="button" class="side-item side-room${on ? ' on' : ''}" data-room="${room.id}" aria-label="进入聊天室 ${escapeHtml(room.name)}">
        <span class="si-ic">${icon('tag', 17)}</span>
        <span class="si-label">${escapeHtml(room.name)}</span>
        <em class="si-count">${count}</em>
      </button>`;
    }).join('');
  }

  const home = sideRail ? sideRail.querySelector('[data-room="home"]') : null;
  if (home) {
    home.classList.toggle('on', !state.roomId);
    const num = home.querySelector('.si-count');
    if (num) num.textContent = String(state.roomCounts.home || 0);
  }
}

function openRoomSheet() {
  const rooms = loadSideRooms();

  const rows = rooms.map((room) => {
    const count = state.roomCounts[room.id] || 0;
    const armed = state.roomDelArm === room.id;
    return `<div class="icon-row">
      <span class="ir-prev">${icon('tag', 17)}</span>
      <input class="ir-name-input" data-roomname="${room.id}" value="${escapeHtml(room.name)}" maxlength="5" autocomplete="off" spellcheck="false" aria-label="聊天室名称">
      <span class="ir-sub">${count} 项</span>
      <button type="button" class="ir-btn ${armed ? 'danger' : 'ghost'}" data-roomdel="${room.id}">${armed ? '确认删' : '删除'}</button>
    </div>`;
  }).join('');

  showSheet(`
    <div class="sheet-head">
      <h3>聊天室</h3>
      <p>每个聊天室内容完全独立：在一个聊天室里发的内容，别的聊天室看不到。删除聊天室只删入口，里面的内容会回到「主聊天室」，不会丢。</p>
    </div>
    ${rooms.length ? `<div class="group-title">已有聊天室</div><div class="icon-rows">${rows}</div>` : ''}
    <div class="group-title">新建聊天室</div>
    <div class="room-form">
      <input class="ir-name-input room-name" id="roomNewName" value="${escapeHtml(state.roomDraftName || '')}" maxlength="5" placeholder="名字，如：家庭" autocomplete="off" spellcheck="false" aria-label="新聊天室名称">
      <button class="btn primary" id="roomCreate">创建</button>
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>关闭</button></div>
  `);
}

function loadSideNames() {
  try {
    const raw = JSON.parse(localStorage.getItem(SIDE_NAME_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function saveSideNames(map) {
  try {
    localStorage.setItem(SIDE_NAME_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

/* 取某一项的显示名：自定义优先，空则回落默认 */
function sideName(key) {
  const custom = loadSideNames()[key];
  const name = typeof custom === 'string' ? custom.trim() : '';
  return name || SIDE_DEFAULT_NAME[key] || '';
}

function applySideNames() {
  document.querySelectorAll('.side-item[data-side]').forEach((btn) => {
    const label = btn.querySelector('.si-label');
    if (label) label.textContent = sideName(btn.dataset.side);
  });
}

function customSideIconCount() {
  const map = loadSideIcons();
  return SIDE_ICON_META.filter((m) => typeof map[m.key] === 'string' && map[m.key]).length;
}

function sideIconPreviewHtml(key) {
  const src = loadSideIcons()[key];
  if (typeof src === 'string' && src) return `<img src="${src}" alt="">`;
  return sideIconDefaults.get(key) || '';
}

function openSideIconSheet() {
  const map = loadSideIcons();
  const rows = SIDE_ICON_META.map((m) => {
    const custom = typeof map[m.key] === 'string' && map[m.key];
    const renameable = SIDE_RENAMEABLE.includes(m.key);
    const nameCell = renameable
      ? `<input class="ir-name-input" data-iconname="${m.key}" value="${escapeHtml(sideName(m.key))}" maxlength="5" autocomplete="off" spellcheck="false" aria-label="${escapeHtml(m.label)}名称">`
      : `<span class="ir-name muted">${escapeHtml(m.label)}</span>`;
    return `<div class="icon-row">
      <span class="ir-prev">${sideIconPreviewHtml(m.key)}</span>
      ${nameCell}
      <button type="button" class="ir-btn" data-iconpick="${m.key}">${custom ? '换一张' : '选图片'}</button>
      ${custom ? `<button type="button" class="ir-btn ghost" data-iconreset="${m.key}">默认</button>` : ''}
    </div>`;
  }).join('');

  showSheet(`
    <div class="sheet-head">
      <h3>类型栏</h3>
      <p>名字直接点着改（最多 5 个字，清空就是默认）；也可以给每一项换一张自己的图片。</p>
    </div>
    <div class="icon-rows">${rows}</div>
    <div class="sheet-actions"><button class="btn ghost" id="sideIconResetAll">图标全部恢复默认</button></div>
    <div class="sheet-actions"><button class="btn ghost" id="sideNameResetAll">名字全部恢复默认</button></div>
    <div class="sheet-actions"><button class="btn ghost" data-close>关闭</button></div>
  `);
}

async function iconFileToDataUrl(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('图片无法读取'));
    el.src = dataUrl;
  });

  const size = 72;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  // 按比例缩进 72×72 画布（contain），保留透明背景
  const scale = Math.min(size / (img.width || 1), size / (img.height || 1));
  const w = Math.max(1, Math.round((img.width || 1) * scale));
  const h = Math.max(1, Math.round((img.height || 1) * scale));
  ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
  return canvas.toDataURL('image/png');
}

function pickSideIcon(key) {
  // 必须在点击事件的同步路径里触发，安卓 WebView 才允许打开选图器
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.style.cssText = 'position:fixed;left:-999px;top:0;width:1px;height:1px;opacity:0;';
  document.body.appendChild(input);

  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;

    try {
      const dataUrl = await iconFileToDataUrl(file);
      const map = loadSideIcons();
      map[key] = dataUrl;
      if (!saveSideIcons(map)) {
        toast('这张图太大，存不下，换一张小一点的', 2000);
        return;
      }
      applySideIcons();
      openSideIconSheet();
      toast('图标已更新', 1500);
      haptic();
    } catch {
      toast('这张图读不了，换一张试试', 1900);
    }
  });

  input.click();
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
    const thumb = thumbUrlFor(item);
    const video = item.type === 'video';
    return `<button class="media group-cell" data-open="${item.id}" aria-label="查看${typeNoun(item.type)}">
      ${thumb
        ? `<img src="${thumb}" alt="" loading="lazy" decoding="async">`
        : `<span class="ph">${icon(item.type === 'file' ? 'file' : video ? 'film' : 'image', 22)}<em>${typeNoun(item.type)}</em></span>`}
      ${video ? `<span class="vtag">${icon('play', 9)}${item.duration > 0 ? `<b>${fmtDur(item.duration)}</b>` : ''}</span>` : ''}
    </button>`;
  };

  const createdAt = Number(group.createdAt) || Math.max(...items.map((item) => item.createdAt || 0));
  return `<article class="msg group" data-group="${group.id}">
    <span class="pick-dot" aria-hidden="true">${icon('check', 11)}</span>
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
  const thumb = thumbUrlFor(item);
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
    <span class="pick-dot" aria-hidden="true">${icon('check', 11)}</span>
    <div class="msg-time">${fmtTime(item.createdAt)}</div>
    <div class="bubble${thumb ? ' has-media' : ''}">
      <button class="media${isFile ? ' file-media' : ''}" data-open="${item.id}" aria-label="查看${noun}${keywords.length ? `：${escapeHtml(keywords.join('、'))}` : ''}">
        ${thumb
          ? `<img src="${thumb}" alt="" loading="lazy" decoding="async">`
          : `<span class="ph">${icon(isFile ? 'file' : isVideo ? 'film' : 'image', 26)}<em>${isFile ? (extensionLabel(item.name) || '文件') : noun}</em>${isFile ? `<b>${escapeHtml(item.name || '未命名文件')}</b>` : ''}</span>`}
        ${isVideo ? `<span class="vtag">${icon('play', 9)}${dur ? `<b>${dur}</b>` : ''}</span>` : ''}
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

function roomEmptyHTML() {
  const room = currentRoom();
  const name = room ? room.name : '';
  return `<div class="empty">
    <svg class="empty-art" viewBox="0 0 220 168" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <g transform="rotate(-6 74 80)">
        <rect x="22" y="30" width="104" height="96" rx="14" fill="#FCF9F1" stroke="#E5DCCB" stroke-width="1.2"/>
        <path d="M22 96l26-27 19 18 14-12 19 24" stroke="#BFD3C6" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="52" cy="57" r="8" fill="#DCA96A" opacity=".9"/>
      </g>
      <g>
        <rect x="82" y="20" width="118" height="108" rx="18" fill="#26503F"/>
        <rect x="82.5" y="20.5" width="117" height="107" rx="17.5" stroke="#173A2D" opacity=".55"/>
        <path d="M108 56h66M108 74h48M108 92h58" stroke="#F4EEDF" stroke-width="4" stroke-linecap="round" opacity=".32"/>
        <circle cx="174" cy="34" r="4.5" fill="#E3B87A" opacity=".9"/>
      </g>
    </svg>
    <h2>「${escapeHtml(name)}」还是空的</h2>
    <p>在这里发的内容只有这个聊天室能看到<br>其它聊天室互不相通</p>
    <button class="ghost-btn" data-empty-add>${icon('plus', 13)}发点东西到这里</button>
  </div>`;
}

/* 缩略图 URL 按需创建：只给真正渲染出来的卡片建，大库切房间时省一大截时间 */function thumbUrlFor(item) {
  if (!item || !item.thumb) return '';
  let url = state.thumbUrls.get(item.id);
  if (!url) {
    url = URL.createObjectURL(item.thumb);
    state.thumbUrls.set(item.id, url);
  }
  return url;
}

/* 换过封面后必须把缓存里的旧 URL 摘掉，否则列表还会用那张旧的图渲染。
   这里只摘不 revoke：等重新渲染完再把旧 URL 回收，避免中间闪一下空白 */
function dropThumbUrl(itemId) {
  const url = state.thumbUrls.get(itemId);
  if (url) state.thumbUrls.delete(itemId);
  return url || null;
}

/* 「大视频先存后补封面」开关：开着时，超过 120MB 的视频不在保存时解码取帧，
   先把内容落地（只要几十毫秒），封面稍后在后台补 */
function lazyCoverOn() {
  return localStorage.getItem(LAZY_COVER_KEY) !== '0';
}

function setLazyCover(on) {
  localStorage.setItem(LAZY_COVER_KEY, on ? '1' : '0');
}

function lazyCoverPending() {
  return state.items.filter((item) => item.type === 'video' && !item.thumb && item.coverPending).length;
}

/* 阈值默认 120MB；测试或调优时可以改 localStorage 里的 yingxia.lazyCoverBytes */
function lazyCoverLimit() {
  const raw = Number(localStorage.getItem('yingxia.lazyCoverBytes'));
  return Number.isFinite(raw) && raw > 0 ? raw : LAZY_COVER_BYTES;
}

function renderFeed() {
  if (!state.items.length) {
    feed.innerHTML = state.roomId ? roomEmptyHTML() : emptyHTML();
    return;
  }

  const filtering = sideFilterOn();
  const allEntries = feedEntries();
  const entries = filtering ? allEntries.filter(entryInSide) : allEntries;

  if (filtering && !entries.length) {
    feed.innerHTML = sideEmptyHTML();
    return;
  }

  const pinned = entries
    .filter((entry) => entry.pinned)
    .sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  const restAll = entries
    .filter((entry) => !entry.pinned)
    .sort((a, b) => b.createdAt - a.createdAt);

  // 懒渲染：只画最近的 N 条，更早的收在「加载更早的内容」后面
  const limit = Math.max(FEED_PAGE, Number(state.feedLimit) || FEED_PAGE);
  const rest = restAll.slice(0, limit);
  const earlier = restAll.length - rest.length;
  state.feedTotal = restAll.length;

  let html = '';

  if (pinned.length) {
    html += `<div class="sec-label pin">${icon('pin', 10)}置顶 · ${pinned.length}</div>`;
    html += pinned.map(renderEntry).join('');
  }

  if (rest.length) {
    if (pinned.length) html += `<div class="sec-label">其他影像 · ${restAll.length}</div>`;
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

  // 消息流是「新的在上、旧的在下」，更早的内容接在末尾
  if (earlier > 0) {
    html += `<button type="button" class="feed-more" data-feedmore>${icon('arrowUp', 11)}还有 ${earlier} 条更早的内容</button>`;
  }

  html += `<div class="feed-foot">${icon('lock', 10)}只属于你 · 全部保存在本机</div>`;
  feed.innerHTML = html;
}

async function refresh(opts = {}) {
  const feedTop = feed.scrollTop;
  const [items, groups, kwCats, deleted] = await Promise.all([
    listItems(), listGroups(), listKwCats(), listDeletedItems(),
  ]);

  state.trashCount = deleted.length;
  state.allItemCount = items.length;
  state.allItemSize = items.reduce((sum, item) => sum + (item.size || 0), 0);

  // 聊天室各自独立：只装载当前房间的内容，其它房间的影像不进入内存
  const rooms = loadSideRooms();
  if (state.roomId && !rooms.some((room) => room.id === state.roomId)) state.roomId = null;
  persistCurrentRoom();

  state.roomCounts = { home: 0 };
  for (const room of rooms) state.roomCounts[room.id] = 0;
  for (const item of items) {
    const key = item.roomId && state.roomCounts[item.roomId] != null ? item.roomId : 'home';
    state.roomCounts[key] = (state.roomCounts[key] || 0) + 1;
  }

  const roomId = state.roomId || null;
  state.items = items
    .filter((item) => (item.roomId || null) === roomId)
    .sort((a, b) => b.createdAt - a.createdAt);

  const itemIds = new Set(state.items.map((item) => item.id));
  state.groups = groups
    .filter((group) => group
      && (group.roomId || null) === roomId
      && Array.isArray(group.itemIds)
      && group.itemIds.length >= 2
      && group.itemIds.length <= GROUP_MAX
      && group.itemIds.every((id) => itemIds.has(id)))
    .sort((a, b) => b.createdAt - a.createdAt);
  // 关键词类别跟聊天室走：只装载当前聊天室的类别（旧数据没有 roomId 视为主聊天室）
  state.kwCats = kwCats
    .filter((cat) => cat && cat.id && cat.name && Array.isArray(cat.keywords))
    .filter((cat) => (cat.roomId || null) === (state.roomId || null))
    .map((cat) => ({ ...cat, keywords: kwSorted([...new Set(cat.keywords.map((k) => String(k).trim()).filter(Boolean))]) }))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (state.sideCat && !state.kwCats.some((cat) => cat.id === state.sideCat)) state.sideCat = null;

  // 缩略图 URL 缓存复用：只回收「当前房间和上一个房间都用不到」的，
  // 这样在两个聊天室之间来回切不用重新 createObjectURL（每次约 0.12ms/条）
  const roomItemIds = new Set(state.items.map((item) => item.id));
  const keepIds = state.thumbKeep || new Set();
  for (const [id, url] of [...state.thumbUrls]) {
    if (roomItemIds.has(id) || keepIds.has(id)) continue;
    URL.revokeObjectURL(url);
    state.thumbUrls.delete(id);
  }
  state.thumbKeep = roomItemIds;

  // 换了聊天室：懒加载的条数回到首屏那一屏
  const roomKey = state.roomId || null;
  if (state.feedRoom !== roomKey) {
    state.feedLimit = FEED_PAGE;
    state.feedRoom = roomKey;
  }

  renderBrand();
  renderPinRail();
  renderSideRail();
  renderFilterBar();
  renderFeed();
  renderSuggest();
  if (!searchView.hidden) renderSearch();
  if (state.selectMode) paintSelection();
  updateSendBtn();

  if (opts.scroll === 'bottom') {
    // 新建/删除房间后直接停在该房间最新一条
    seekFeedScroll(() => feed.scrollHeight);
  } else if (typeof opts.scroll === 'number') {
    // 切回某个聊天室：回到上次离开时的位置（位置深的话先把内容补够）
    const target = opts.scroll;
    ensureFeedDepth(target);
    seekFeedScroll(() => target);
  } else {
    restoreFeedScroll(feedTop);
  }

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
/* 懒渲染下内容可能不够长：要回到某个较深的位置时，先把条数补够 */
function ensureFeedDepth(top) {
  if (!state.feedTotal || state.feedTotal <= state.feedLimit) return;
  if (!Number.isFinite(top) || top <= 0) return;

  // 估算按条高算不准时再补一轮，最多三轮（回到很深的旧位置时才会走到）
  for (let round = 0; round < 3; round += 1) {
    if (top <= feed.scrollHeight - feed.clientHeight - 24) return;
    if (state.feedLimit >= state.feedTotal) return;

    const rendered = Math.max(1, Math.min(state.feedLimit, state.feedTotal));
    const perItem = feed.scrollHeight / rendered;
    const need = Math.min(state.feedTotal, Math.ceil(((top + feed.clientHeight) / Math.max(1, perItem)) * 1.12) + 10);
    if (need <= state.feedLimit) return;
    state.feedLimit = need;
    renderFeed();
  }
}

function restoreFeedScroll(top) {
  if (top == null || top < 0) return;

  // 懒渲染下内容可能不够长，先把条数补到能容下这个位置
  ensureFeedDepth(top);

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

/* 切房间时定位：getTop 每次重新求值，避免内容高度变化后停错位置 */
function seekFeedScroll(getTop) {
  const token = ++scrollRestoreToken;
  const previousBehavior = feed.style.scrollBehavior;

  const apply = () => {
    if (token !== scrollRestoreToken) return;
    feed.style.scrollBehavior = 'auto';
    feed.scrollTop = getTop();
    feed.style.scrollBehavior = previousBehavior;
  };

  apply();
  requestAnimationFrame(apply);
  setTimeout(apply, 180);
  setTimeout(apply, 420);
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
    sendBtn.classList.add('busy');
    sendBtn.innerHTML = '<span class="spinner"></span>';
  } else {
    sendBtn.classList.remove('busy');
    sendBtn.innerHTML = icon('arrowUp', 19);
  }
  // 队列在跑的时候仍然可以继续选文件、继续发送（新的一批排到队尾）
  sendBtn.disabled = state.pending.length === 0;
  attachBtn.disabled = false;
}

/* 队列状态条：正在存第几个、还剩多少 */
function renderQueue() {
  const total = state.uploadQueue.length;
  if (!total) {
    queueBar.hidden = true;
    queueText.textContent = '';
    return;
  }

  const running = state.uploadQueue.filter((task) => task.running).length;
  const waiting = total - running;

  if (running > 1) {
    queueText.textContent = `正在保存 ${running} 项${waiting ? ` · 队列还剩 ${waiting} 项` : ''}`;
  } else {
    const current = state.uploadQueue.find((task) => task.running) || state.uploadQueue[0];
    const name = current && current.file && current.file.name ? current.file.name : '内容';
    const short = name.length > 16 ? `${name.slice(0, 15)}…` : name;
    queueText.textContent = `正在保存「${short}」${waiting ? ` · 队列还剩 ${waiting} 项` : ''}`;
  }
  queueBar.hidden = false;
}

/* 点发送：不在这里逐条存，而是把这一批塞进队列，由 pumpQueue 在后台并发处理。
   这样界面不会卡住，用户可以马上接着选下一批 */
function send() {
  if (!state.pending.length) return;

  state.composer.commit();
  const keywords = state.composer.values();
  for (const p of state.pending) {
    state.uploadQueue.push({
      key: p.key,
      file: p.file,
      type: p.type,
      url: p.url,
      keywords: keywords.slice(),
      // 房间也在这一刻定下来：排队期间切聊天室，内容仍存回发送时所在的那个房间
      roomId: state.roomId || null,
      running: false,
    });
  }

  state.pending = [];
  state.composer.clear();
  renderPending();
  updateSendBtn();
  renderQueue();
  haptic();
  pumpQueue();
}

/* 并发处理队列：同时跑 3 条。
   视频解码另算：小视频最多 2 路一起解，大视频独占（一个顶两个槽），
   避免几个大视频同时解码把内存吃光 */
const UPLOAD_CONCURRENCY = 3;
const VIDEO_SLOT_TOTAL = 2;
const VIDEO_HEAVY_BYTES = 80 * 1024 * 1024;
let videoSlotsUsed = 0;

async function pumpQueue() {
  if (state.saving) return;
  state.saving = true;
  updateSendBtn();

  const stats = { ok: 0, failed: 0, degraded: 0, quotaHit: false, lazyCoverQueued: 0, firstFailedName: '' };

  const workers = [];
  for (let i = 0; i < UPLOAD_CONCURRENCY; i += 1) workers.push(uploadWorker(stats));
  await Promise.all(workers);

  state.saving = false;
  updateSendBtn();
  renderQueue();

  if (stats.lazyCoverQueued) {
    setTimeout(() => { backfillCovers(2); }, 1600);
  }

  const { ok, failed, degraded, quotaHit } = stats;
  if (quotaHit) {
    toast('本地空间不足，没存下的影像已留在待发送区。请先删除一些大文件', 3600);
  } else if (failed) {
    const ext = (stats.firstFailedName.split('.').pop() || '').toLowerCase();
    const hint = /^(heic|heif)$/.test(ext)
      ? 'HEIC 请先在相册里转成 JPG'
      : '文件可能已损坏，或存储写入失败，换一个文件再试';
    const label = stats.firstFailedName
      ? `「${stats.firstFailedName}」${failed > 1 ? ` 等 ${failed} 个文件` : ''}`
      : `${failed} 个文件`;
    toast(`已保存 ${ok} 项；${label}读不出来，${hint}`, 4400);
  } else if (degraded) {
    toast(`已保存 ${ok} 项；其中 ${degraded} 个视频系统解不了码，已按原文件原样存下（详情里可以导出）`, 4200);
  } else if (ok > 1) {
    toast(`已保存 ${ok} 项`, 2000);
  }

  // 全部存好才问要不要删手机里的原件：有一条没存下就先别动
  if (ok && !failed) offerOriginalCleanup(ok);
}

/* 一个工人：不断领下一个还没开跑的任务，直到队列空 */
async function uploadWorker(stats) {
  while (true) {
    const task = state.uploadQueue.find((item) => !item.running);
    if (!task) return;
    task.running = true;
    renderQueue();

    const result = await saveQueuedItem(task);

    const at = state.uploadQueue.indexOf(task);
    if (at >= 0) state.uploadQueue.splice(at, 1);

    if (result.ok) {
      stats.ok += 1;
      if (result.degraded) stats.degraded += 1;
      if (result.lazyCover) stats.lazyCoverQueued += 1;
      URL.revokeObjectURL(task.url);
      state.lastAddedId = result.id;
      scheduleFeedRefresh();
    } else {
      stats.failed += 1;
      if (!stats.firstFailedName && task.file && task.file.name) stats.firstFailedName = task.file.name;
      if (result.quota) stats.quotaHit = true;
      // 没存下的放回待发送区，用户可以移除或重试（关键词已经用完，需要重新加）
      state.pending.push({ key: task.key, file: task.file, type: task.type, url: task.url });
      renderPending();
      updateSendBtn();
    }
    renderQueue();
  }
}

/* 并发保存多条时刷新会撞车，这里合并成一次，且同一时刻只跑一个 refresh */
let feedRefreshTimer = null;
let feedRefreshAgain = false;
let feedRefreshing = false;

function scheduleFeedRefresh() {
  if (feedRefreshTimer) return;
  feedRefreshTimer = setTimeout(async () => {
    feedRefreshTimer = null;
    if (feedRefreshing) {
      feedRefreshAgain = true;
      return;
    }
    feedRefreshing = true;
    try {
      await refresh();
    } catch (err) {
      console.error(err);
    }
    feedRefreshing = false;
    if (state.lastAddedId) scrollToItem(state.lastAddedId);
    if (feedRefreshAgain) {
      feedRefreshAgain = false;
      scheduleFeedRefresh();
    }
  }, 120);
}

/* 视频解码槽：大视频占满全部槽位（独占），小视频可以两路并行 */
async function acquireVideoSlot(file) {
  const weight = file && file.size > VIDEO_HEAVY_BYTES ? VIDEO_SLOT_TOTAL : 1;
  while (videoSlotsUsed + weight > VIDEO_SLOT_TOTAL) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  videoSlotsUsed += weight;
  return weight;
}

function releaseVideoSlot(weight) {
  videoSlotsUsed = Math.max(0, videoSlotsUsed - (weight || 1));
}

/* 存一条队列项，返回结果而不抛错（失败要让队列继续往下走） */
async function saveQueuedItem(p) {
  const keywords = p.keywords || [];
  try {
    let info;
    let degradedItem = false;
    let finalType = p.type;

    if (p.type === 'file') {
      info = { thumb: null, width: 0, height: 0, duration: 0 };
    } else if (p.type === 'video') {
      // 大视频先落地：只读文件头拿宽高时长（几十毫秒），封面留到后台补
      const lazy = lazyCoverOn() && p.file.size > lazyCoverLimit();
      if (lazy) {
        const probe = await probeVideoFile(p.file).catch(() => null);
        if (probe) {
          info = {
            thumb: null,
            width: probe.width || 0,
            height: probe.height || 0,
            duration: probe.duration || 0,
          };
        } else {
          // 连文件头都读不出来，还是走完整解码兜底
          const weight = await acquireVideoSlot(p.file);
          try {
            info = await analyzeVideo(p.file);
          } finally {
            releaseVideoSlot(weight);
          }
        }
      } else {
        const weight = await acquireVideoSlot(p.file);
        try {
          info = await analyzeVideo(p.file);
        } catch (analyzeError) {
          // 系统解不了这个视频（编码/封装不支持、或读取超时）：
          // 先试着自己解析 MP4 结构拿参数；连结构都读不出来就按文件保存，
          // 无论如何都不丢用户的内容
          const probe = await probeVideoFile(p.file).catch(() => null);
          if (probe) {
            info = {
              thumb: null,
              width: probe.width || 0,
              height: probe.height || 0,
              duration: probe.duration || 0,
            };
          } else {
            info = { thumb: null, width: 0, height: 0, duration: 0 };
            finalType = 'file';
          }
          degradedItem = true;
        } finally {
          releaseVideoSlot(weight);
        }
      }
    } else {
      info = await analyzeImage(p.file);
    }

    let meta = null;
    if (p.type === 'video') {
      try {
        meta = await probeVideoFile(p.file);
      } catch (err) {
        meta = null;
      }
    }

    const lazyCoverFlag = p.type === 'video' && !info.thumb && lazyCoverOn() && p.file.size > lazyCoverLimit();

    const item = {
      id: uid(),
      type: finalType,
      mime: p.file.type || (finalType === 'video' ? 'video/mp4' : finalType === 'file' ? 'application/octet-stream' : 'image/jpeg'),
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
      coverPending: lazyCoverFlag,
      roomId: p.roomId === undefined ? (state.roomId || null) : p.roomId,
    };
    await saveItem(item, p.file);
    return { ok: true, id: item.id, degraded: degradedItem, lazyCover: lazyCoverFlag };
  } catch (err) {
    console.error('保存失败', err);
    const quota = err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message || ''));
    return { ok: false, quota };
  }
}

/* 后台补封面：串行、一次最多几条，避免抢占解码和内存；
   用户在看别的弹层、或者 App 切到后台时就先停下 */
let coverJobRunning = false;

async function backfillCovers(limit = 2) {
  if (coverJobRunning) return;
  if (!lazyCoverOn()) return;
  if (!sheet.hidden) return;
  if (state.saving) return;
  if (document.visibilityState !== 'visible') return;

  // 跨聊天室一起补：这里直接读库，不只补当前房间
  let all = [];
  try {
    all = await listItems();
  } catch (err) {
    return;
  }
  const targets = all.filter((item) => item.type === 'video' && !item.thumb && item.coverPending);
  if (!targets.length) return;

  coverJobRunning = true;
  let done = 0;

  for (const target of targets.slice(0, limit)) {
    try {
      if (document.visibilityState !== 'visible' || !sheet.hidden) break;
      const blob = await getMedia(target.id);
      if (!blob) break;
      const info = await analyzeVideo(blob);

      if (info.thumb) {
        await updateItem(target.id, {
          thumb: info.thumb,
          coverPending: false,
          width: info.width || target.width,
          height: info.height || target.height,
          duration: info.duration || target.duration,
        });
        const fresh = state.items.find((i) => i.id === target.id);
        if (fresh) {
          fresh.thumb = info.thumb;
          fresh.width = info.width || fresh.width;
          fresh.height = info.height || fresh.height;
          fresh.duration = info.duration || fresh.duration;
          fresh.coverPending = false;
          patchThumb(fresh);
        }
        done += 1;
      } else {
        // 解不出帧就别再反复试了，标记完成，用户还能手动「封面」加一张
        await updateItem(target.id, { coverPending: false });
        const fresh = state.items.find((i) => i.id === target.id);
        if (fresh) fresh.coverPending = false;
      }
    } catch (err) {
      // 单条失败不阻塞后面的
    }
    await new Promise((resolve) => setTimeout(resolve, 260));
  }

  coverJobRunning = false;
  if (done) haptic();
}

/* 补到封面后就地替换这张卡片，不重排整个列表（不会跳滚动位置） */
function patchThumb(item) {
  if (!item || !item.thumb) return;
  const btn = feed.querySelector(`[data-open="${item.id}"]`);
  if (!btn) return;

  const old = dropThumbUrl(item.id);
  const url = thumbUrlFor(item);
  let img = btn.querySelector('img');

  if (!img) {
    const ph = btn.querySelector('.ph');
    if (ph) ph.remove();
    img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    btn.insertBefore(img, btn.firstChild);
    const bubble = btn.closest('.bubble');
    if (bubble) bubble.classList.add('has-media');
  }
  img.src = url;

  const coverAdd = btn.parentElement && btn.parentElement.querySelector('[data-cover]');
  if (coverAdd) coverAdd.remove();
  if (old) URL.revokeObjectURL(old);
}

/* 存好后问一句：要不要删掉手机里的原文件。
   只有 APK 里才有原生桥（网页版没有删本地文件的权限），所以这里静默跳过 */
function offerOriginalCleanup(count) {
  const bridge = window.AndroidBridge;
  if (!bridge || typeof bridge.pendingOriginals !== 'function') return;

  let info = null;
  try {
    info = JSON.parse(bridge.pendingOriginals() || '{}');
  } catch (err) {
    return;
  }
  const deletable = Number(info && info.deletable) || 0;
  if (!deletable) return;

  showSheet(`
    <div class="sheet-head">
      <h3>要删掉手机里的原文件吗？</h3>
      <p>刚存进影匣的 ${count} 项已经在本地留好了，手机里还有 ${deletable} 个原文件。删掉能腾出空间，但影匣里就成了唯一一份——删掉的会进相册回收站，大约 30 天内还能恢复。</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-keeporiginals>先留着</button>
      <button class="btn primary" data-deloriginals>删掉原文件</button>
    </div>
  `);
}

/* 原生删完（或用户在系统弹窗里取消）后回调 */
window.__yingxiaDeleteResult = (ok) => {
  if (ok) {
    toast('已删掉手机里的原文件', 2400);
    haptic();
  } else {
    toast('没有删除，原文件还在', 2200);
  }
};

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
    // 搜索页列表不设数量上限：所有类别和关键词全部列出，靠滚动浏览
    const groups = kwKeywordGroups(null, Infinity);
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
  const thumb = thumbUrlFor(item);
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
  const fullscreen = state.viewerFullscreen;
  // 全屏时控件浮层盖在视频上，整个舞台都可用；普通模式留出边距
  const availW = fullscreen ? rect.width : Math.max(120, rect.width - 20);
  const availH = fullscreen ? rect.height : Math.max(120, rect.height - 72);
  // 全屏铺满屏幕（允许裁切边缘），普通模式完整显示
  const scale = fullscreen
    ? Math.max(availW / vh, availH / vw)
    : Math.min(availW / vh, availH / vw);

  // 旋转后视觉宽高互换：先按未旋转的比例定 CSS 尺寸，再转 90°。
  // media-rotated 解除 max-width/max-height 限制，否则横屏视频会被压扁
  media.classList.add('media-rotated');
  media.style.width = `${Math.max(1, Math.round(vw * scale))}px`;
  media.style.height = `${Math.max(1, Math.round(vh * scale))}px`;
  media.style.transform = 'rotate(90deg)';
}

function clearViewerRotation() {
  viewerStage.querySelectorAll('.v-video-wrap video, .viewer-stage > img').forEach((media) => {
    media.classList.remove('media-rotated');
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
  const thumb = thumbUrlFor(item);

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
      video.addEventListener('error', () => {
        // 系统解码器解不了（编码/封装不支持）：给出说明和导出入口，别只留黑屏
        const wrap = viewerStage.querySelector('.v-video-wrap');
        if (!wrap || wrap.querySelector('.v-decode-fail')) return;
        const tip = document.createElement('div');
        tip.className = 'v-decode-fail';
        tip.innerHTML = `<div class="vdf-box">
          <b>这个视频当前设备解不了码</b>
          <p>原文件已经存好了，可以导出后用别的播放器看。</p>
          <button type="button" data-file-export="${item.id}">导出原文件</button>
        </div>`;
        wrap.appendChild(tip);
        const controls = wrap.querySelector('.v-controls');
        if (controls) controls.classList.add('gone');
      });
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
  const thumb = thumbUrlFor(item);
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
    roomId: state.roomId || null,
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
      <button class="sheet-row" data-gact="select">${icon('check', 18)}多选<span class="sub">整组一起选中，可批量操作</span></button>
      ${items.length < GROUP_MAX ? `<button class="sheet-row" data-gact="add">${icon('plus', 18)}继续添加<span class="sub">最多 ${GROUP_MAX} 个</span></button>` : ''}
      <button class="sheet-row" data-gact="pin">${icon('pin', 18)}${group.pinned ? '取消置顶' : '置顶'}<span class="sub">${group.pinned ? '放回影像流' : '把这个卡片固定在顶部'}</span></button>
      <button class="sheet-row" data-gact="edit">${icon('tag', 18)}编辑关键词<span class="sub">${keywords.length} 个 · ${items.length} 个共用</span></button>
      <button class="sheet-row" data-gact="layout">${icon('grid', 18)}排列方式<span class="sub">${layoutText}</span></button>
      ${shareTargets().length ? `<button class="sheet-row" data-gact="share">${icon('tag', 18)}分享到聊天室<span class="sub">整组复制或移动</span></button>` : ''}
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
    await trashItems(items.map((item) => item.id));
    await deleteGroup(groupId);
    hideSheet();
    await refresh();
    toast('整组已移入回收站', 1600);
    haptic();
  };

  showSheet(`
    <div class="sheet-head">
      <h3>把整组移入回收站？</h3>
      <p>${items.length} 个文件会进入回收站保留 7 天，期间可以恢复。共 ${fmtBytes(totalSize)}。</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-confirm>移入回收站</button>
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
      <button class="sheet-row" data-act="select">${icon('check', 18)}多选<span class="sub">批量删除、导出或加关键词</span></button>
      <button class="sheet-row" data-act="pin">${icon('pin', 18)}${item.pinned ? '取消置顶' : '置顶'}<span class="sub">${item.pinned ? '放回影像流' : '固定在顶部'}</span></button>
      <button class="sheet-row" data-act="edit">${icon('tag', 18)}编辑关键词<span class="sub">${(item.keywords || []).length} 个</span></button>
      ${item.type === 'video' ? `<button class="sheet-row" data-act="cover">${icon('image', 18)}封面<span class="sub">${item.thumb ? '自定义一帧或相册图片' : '还没有封面，点此添加'}</span></button>` : ''}
      <button class="sheet-row" data-act="connect">${icon('link', 18)}连接另一${typeMeasure(item.type)}<span class="sub">放进同一个框</span></button>
      ${shareTargets().length ? `<button class="sheet-row" data-act="share">${icon('tag', 18)}分享到聊天室<span class="sub">复制或移动到别的聊天室</span></button>` : ''}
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
  const keepScroll = sheet.scrollTop;
  const focusCat = state.kwCatAdding;
  // 重渲染前先记住：焦点是不是本来就在这个输入框里（在输入的才还回去）
  const typing = Boolean(document.activeElement) && document.activeElement.id === 'kwCatNewKw';
  const known = keywordList();
  const assigned = kwCatMap();
  const unassigned = known
    .filter((k) => !assigned.has(k.text.toLowerCase()))
    .sort((a, b) => kwCompare(a.text, b.text));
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

    return `<div class="kwcat-block" data-cat="${cat.id}">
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
      <p>把关键词手动归到类别里，比如「角色」「场景」。类别和关键词都只属于<b>当前这个聊天室</b>，换聊天室会换成那一套，互不影响。</p>
    </div>
    ${newBlock}
    ${catBlocks || '<div class="kwcat-empty-block">还没有类别。先创建一个，比如「角色」或「场景」。</div>'}
    <div class="kwcat-hint">归类只影响挑选方式，不改影像上的关键词；删除类别后，里面的词会回到未归类状态。</div>
    <div class="sheet-actions"><button class="btn ghost" data-close>完成</button></div>
  `);

  // showSheet 会把弹层滚回顶部，这里恢复原来的位置
  sheet.scrollTop = keepScroll;

  // 新建类别后滚到新块，避免它追加在列表底部看不到
  if (state.kwCatScroll) {
    const target = sheetBody.querySelector(`[data-cat="${state.kwCatScroll}"]`);
    state.kwCatScroll = null;
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'center', behavior: 'auto' }));
  }

  // 只有「用户本来就在这个输入框里打字」时才在重渲染后把焦点还回去。
  // 点「+ 归类关键词到这里」、点候选词都不抢焦点，免得手机上自动弹出键盘挡住内容
  if (typing) {
    const input = $('#kwCatNewKw');
    if (input) {
      setTimeout(() => {
        if (state.kwCatAdding === focusCat) input.focus({ preventScroll: true });
      }, 30);
    }
  }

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
  // 类别归属当前聊天室：词库和类别都按房间彻底分开
  const cat = { id: uid(), name, keywords: [], createdAt: Date.now(), roomId: state.roomId || null };
  await saveKwCat(cat);
  state.kwCats.push(cat);
  state.kwCatAdding = cat.id;
  state.kwCatScroll = cat.id;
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
    cat.keywords = kwSorted([...cat.keywords, value]);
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

/* ------------------------------------------------------------------ 多选 */
function selectedIds() {
  return [...state.selected];
}

function startSelect(id) {
  hideSheet();
  // 多选会跨筛选范围操作，先回到全部视图，避免“只选了看到的却删掉更多”
  resetSideFilters();
  state.selectMode = true;
  state.selected = new Set(id ? [id] : []);
  appEl.classList.add('selecting');
  selectTop.hidden = false;
  selectActions.hidden = false;
  renderSideRail();
  renderFilterBar();
  renderFeed();
  paintSelection();
  haptic();
}

function exitSelect() {
  if (!state.selectMode) return;
  state.selectMode = false;
  state.selected = new Set();
  appEl.classList.remove('selecting');
  selectTop.hidden = true;
  selectActions.hidden = true;
  feed.querySelectorAll('.msg.picked').forEach((el) => el.classList.remove('picked'));
}

function paintSelection() {
  const count = state.selected.size;
  selectCount.textContent = count ? `已选 ${count} 项` : '选择影像';
  const all = state.items.length > 0 && count >= state.items.length;
  selectAllBtn.textContent = all ? '取消全选' : '全选';
  selectActions.querySelectorAll('[data-sact]').forEach((btn) => {
    btn.disabled = count === 0;
  });

  feed.querySelectorAll('.msg[data-id], .msg[data-group]').forEach((el) => {
    if (el.dataset.id) {
      el.classList.toggle('picked', state.selected.has(el.dataset.id));
      return;
    }
    const group = state.groups.find((item) => item.id === el.dataset.group);
    const picked = group ? group.itemIds.length > 0 && group.itemIds.every((id) => state.selected.has(id)) : false;
    el.classList.toggle('picked', picked);
  });
}

function toggleSelectMsg(el) {
  if (!el) return;
  if (el.dataset.group) {
    const group = state.groups.find((item) => item.id === el.dataset.group);
    if (!group) return;
    const all = group.itemIds.every((id) => state.selected.has(id));
    group.itemIds.forEach((id) => {
      if (all) state.selected.delete(id);
      else state.selected.add(id);
    });
  } else if (el.dataset.id) {
    if (state.selected.has(el.dataset.id)) state.selected.delete(el.dataset.id);
    else state.selected.add(el.dataset.id);
  }
  haptic();
  paintSelection();
}

function openBatchDeleteConfirm() {
  const ids = selectedIds();
  if (!ids.length) return;
  const items = ids.map((id) => state.items.find((item) => item.id === id)).filter(Boolean);
  const total = items.reduce((sum, item) => sum + (item.size || 0), 0);
  const touchesGroup = state.groups.some((group) => group.itemIds.some((id) => ids.includes(id)));

  state.confirm = async () => {
    await trashItems(ids);
    hideSheet();
    exitSelect();
    await refresh();
    toast(`已移入回收站 ${items.length} 项`, 2000);
    haptic();
  };

  showSheet(`
    <div class="sheet-head">
      <h3>把选中的 ${items.length} 项移入回收站？</h3>
      <p>共 ${fmtBytes(total)}，会保留 7 天，期间可以恢复。${touchesGroup ? '涉及连接分组的会先拆开分组。' : ''}</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-confirm>移入回收站</button>
    </div>
  `);
}

async function exportSelected() {
  const ids = selectedIds();
  if (!ids.length) return;
  exitSelect();

  let ok = 0;
  for (let i = 0; i < ids.length; i += 1) {
    if (IS_APP) toast(`正在导出 ${i + 1}/${ids.length}…`, 60000);
    if (await exportItem(ids[i], true)) ok += 1;
  }
  hideToast();
  if (!ok) {
    toast('导出失败');
    return;
  }
  toast(IS_APP
    ? `已导出 ${ok} 项到 下载/影匣`
    : `已开始导出 ${ok} 项，浏览器可能询问是否允许多文件下载`, 3200);
}

function openBatchKeywordEditor() {
  const ids = selectedIds();
  if (!ids.length) return;
  state.batchIds = ids;
  state.editEditor = null;
  state.editGroupId = null;
  state.sheetItemId = null;

  showSheet(`
    <div class="sheet-head">
      <h3>给 ${ids.length} 项加关键词</h3>
      <p>新关键词会追加到每一项，不会覆盖原来的词。</p>
    </div>
    <div class="edit-wrap">
      <div class="kw-field" id="editField" data-placeholder="例如：海边 日落 旅行">
        <div class="kw-chips" id="editChips"></div>
        <input id="editInput" type="text" autocomplete="off" spellcheck="false" aria-label="批量添加关键词">
      </div>
    </div>
    <div class="kw-history" id="kwHistory" hidden>
      <div class="kw-history-head"><span>关键词</span><span>点一下添加</span></div>
      <div class="kw-history-list" id="kwHistoryList"></div>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn primary" id="batchKwSave">添加到 ${ids.length} 项</button>
    </div>
  `);

  const field = $('#editField');
  const chips = $('#editChips');
  const input = $('#editInput');
  const historyWrap = $('#kwHistory');
  const historyList = $('#kwHistoryList');
  let editor = null;

  const paintHistory = () => {
    if (!editor) return;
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
      ${g.kws.map((k) => `<button type="button" class="history-chip" data-history="${escapeHtml(k.text)}">${escapeHtml(k.text)}</button>`).join('')}
    `).join('');
  };

  editor = chipEditor(field, chips, input, [], paintHistory);
  state.editEditor = editor;
  paintHistory();

  historyList.addEventListener('pointerdown', (event) => {
    const btn = event.target.closest('[data-history]');
    if (!btn) return;
    event.preventDefault();
    if (editor.add(btn.dataset.history)) haptic();
  });

  if (historyWrap.hidden) setTimeout(() => input.focus(), 300);
}

async function saveBatchKeywords() {
  const editor = state.editEditor;
  const ids = state.batchIds;
  if (!editor || !ids.length) return;

  editor.commit();
  const keywords = editor.values();
  if (!keywords.length) {
    toast('先输入关键词', 1600);
    return;
  }

  const set = new Set(ids);
  const remain = new Set(ids);
  let touched = 0;

  // 整组都被选中时，加到组关键词上，避免组内影像各自加词看不到
  for (const group of state.groups) {
    if (!group.itemIds.length || !group.itemIds.every((id) => set.has(id))) continue;
    const merged = [...new Set([...(group.keywords || []), ...keywords])];
    await updateGroup(group.id, { keywords: merged });
    group.itemIds.forEach((id) => remain.delete(id));
    touched += 1;
  }

  for (const id of remain) {
    const item = state.items.find((i) => i.id === id);
    if (!item) continue;
    const merged = [...new Set([...(item.keywords || []), ...keywords])];
    await updateItem(id, { keywords: merged });
    touched += 1;
  }

  hideSheet();
  await refresh();
  toast(`已更新 ${touched} 组内容的关键词`, 2000);
  haptic();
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

async function exportToAndroid(blob, name, mime, quiet = false) {
  const bridge = window.AndroidBridge;
  if (!bridge || typeof bridge.beginExport !== 'function') return false;

  if (!quiet) toast('正在导出…', 1200);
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
    if (!quiet) showExportDone(location);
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

async function exportItem(id, quiet = false) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return false;

  let blob = null;
  try {
    blob = await getMedia(id);
  } catch (err) {
    toast('读取文件失败');
    return false;
  }
  if (!blob) {
    toast('文件已丢失');
    return false;
  }

  const name = uidNameFor(item);

  if (IS_APP) {
    return exportToAndroid(blob, name, item.mime || blob.type || 'application/octet-stream', quiet);
  }

  const file = new File([blob], name, { type: item.mime || blob.type || 'application/octet-stream' });

  // 批量导出时不逐个弹分享面板，直接走下载
  if (!quiet && navigator.canShare && navigator.share) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        if (!quiet) toast('已通过分享保存，具体位置取决于你选择的相册或文件应用', 3000);
        return true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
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
  if (!quiet) toast('已开始下载，可在浏览器的下载记录里查看', 2600);
  return true;
}

/* ------------------------------------------------------------------ 回收站 */
const TRASH_KEEP_DAYS = 7;

async function openTrash() {
  let deleted = [];
  try {
    deleted = await listDeletedItems();
  } catch (err) {
    toast('回收站读取失败');
    return;
  }
  state.trashItems = deleted;
  state.trashCount = deleted.length;

  if (!deleted.length) {
    showSheet(`
      <div class="sheet-head">
        <h3>回收站</h3>
        <p>删除的影像会在这里保留 ${TRASH_KEEP_DAYS} 天，之后自动清除。</p>
      </div>
      <div class="trash-empty">${icon('trash', 24)}<p>回收站是空的</p></div>
      <div class="sheet-actions"><button class="btn ghost" data-close>关闭</button></div>
    `);
    return;
  }

  const total = deleted.reduce((sum, item) => sum + (item.size || 0), 0);
  const rows = deleted.map((item) => {
    const left = Math.max(0, Math.ceil(TRASH_KEEP_DAYS - (Date.now() - item.deletedAt) / 86400000));
    const label = (item.keywords && item.keywords.length)
      ? item.keywords.slice(0, 2).join(' · ')
      : (item.name || typeNoun(item.type));
    const iconName = item.type === 'video' ? 'film' : item.type === 'file' ? 'file' : 'image';
    return `<div class="trash-row">
      <span class="trash-ic">${icon(iconName, 16)}</span>
      <span class="trash-main">
        <b>${escapeHtml(label)}</b>
        <em>${fmtBytes(item.size)} · 剩余 ${left} 天</em>
      </span>
      <button class="trash-restore" data-restore="${item.id}">恢复</button>
    </div>`;
  }).join('');

  showSheet(`
    <div class="sheet-head">
      <h3>回收站</h3>
      <p>保留 ${TRASH_KEEP_DAYS} 天，之后自动清除。恢复后会回到影像流，原来的连接分组不会恢复。</p>
    </div>
    <div class="trash-tools">
      <span>${deleted.length} 项 · ${fmtBytes(total)}</span>
      <button class="link-btn" id="trashRestoreAll">全部恢复</button>
    </div>
    <div class="trash-list">${rows}</div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>关闭</button>
      <button class="btn danger" id="trashEmpty">清空回收站</button>
    </div>
  `);
}

async function restoreTrashItem(id) {
  try {
    await restoreItem(id);
  } catch (err) {
    toast('恢复失败');
    return;
  }
  // 重开回收站弹层时保留滚动位置，避免恢复一项就跳回顶部
  const keepScroll = sheet.scrollTop;
  await refresh();
  await openTrash();
  sheet.scrollTop = keepScroll;
  toast('已恢复，回到影像流底部', 1800);
  haptic();
}

async function restoreAllTrash() {
  const items = [...(state.trashItems || [])];
  if (!items.length) return;
  for (const item of items) {
    await restoreItem(item.id);
  }
  hideSheet();
  await refresh();
  toast(`已恢复 ${items.length} 项`, 2000);
  haptic();
}

function openTrashEmptyConfirm() {
  const items = [...(state.trashItems || [])];
  if (!items.length) return;
  const total = items.reduce((sum, item) => sum + (item.size || 0), 0);

  state.confirm = async () => {
    for (const item of items) {
      await deleteItem(item.id);
    }
    hideSheet();
    await refresh();
    toast('回收站已清空', 1800);
    haptic();
  };

  showSheet(`
    <div class="sheet-head">
      <h3>彻底删除回收站里的 ${items.length} 项？</h3>
      <p>共 ${fmtBytes(total)}，删除后无法恢复。</p>
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-confirm>彻底删除</button>
    </div>
  `);
}

/* ------------------------------------------------------------ 整库打包导出 */
function archiveName() {
  const now = new Date();
  return `影匣-数据-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`;
}

async function openExportAllConfirm() {
  // 导出是全量的，统计也要用全量（含所有聊天室）
  const allItems = await listItems();
  const count = allItems.length;
  if (!count) {
    toast('当前空间还没有内容', 1800);
    return;
  }
  const total = allItems.reduce((sum, item) => sum + (item.size || 0), 0);
  const roomCount = loadSideRooms().length;
  const privateWarn = state.space === 'private'
    ? '<br><b>当前在私密模式：</b>zip 会包含私密空间的全部内容，保存到下载目录后其他人也能看到。'
    : '';

  state.confirm = async () => {
    hideSheet();
    await exportArchive();
  };

  showSheet(`
    <div class="sheet-head">
      <h3>导出全部数据？</h3>
      <p>把当前空间的影像原文件、关键词和分组打包成一个 zip，不联网、不经过任何服务器。</p>
    </div>
    <div class="info-group">
      <div class="info-title">将打包</div>
      ${infoRow('内容', `${count} 项影像 / 文件`)}
      ${infoRow('聊天室', roomCount ? `主聊天室 + ${roomCount} 个` : '仅主聊天室')}
      ${infoRow('原始大小', fmtBytes(total))}
      ${infoRow('保存位置', IS_APP ? '下载/影匣' : '浏览器下载目录')}
    </div>
    <div class="settings-note">
      zip 内含 manifest.json（关键词、分组等元数据）、files/（原文件）和 thumbs/（缩略图）。回收站里的内容不会打包。${privateWarn}
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn primary" data-confirm>开始打包</button>
    </div>
  `);
}

async function exportArchive() {
  // 导出始终是全量的：所有聊天室 + 主聊天室
  const [allItems, allGroups, allCats] = await Promise.all([listItems(), listGroups(), listKwCats()]);
  const items = [...allItems].sort((a, b) => a.createdAt - b.createdAt);
  if (!items.length) {
    toast('当前空间还没有内容');
    return;
  }

  toast('正在整理数据…', 120000);
  try {
    const entries = [];
    const manifest = {
      app: 'yingxia',
      format: 1,
      space: state.space,
      exportedAt: new Date().toISOString(),
      rooms: loadSideRooms(),
      items: [],
      groups: allGroups,
      kwCats: allCats,
    };

    for (const item of items) {
      let blob = null;
      try { blob = await getMedia(item.id); } catch (err) { blob = null; }
      if (!blob) continue;

      const { thumb, ...meta } = item;
      const mediaPath = `files/${uidNameFor(item)}`;
      const thumbPath = thumb ? `thumbs/${item.id}.${thumb.type === 'image/png' ? 'png' : 'jpg'}` : null;
      entries.push({ name: mediaPath, blob });
      if (thumb && thumbPath) entries.push({ name: thumbPath, blob: thumb });
      manifest.items.push({ ...meta, mediaPath, thumbPath });
    }

    if (!manifest.items.length) {
      hideToast();
      toast('没有可导出的文件');
      return;
    }

    const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const files = [{ name: 'manifest.json', blob: manifestBlob }, ...entries];
    const zip = await buildZip(files, (done, total) => {
      if (done === total || done % 3 === 0) toast(`正在打包 ${done}/${total}…`, 600000);
    });

    const name = archiveName();
    if (IS_APP) {
      await exportToAndroid(zip, name, 'application/zip');
      return;
    }

    const url = URL.createObjectURL(zip);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    hideToast();
    toast('已开始下载 zip，可在浏览器下载记录里查看', 3000);
  } catch (err) {
    console.error('打包失败', err);
    hideToast();
    toast(err && err.message ? err.message : '打包失败', 3200);
  }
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
  state.batchIds = [];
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
    await trashItems([id]);
    hideSheet();
    await refresh();
    toast('已移入回收站，7 天内可恢复', 2000);
    haptic();
  };

  const kindText = item.type === 'video' ? '视频' : item.type === 'file' ? '文件' : '照片';
  const kwText = (item.keywords || []).length
    ? item.keywords.slice(0, 4).join('、') + ((item.keywords || []).length > 4 ? ' 等' : '')
    : '';

  showSheet(`
    <div class="sheet-head">
      <h3>删除这份${kindText}？</h3>
      <p>会移到回收站保留 7 天，期间可以恢复。${group ? '它在连接里，删除会同时拆开连接，另一份会回到影像流。' : ''}</p>
    </div>
    <div class="info-group">
      <div class="info-title">将移除</div>
      ${infoRow('文件', item.name || '未命名')}
      ${infoRow('类型', mediaTypeText(item))}
      ${infoRow('大小', fmtBytes(item.size))}
      ${kwText ? infoRow('关键词', kwText) : ''}
    </div>
    <div class="settings-note">
      回收站里的内容会在 7 天后自动清除；想立刻彻底删除，可以到「设置 → 回收站」里清空。
    </div>
    <div class="sheet-actions">
      <button class="btn ghost" data-close>取消</button>
      <button class="btn danger" data-confirm>移入回收站</button>
    </div>
  `);
}

/* 把影像移入回收站：软删除前先维护连接分组，
   组内剩下的不足两个就整组拆掉，和原来的删除行为一致 */
async function trashItems(ids) {
  const set = new Set(ids);
  for (const group of [...state.groups]) {
    const hit = group.itemIds.filter((id) => set.has(id));
    if (!hit.length) continue;
    const remain = group.itemIds.filter((id) => !set.has(id));
    if (remain.length < 2) await deleteGroup(group.id);
    else await updateGroup(group.id, { itemIds: remain });
  }
  for (const id of ids) {
    if (state.viewerId === id) closeViewer();
    await softDeleteItem(id);
  }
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

function openPasscodeSetup(onSuccess) {
  hideSheet();
  openLockScreen('setup', { onSuccess: onSuccess || (() => openSettings()) });
}

function openVerifyLock(reason, onSuccess) {
  hideSheet();
  openLockScreen('verify', { reason, cancelable: true, onSuccess });
}

async function enterPrivateMode() {
  if (state.space === 'private') return;
  if (await activateSpace('private')) {
    haptic();
    toast('已进入私密模式', 1800);
  }
}

async function exitPrivateMode() {
  if (state.space !== 'private') return false;
  const ok = await activateSpace('normal');
  if (ok) toast('已返回正常模式', 1800);
  return ok;
}

/* 切换空间时清掉所有临时状态，避免把上一个空间的内容带过去 */
async function activateSpace(space) {
  const previous = state.space;
  if (space === previous) return true;

  hideSheet();
  exitSelect();
  if (!viewer.hidden) closeViewer();
  if (!searchView.hidden) closeSearch();
  if (!kwSuggest.hidden) kwSuggest.hidden = true;
  clearPending();
  if (state.composer) state.composer.clear();
  state.query = '';
  state.searchKw.clear();
  state.lastAddedId = null;
  state.roomId = null;
  state.roomScroll = {};
  feed.scrollTop = 0;

  try {
    await switchSpace(space);
    state.space = space;
    // 每个空间记住各自的聊天室
    restoreCurrentRoom();
    await refresh();
    return true;
  } catch (err) {
    console.error('切换数据空间失败', err);
    state.space = previous;
    try {
      await switchSpace(previous);
      await refresh();
    } catch (restoreErr) {
      console.error('恢复数据空间失败', restoreErr);
    }
    toast('切换失败，请重试', 2600);
    return false;
  }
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
    await resetAllSpaces();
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
          <p>清空后，<b>${state.allItemCount || 0} 段影像</b>（含所有聊天室）、全部关键词、关键词类别和连接分组都会永久删除，无法恢复。</p>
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
  const totalSize = state.allItemSize || 0;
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
        <b>${state.allItemCount || 0} 段影像 · ${fmtBytes(totalSize)}</b>
        <span id="storageQuota">统计中…</span>
      </div>
      <div class="bar"><i id="storageBar"></i></div>
    </div>
    <div class="group-title">浏览</div>
    <div class="sheet-list">
      <button class="sheet-row" id="swipeDirBtn">${icon('swipe', 18)}滑动方向<span class="sub" id="swipeDirState">${swipeDirectionLabel()}</span></button>
      <button class="sheet-row" id="kwCatBtn">${icon('grid', 18)}关键词类别<span class="sub" id="kwCatState">${state.kwCats.length ? `本聊天室 ${state.kwCats.length} 个` : '未创建'}</span></button>
      <button class="sheet-row" id="lazyCoverBtn">${icon('film', 18)}大视频先存后补封面<span class="sub" id="lazyCoverState">${lazyCoverOn() ? '已开启' : '已关闭'}</span></button>
      ${SIDE_ICON_META.length ? `<button class="sheet-row" id="sideIconBtn">${icon('image', 18)}类型栏图标<span class="sub">${customSideIconCount() ? `${customSideIconCount()} 个已自定义` : '默认'}</span></button>` : ''}
    </div>
    <div class="group-title">数据</div>
    <div class="sheet-list">
      <button class="sheet-row" id="passcodeBtn">${icon('lock', 18)}密码锁<span class="sub" id="passcodeState">${hasPasscode() ? '已开启' : '未设置'}</span></button>
      <button class="sheet-row" id="privateBtn">${icon('lock', 18)}私密模式<span class="sub" id="privateState">${state.space === 'private' ? '已开启' : (hasPasscode() ? '未开启' : '需先设置密码')}</span></button>
      <button class="sheet-row" id="trashBtn">${icon('trash', 18)}回收站<span class="sub">${state.trashCount ? `${state.trashCount} 项待清理` : '空'}</span></button>
      <button class="sheet-row" id="exportAllBtn">${icon('downloadBox', 18)}导出全部数据<span class="sub">打包为 zip</span></button>
      <div class="sheet-row">${icon('key', 18)}关键词<span class="sub">${kws} 个</span></div>
    </div>
    <div class="settings-note">
      <b>数据存在哪里？</b><br>
      ${noteHtml}<br>私密模式使用独立的数据空间，进入需要密码，与正常模式互不相通；重新打开 App 会回到正常模式。${hasPasscode() ? '<br>密码锁只锁住界面，文件没有加密；忘记密码无法找回。' : ''}
    </div>
    <div class="sheet-list">
      <button class="sheet-row danger" id="wipeBtn">${icon('trash', 18)}清空${state.space === 'private' ? '私密空间' : '全部影像'}<span class="sub">${state.allItemCount || 0} 段 · 所有聊天室</span></button>
    </div>
    <div class="sheet-actions"><button class="btn ghost" data-close>关闭</button></div>
  `);

  loadStorageUI();
}

async function loadStorageUI() {
  const info = await storageInfo();
  const quotaEl = $('#storageQuota');
  const barEl = $('#storageBar');
  if (!quotaEl || !barEl) return;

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
      const staleThumbUrl = dropThumbUrl(id);
      await refresh();
      if (staleThumbUrl) URL.revokeObjectURL(staleThumbUrl);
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
  const count = state.allItemCount || 0;
  const groups = state.groups.length;
  const totalSize = state.allItemSize || 0;
  const keywords = keywordList().length;
  const rooms = loadSideRooms().length;

  if (!count && !groups) {
    toast('现在没有影像可以清空', 1800);
    return;
  }

  state.sheetItemId = null;
  showSheet(`
    <div class="sheet-head">
      <h3>清空${state.space === 'private' ? '私密空间' : '全部影像'}？</h3>
      <p>主聊天室和全部 ${rooms} 个自建聊天室里的内容都会一起清空，没有回收站，也无法恢复。</p>
    </div>
    <div class="wipe-list">
      <div><span>影像</span><b>${count} 段 · ${fmtBytes(totalSize)}</b></div>
      <div><span>聊天室</span><b>主聊天室 + ${rooms} 个</b></div>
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
  const count = state.allItemCount || 0;
  const totalSize = state.allItemSize || 0;

  state.confirm = async () => {
    await clearAll();
    if (!viewer.hidden) closeViewer();
    if (!searchView.hidden) closeSearch();
    hideSheet();
    await refresh();
    resetAttempts();
    toast(`已清空${state.space === 'private' ? '私密空间' : '全部影像'}`, 2400);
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
  $('#selectCancel').addEventListener('click', exitSelect);
  selectAllBtn.addEventListener('click', () => {
    if (state.items.length && state.selected.size >= state.items.length) state.selected.clear();
    else state.items.forEach((item) => state.selected.add(item.id));
    haptic();
    paintSelection();
  });
  selectActions.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-sact]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.sact;
    if (act === 'kw') openBatchKeywordEditor();
    else if (act === 'export') exportSelected();
    else if (act === 'delete') openBatchDeleteConfirm();
  });
  attachBtn.addEventListener('click', openAddSheet);
  sendBtn.addEventListener('click', send);
  $('#clearPending').addEventListener('click', clearPending);

  queueCancelBtn.addEventListener('click', () => {
    if (!state.uploadQueue.length) return;
    // 正在跑的那几条不能撤（文件还在读），只取消还在排队的
    const keep = state.uploadQueue.filter((task) => task.running);
    const drop = state.uploadQueue.filter((task) => !task.running);
    for (const p of drop) URL.revokeObjectURL(p.url);
    state.uploadQueue = keep;
    renderQueue();
    haptic();
    toast(drop.length ? `已取消 ${drop.length} 项${keep.length ? `，正在存的 ${keep.length} 项会存完` : ''}` : '这些正在保存，等它们存完', 2000);
  });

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
    if (state.selectMode) {
      const msg = event.target.closest('.msg[data-id], .msg[data-group]');
      if (msg) toggleSelectMsg(msg);
      return;
    }
    if (event.target.closest('[data-sideclearall]')) {
      resetSideFilters();
      applySideFilter();
      return;
    }

    // 加载更早的内容：补一屏，并把当前看到的那条放回原来的位置
    if (event.target.closest('[data-feedmore]')) {
      const beforeTop = feed.scrollTop;
      const beforeHeight = feed.scrollHeight;
      const viewTop = feed.getBoundingClientRect().top;
      let anchorId = '';
      let anchorTop = 0;
      for (const el of feed.querySelectorAll('.msg')) {
        const rect = el.getBoundingClientRect();
        if (rect.bottom > viewTop + 2) {
          anchorId = el.dataset.id || el.dataset.group || '';
          anchorTop = rect.top;
          break;
        }
      }

      const prevBehavior = feed.style.scrollBehavior;
      state.feedLimit = (Number(state.feedLimit) || FEED_PAGE) + FEED_PAGE;
      renderFeed();
      feed.style.scrollBehavior = 'auto';

      let target = beforeTop + (feed.scrollHeight - beforeHeight);
      if (anchorId) {
        const again = feed.querySelector(`.msg[data-id="${anchorId}"], .msg[data-group="${anchorId}"]`);
        if (again) target = beforeTop + (again.getBoundingClientRect().top - anchorTop);
      }
      feed.scrollTop = target;
      // 图片解码后高度可能再变一点，下一帧补正
      requestAnimationFrame(() => {
        feed.style.scrollBehavior = 'auto';
        if (Math.abs(feed.scrollTop - target) > 2) {
          const drift = feed.scrollHeight - beforeHeight;
          feed.scrollTop = Math.max(0, Math.min(beforeTop + drift, feed.scrollHeight - feed.clientHeight));
        }
      });
      feed.style.scrollBehavior = prevBehavior;
      haptic();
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

  // 顶部栏：聊天室 + 房内筛选
  if (sideRail) {
    sideRail.addEventListener('click', async (event) => {
      if (event.target.closest('#sideRoomAdd')) {
        state.roomDraftName = '';
        state.roomDelArm = null;
        openRoomSheet();
        return;
      }

      const roomBtn = event.target.closest('[data-room]');
      if (roomBtn) {
        const id = roomBtn.dataset.room === 'home' ? null : roomBtn.dataset.room;
        if (state.roomId === id) return;
        // 离开前记住当前房间停在哪，回来时还原
        state.roomScroll[state.roomId || 'home'] = feed.scrollTop;
        state.roomId = id;
        resetSideFilters();
        haptic();
        const saved = state.roomScroll[id || 'home'];
        await refresh({ scroll: typeof saved === 'number' ? saved : 'bottom' });
        return;
      }

      // 顶部栏现在只放聊天室；筛选入口（置顶 / 类别）已移除
      const btn = event.target.closest('[data-side]');
      if (!btn) return;
      const kind = btn.dataset.side;

      if (kind === 'pinned') {
        state.sidePinned = !state.sidePinned;
      } else if (kind === 'all') {
        state.sideType = 'all';
        state.sidePinned = false;
        state.sideCat = null;
      } else {
        state.sideType = state.sideType === kind ? 'all' : kind;
      }
      haptic();
      applySideFilter();
    });
  }

  if (filterBar) {
    filterBar.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-fclear]');
      if (!btn) return;
      const key = btn.dataset.fclear;
      if (key === 'type') state.sideType = 'all';
      else if (key === 'pinned') state.sidePinned = false;
      else if (key === 'cat') state.sideCat = null;
      haptic();
      applySideFilter();
    });
  }

  // 长按弹出操作
  feed.addEventListener('pointerdown', (event) => {
    if (state.selectMode) return;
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
  // 单击：点空白或点视频内容都切换控件显隐（全屏铺满后没有留黑区，
  // 必须允许点视频本体调出控件；双击播放/快进快退由上层双击逻辑处理）
  const applySingleViewerTap = () => {
    if (viewer.hidden || !state.viewerId) return;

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

  // 类型栏改名：输入框失焦或回车时保存
  sheetBody.addEventListener('change', (event) => {
    const roomInput = event.target.closest('[data-roomname]');
    if (roomInput) {
      const id = roomInput.dataset.roomname;
      const rooms = loadSideRooms();
      const room = rooms.find((r) => r.id === id);
      if (!room) return;
      const value = roomInput.value.trim().replace(/\s+/g, ' ').slice(0, 5);
      if (!value) { roomInput.value = room.name; return; }
      room.name = value;
      saveSideRooms(rooms);
      renderSideRail();
      renderFilterBar();
      toast('名字已更新', 1300);
      return;
    }

    const input = event.target.closest('[data-iconname]');
    if (!input) return;
    const key = input.dataset.iconname;
    const value = input.value.trim().replace(/\s+/g, ' ').slice(0, 5);
    const map = loadSideNames();
    if (!value || value === SIDE_DEFAULT_NAME[key]) delete map[key];
    else map[key] = value;
    saveSideNames(map);
    applySideNames();
    renderFilterBar();
    input.value = sideName(key);
    input.blur();
    toast('名字已更新', 1300);
  });

  sheetBody.addEventListener('click', async (event) => {
    if (event.target.closest('[data-close]')) {
      hideSheet();
      return;
    }

    if (event.target.closest('[data-keeporiginals]')) {
      const bridge = window.AndroidBridge;
      if (bridge && typeof bridge.clearOriginals === 'function') bridge.clearOriginals();
      hideSheet();
      return;
    }

    if (event.target.closest('[data-deloriginals]')) {
      const bridge = window.AndroidBridge;
      hideSheet();
      if (!bridge || typeof bridge.deleteOriginals !== 'function') {
        toast('这个版本不支持自动删除，请到相册里手动删', 2400);
        return;
      }
      haptic();
      toast('请在系统弹窗里点「允许」', 3000);
      bridge.deleteOriginals();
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
      if (act === 'select') {
        startSelect(null);
        const group = state.groups.find((item) => item.id === groupId);
        if (group) {
          group.itemIds.forEach((id) => state.selected.add(id));
          paintSelection();
        }
      } else if (act === 'add') {
        openAddToGroupPicker(groupId);
      } else if (act === 'pin') {
        await toggleGroupPin(groupId);
        hideSheet();
      } else if (act === 'edit') {
        openKeywordEditor(null, groupId);
      } else if (act === 'layout') {
        await toggleGroupLayout(groupId);
      } else if (act === 'share') {
        openGroupSharePicker(groupId);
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
      if (kind === 'select') {
        startSelect(id);
        return;
      }
      if (kind === 'info') {
        await openMediaInfo(id);
        return;
      }
      if (kind === 'connect') {
        openConnectPicker(id);
        return;
      }
      if (kind === 'share') {
        openSharePicker(id);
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

    if (event.target.closest('#batchKwSave')) {
      await saveBatchKeywords();
      return;
    }

    if (event.target.closest('#trashBtn')) {
      await openTrash();
      return;
    }

    if (event.target.closest('#exportAllBtn')) {
      openExportAllConfirm();
      return;
    }

    if (event.target.closest('#trashRestoreAll')) {
      await restoreAllTrash();
      return;
    }

    if (event.target.closest('#trashEmpty')) {
      openTrashEmptyConfirm();
      return;
    }

    const restoreBtn = event.target.closest('[data-restore]');
    if (restoreBtn) {
      await restoreTrashItem(restoreBtn.dataset.restore);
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

    if (event.target.closest('#sideIconBtn')) {
      openSideIconSheet();
      return;
    }

    const iconPick = event.target.closest('[data-iconpick]');
    if (iconPick) {
      pickSideIcon(iconPick.dataset.iconpick);
      return;
    }

    const iconReset = event.target.closest('[data-iconreset]');
    if (iconReset) {
      const map = loadSideIcons();
      delete map[iconReset.dataset.iconreset];
      saveSideIcons(map);
      applySideIcons();
      openSideIconSheet();
      toast('已恢复默认图标', 1400);
      haptic();
      return;
    }

    if (event.target.closest('#sideIconResetAll')) {
      localStorage.removeItem(SIDE_ICON_KEY);
      applySideIcons();
      openSideIconSheet();
      toast('已全部恢复默认', 1500);
      haptic();
      return;
    }

    if (event.target.closest('#sideNameResetAll')) {
      localStorage.removeItem(SIDE_NAME_KEY);
      applySideNames();
      renderFilterBar();
      openSideIconSheet();
      toast('名字已全部恢复默认', 1500);
      haptic();
      return;
    }

    if (event.target.closest('#roomCreate')) {
      const nameBox = document.querySelector('#roomNewName');
      const name = (nameBox ? nameBox.value : '').trim().replace(/\s+/g, ' ').slice(0, 5);

      if (!name) { toast('先给聊天室起个名字', 1600); nameBox?.focus(); return; }

      const rooms = loadSideRooms();
      if (rooms.length >= 12) { toast('最多 12 个聊天室', 1700); return; }
      if (rooms.some((r) => r.name === name)) { toast('已经有同名聊天室了', 1600); return; }

      const id = `room-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      rooms.push({ id, name, createdAt: Date.now() });
      if (!saveSideRooms(rooms)) { toast('保存失败，换个名字再试', 1700); return; }

      state.roomDraftName = '';
      state.roomId = id;
      resetSideFilters();
      hideSheet();
      await refresh({ scroll: 'bottom' });
      toast(`已创建「${name}」，这里发的内容只有这个聊天室能看到`, 2400);
      haptic();
      return;
    }

    const roomDel = event.target.closest('[data-roomdel]');
    if (roomDel) {
      const id = roomDel.dataset.roomdel;
      // 第一次点先确认，避免误删房间名
      if (state.roomDelArm !== id) {
        state.roomDelArm = id;
        openRoomSheet();
        setTimeout(() => {
          if (state.roomDelArm === id) {
            state.roomDelArm = null;
            if (!sheetBody.hidden && document.querySelector('[data-roomdel]')) openRoomSheet();
          }
        }, 3000);
        return;
      }

      state.roomDelArm = null;
      const rooms = loadSideRooms().filter((r) => r.id !== id);
      saveSideRooms(rooms);

      // 房间里的内容不删，整体挪回主聊天室
      const allItems = await listItems();
      for (const item of allItems) {
        if (item.roomId === id) await updateItem(item.id, { roomId: null });
      }
      const allGroups = await listGroups();
      for (const group of allGroups) {
        if (group.roomId === id) await updateGroup(group.id, { roomId: null });
      }

      // 这个房间的关键词类别也一并回主聊天室，重名自动加序号，避免丢掉整理好的分类
      const allCats = await listKwCats();
      const homeNames = new Set(allCats.filter((c) => (c.roomId || null) === null).map((c) => c.name));
      for (const cat of allCats) {
        if ((cat.roomId || null) !== id) continue;
        let name = cat.name;
        let n = 2;
        while (homeNames.has(name)) { name = `${cat.name}${n}`; n += 1; }
        homeNames.add(name);
        await updateKwCat(cat.id, { roomId: null, name });
      }

      if (state.roomId === id) state.roomId = null;
      await refresh({ scroll: 'bottom' });
      openRoomSheet();
      toast('聊天室已删除，里面的内容已回到主聊天室', 2200);
      haptic();
      return;
    }

    const shareModeBtn = event.target.closest('[data-sharemode]');
    if (shareModeBtn) {
      const mode = shareModeBtn.dataset.sharemode === 'move' ? 'move' : 'copy';
      if (mode !== state.shareMode) {
        state.shareMode = mode;
        if (state.sheetGroupId) {
          const group = state.groups.find((g) => g.id === state.sheetGroupId);
          showShareSheet({
            title: group?.keywords?.[0] || '连接的影像',
            kind: 'group',
            count: group ? group.itemIds.length : 0,
          });
        } else {
          const item = state.items.find((i) => i.id === state.sheetItemId);
          const title = (item?.keywords && item.keywords[0]) || (item?.type === 'video' ? '这段视频' : item?.type === 'file' ? '这个文件' : '这张照片');
          showShareSheet({ title, kind: 'item' });
        }
        haptic();
      }
      return;
    }

    const shareTo = event.target.closest('[data-shareto]');
    if (shareTo) {
      const target = shareTo.dataset.shareto === 'home' ? null : shareTo.dataset.shareto;
      const moving = state.shareMode === 'move';
      if (shareTo.dataset.sharekind === 'group' && state.sheetGroupId) {
        await (moving ? moveGroupToRoom : copyGroupToRoom)(state.sheetGroupId, target);
      } else if (state.sheetItemId) {
        await (moving ? moveItemToRoom : copyItemToRoom)(state.sheetItemId, target);
      }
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

    if (event.target.closest('#lazyCoverBtn')) {
      const next = !lazyCoverOn();
      setLazyCover(next);
      haptic();
      openSettings();
      toast(next ? `已开启：超过 ${fmtBytes(LAZY_COVER_BYTES)} 的视频会先存好再补封面` : '已关闭：视频保存时就生成封面', 2600);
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
          const wasPrivate = state.space === 'private';
          if (wasPrivate && !(await activateSpace('normal'))) return;
          removePasscode();
          resetAttempts();
          toast(wasPrivate ? '密码锁已关闭，已返回正常模式' : '密码锁已关闭', 2000);
          openSettings();
        });
      }
      return;
    }

    if (event.target.closest('#privateBtn')) {
      if (state.space === 'private') {
        await exitPrivateMode();
        return;
      }
      if (!hasPasscode()) {
        openPasscodeSetup(() => enterPrivateMode());
        return;
      }
      openVerifyLock('进入私密模式前，先输入密码', () => enterPrivateMode());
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
  captureSideIconDefaults();
  applySideIcons();
  applySideNames();

  if (hasPasscode()) {
    state.locked = true;
    openLockScreen('unlock');
  }

  initComposer();
  bindEvents();
  applyMediaSize();
  updateSendBtn();

  try {
    const purged = await purgeExpiredTrash(TRASH_KEEP_DAYS);
    if (purged) console.info(`回收站已清理 ${purged} 项过期内容`);
  } catch (err) { /* 清理失败不影响使用 */ }

  // 回到上次离开时所在的聊天室
  restoreCurrentRoom();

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

  // 上次没补完的封面，空闲时接着补（一次两条，慢慢来）
  setTimeout(() => { backfillCovers(2); }, 4000);
}

boot();
