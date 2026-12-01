/* 媒体处理：读取尺寸、时长，并在本地生成缩略图。
   缩略图只用于列表展示，原文件会原样存进 IndexedDB。 */

const MAX_THUMB_EDGE = 900;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片读取失败'));
    img.src = url;
  });
}

function waitEvent(el, name, timeout = 8000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeEventListener(name, onOk);
      el.removeEventListener('error', onErr);
      fn(arg);
    };
    const onOk = () => finish(resolve);
    const onErr = () => finish(reject, new Error('媒体读取失败'));
    const timer = setTimeout(() => finish(reject, new Error('读取超时')), timeout);
    el.addEventListener(name, onOk, { once: true });
    el.addEventListener('error', onErr, { once: true });
  });
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => resolve(blob || null), 'image/jpeg', 0.78);
    } else {
      resolve(null);
    }
  });
}

function scaleOf(width, height) {
  const edge = Math.max(width, height) || 1;
  return Math.min(1, MAX_THUMB_EDGE / edge);
}

async function drawThumb(source, width, height) {
  if (!width || !height) throw new Error('尺寸无效');
  const scale = scaleOf(width, height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.fillStyle = '#0E1512';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  const blob = await canvasToBlob(canvas);
  if (!blob) throw new Error('缩略图生成失败');
  return blob;
}

/* 把视频当前停留的这一帧截成封面 */
export async function thumbFromVideo(video) {
  const width = video.videoWidth || 0;
  const height = video.videoHeight || 0;
  if (!width || !height) throw new Error('这一帧还没准备好');
  if (video.readyState < 2) throw new Error('这一帧还没准备好');
  return drawThumb(video, width, height);
}

/* 从相册选一张图片当封面，返回缩略图与尺寸 */
export async function thumbFromImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const thumb = await drawThumb(img, width, height);
    return { thumb, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function analyzeImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    let thumb = null;
    try {
      thumb = await drawThumb(img, width, height);
    } catch (err) {
      thumb = null; // 缩略图失败不影响原图保存
    }
    return { width, height, duration: 0, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function resolveDuration(video) {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;

  // 部分 WebM（例如屏幕录制、MediaRecorder 生成的文件）一开始 duration 为 Infinity，
  // 可以用 seekable 或强制 seek 到末尾让浏览器算出真实时长。
  try {
    if (video.seekable && video.seekable.length) {
      const end = video.seekable.end(video.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) return end;
    }
  } catch (err) { /* 忽略 */ }

  let forced = false;
  try {
    video.currentTime = 24 * 60 * 60;
    forced = true;
    await waitEvent(video, 'durationchange', 3000);
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (Number.isFinite(video.duration) && video.duration > 0) {
      const duration = video.duration;
      // 把播放头移回开头，避免这次强制 seek 的 seeked 事件
      // 被后面的“取中间帧”误当成已完成
      try {
        video.currentTime = 0;
        await waitEvent(video, 'seeked', 5000);
      } catch (err) { /* 忽略 */ }
      return duration;
    }
  } catch (err) { /* 忽略 */ }

  if (forced) {
    try {
      video.currentTime = 0;
      await waitEvent(video, 'seeked', 5000);
    } catch (err) { /* 忽略 */ }
  }

  return 0;
}

export async function analyzeVideo(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.src = url;

  const info = { width: 0, height: 0, duration: 0, thumb: null };

  try {
    await waitEvent(video, 'loadedmetadata', 20000);
    info.width = video.videoWidth || 0;
    info.height = video.videoHeight || 0;
    info.duration = await resolveDuration(video);

    // 视频封面：取总时长正中间的一帧
    try {
      if (video.readyState < 2) {
        await waitEvent(video, 'loadeddata', 12000);
      }
      if (info.duration > 0.3) {
        video.currentTime = info.duration / 2;
        await waitEvent(video, 'seeked', 25000);
      }
      info.thumb = await drawThumb(video, info.width, info.height);
    } catch (err) {
      // 中间帧 seek 失败（超大视频 / 特殊编码）时退回第一帧，
      // 至少保证列表里有封面
      try {
        video.currentTime = 0;
        await waitEvent(video, 'seeked', 5000);
        info.thumb = await drawThumb(video, info.width, info.height);
      } catch (fallbackError) {
        info.thumb = null;
      }
    }

    return info;
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch (err) { /* 忽略 */ }
    URL.revokeObjectURL(url);
  }
}

export function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  const gb = mb / 1024;
  return `${gb < 10 ? gb.toFixed(2) : gb.toFixed(1)} GB`;
}

export function fmtDur(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(ss).padStart(2, '0')}`;
}
