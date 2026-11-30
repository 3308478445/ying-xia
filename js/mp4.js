/* 本地读取 MP4 / MOV 的技术参数：时长、分辨率、帧率、码率、声道、采样率、编码。
   只读取文件头尾的少量字节来定位 moov，不会把整个视频读进内存，也不联网。
   解析失败时返回 null，调用方可以退回浏览器已有的时长与分辨率。 */

const HEAD_PROBE = 2 * 1024 * 1024;
const TAIL_PROBE = 8 * 1024 * 1024;

function fourcc(view, off) {
  return String.fromCharCode(
    view.getUint8(off),
    view.getUint8(off + 1),
    view.getUint8(off + 2),
    view.getUint8(off + 3),
  );
}

function readU64(view, off) {
  return view.getUint32(off) * 0x100000000 + view.getUint32(off + 4);
}

/* 只读 box 头，不要求整个 box 都在当前 buffer 里 */
function readHeader(view, off, end) {
  if (off + 8 > end) return null;
  let size = view.getUint32(off);
  let header = 8;
  if (size === 1) {
    if (off + 16 > end) return null;
    size = readU64(view, off + 8);
    header = 16;
  } else if (size === 0) {
    size = end - off;
  }
  if (size < header) return null;
  return { type: fourcc(view, off + 4), size, header, start: off, data: off + header, end: off + size };
}

function readBox(view, off, end) {
  const head = readHeader(view, off, end);
  if (!head) return null;
  if (head.end > end) return null;
  return head;
}

function children(view, start, end) {
  const out = [];
  let off = start;
  while (off + 8 <= end) {
    const box = readBox(view, off, end);
    if (!box) break;
    out.push(box);
    off = box.end;
  }
  return out;
}

function findBox(view, start, end, path) {
  let list = [{ data: start, end }];
  for (const want of path) {
    const next = [];
    for (const box of list) {
      for (const child of children(view, box.data, box.end)) {
        if (child.type === want) next.push(child);
      }
    }
    if (!next.length) return null;
    list = next;
  }
  return list[0];
}

function readTimescaleDuration(view, box) {
  const version = view.getUint8(box.data);
  let off = box.data + 4;
  if (version === 1) {
    off += 16;
    const timescale = view.getUint32(off);
    const duration = readU64(view, off + 4);
    return { timescale, duration };
  }
  const timescale = view.getUint32(off + 8);
  const duration = view.getUint32(off + 12);
  return { timescale, duration };
}

function readSampleTable(view, stbl) {
  const stsd = findBox(view, stbl.data, stbl.end, ['stsd']);
  const stts = findBox(view, stbl.data, stbl.end, ['stts']);
  const stsz = findBox(view, stbl.data, stbl.end, ['stsz']);

  let samples = 0;
  let ticks = 0;
  if (stts) {
    const count = Math.min(view.getUint32(stts.data + 4), 200000);
    for (let i = 0; i < count; i += 1) {
      const at = stts.data + 8 + i * 8;
      if (at + 8 > stts.end) break;
      const sampleCount = view.getUint32(at);
      const delta = view.getUint32(at + 4);
      samples += sampleCount;
      ticks += sampleCount * delta;
    }
  }

  let bytes = 0;
  let sampleCount = 0;
  if (stsz) {
    const fixed = view.getUint32(stsz.data + 4);
    sampleCount = view.getUint32(stsz.data + 8);
    if (fixed) {
      bytes = fixed * sampleCount;
    } else {
      const max = Math.min(sampleCount, Math.floor((stsz.end - (stsz.data + 12)) / 4));
      for (let i = 0; i < max; i += 1) {
        bytes += view.getUint32(stsz.data + 12 + i * 4);
      }
    }
  }

  return { stsd, samples, ticks, bytes, sampleCount };
}

function readLength(view, off, end) {
  let value = 0;
  let bytes = 0;
  while (off + bytes < end && bytes < 4) {
    const byte = view.getUint8(off + bytes);
    value = (value << 7) | (byte & 0x7f);
    bytes += 1;
    if (!(byte & 0x80)) break;
  }
  return { value, bytes };
}

function parseEsds(view, box) {
  let off = box.data + 4;
  const end = box.end;
  if (off >= end || view.getUint8(off) !== 0x03) return null;
  off += 1;
  const esLen = readLength(view, off, end);
  off += esLen.bytes;
  off += 2; // ES_ID
  if (off >= end) return null;
  const flags = view.getUint8(off);
  off += 1;
  if (flags & 0x80) off += 2;
  if (flags & 0x40) {
    if (off >= end) return null;
    const len = view.getUint8(off);
    off += 1 + len;
  }
  if (flags & 0x20) off += 2;
  if (off >= end || view.getUint8(off) !== 0x04) return null;

  off += 1;
  const dcLen = readLength(view, off, end);
  off += dcLen.bytes;
  if (off + 13 > end) return null;

  const oti = view.getUint8(off);
  off += 1; // objectTypeIndication
  off += 1; // streamType
  off += 3; // bufferSizeDB
  const maxBitrate = view.getUint32(off);
  off += 4;
  const avgBitrate = view.getUint32(off);
  off += 4;

  let channels = 0;
  let sampleRate = 0;
  let audioObjectType = 0;

  if (off < end && view.getUint8(off) === 0x05) {
    off += 1;
    const ascLen = readLength(view, off, end);
    off += ascLen.bytes;
    if (off + 2 <= end) {
      const bits = (view.getUint8(off) << 8) | view.getUint8(off + 1);
      audioObjectType = (bits >> 11) & 0x1f;
      const freqIndex = (bits >> 7) & 0x0f;
      channels = (bits >> 3) & 0x0f;
      const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
      if (freqIndex < rates.length) sampleRate = rates[freqIndex];
    }
  }

  return { oti, maxBitrate, avgBitrate, channels, sampleRate, audioObjectType };
}

function readSampleEntry(view, stsd, handler) {
  if (!stsd || stsd.data + 8 > stsd.end) return null;
  let off = stsd.data + 8;
  const result = {
    format: '',
    width: 0,
    height: 0,
    channels: 0,
    sampleRate: 0,
    esds: null,
  };

  while (off + 8 <= stsd.end) {
    const size = view.getUint32(off);
    if (size < 8 || off + size > stsd.end) break;
    const type = fourcc(view, off + 4);
    const dataStart = off + 8;
    const end = off + size;

    if (handler === 'vide' && dataStart + 78 <= end) {
      result.format = type;
      result.width = view.getUint16(dataStart + 24);
      result.height = view.getUint16(dataStart + 26);
    } else if (handler === 'soun' && dataStart + 28 <= end) {
      result.format = type;
      const version = view.getUint16(dataStart + 8);
      result.channels = view.getUint16(dataStart + 16);
      result.sampleRate = view.getUint32(dataStart + 24) / 65536;
      const childStart = dataStart + 28 + (version === 1 ? 16 : version === 2 ? 36 : 0);
      const esds = findBox(view, childStart, end, ['esds']);
      if (esds) result.esds = parseEsds(view, esds);
    }
    return result;
  }
  return result;
}

function videoCodecLabel(format) {
  const map = {
    avc1: 'H.264', avc3: 'H.264', hvc1: 'H.265 / HEVC', hev1: 'H.265 / HEVC',
    vp09: 'VP9', av01: 'AV1', mp4v: 'MPEG-4', apch: 'ProRes', apcn: 'ProRes',
  };
  return map[format] || format || '';
}

function audioCodecLabel(format) {
  const map = {
    mp4a: 'AAC', Opus: 'Opus', opus: 'Opus', 'ac-3': 'AC-3', 'ec-3': 'E-AC-3',
    alac: 'ALAC', mp3: 'MP3', samr: 'AMR',
  };
  return map[format] || format || '';
}

function parseMoov(buffer, fileSize) {
  const view = new DataView(buffer);
  const moov = readBox(view, 0, buffer.byteLength);
  if (!moov || moov.type !== 'moov') return null;

  const mvhd = findBox(view, moov.data, moov.end, ['mvhd']);
  if (!mvhd) return null;
  const movie = readTimescaleDuration(view, mvhd);
  const duration = movie.timescale ? movie.duration / movie.timescale : 0;
  if (!duration) return null;

  let video = null;
  let audio = null;

  for (const trak of children(view, moov.data, moov.end)) {
    if (trak.type !== 'trak') continue;

    const hdlr = findBox(view, trak.data, trak.end, ['mdia', 'hdlr']);
    if (!hdlr || hdlr.data + 12 > hdlr.end) continue;
    const handler = fourcc(view, hdlr.data + 8);

    const mdhd = findBox(view, trak.data, trak.end, ['mdia', 'mdhd']);
    const media = mdhd ? readTimescaleDuration(view, mdhd) : { timescale: 0, duration: 0 };

    const stbl = findBox(view, trak.data, trak.end, ['mdia', 'minf', 'stbl']);
    if (!stbl) continue;
    const table = readSampleTable(view, stbl);
    const entry = readSampleEntry(view, table.stsd, handler);

    if (handler === 'vide' && !video) {
      const seconds = media.timescale ? media.duration / media.timescale : duration;
      video = {
        format: entry ? entry.format : '',
        width: entry ? entry.width : 0,
        height: entry ? entry.height : 0,
        bytes: table.bytes,
        seconds,
        fps: seconds > 0 && table.samples ? table.samples / seconds : 0,
      };
    } else if (handler === 'soun' && !audio) {
      const esds = entry ? entry.esds : null;
      audio = {
        format: entry ? entry.format : '',
        channels: (esds && esds.channels) || (entry ? entry.channels : 0),
        sampleRate: (esds && esds.sampleRate) || (entry ? entry.sampleRate : 0),
        bytes: table.bytes,
        seconds: media.timescale ? media.duration / media.timescale : duration,
      };
    }
  }

  if (!video && !audio) return null;

  // Windows 属性里的码率按显示的整秒数计算；这里用同样口径，读数才对得上
  const bitrateSeconds = Math.max(0.5, Math.floor(duration));
  const videoBytes = video ? video.bytes : 0;
  const audioBytes = audio ? audio.bytes : 0;
  const trackBytes = videoBytes + audioBytes;
  const totalBytes = trackBytes > 0 ? trackBytes : fileSize;

  return {
    duration,
    width: video ? video.width : 0,
    height: video ? video.height : 0,
    fps: video ? Math.round(video.fps * 100) / 100 : 0,
    videoBitrate: videoBytes ? Math.round((videoBytes * 8) / bitrateSeconds) : 0,
    audioBitrate: audioBytes ? Math.round((audioBytes * 8) / bitrateSeconds) : 0,
    totalBitrate: totalBytes ? Math.round((totalBytes * 8) / bitrateSeconds) : 0,
    channels: audio ? audio.channels : 0,
    sampleRate: audio ? Math.round(audio.sampleRate) : 0,
    videoCodec: video ? videoCodecLabel(video.format) : '',
    audioCodec: audio ? audioCodecLabel(audio.format) : '',
    hasAudio: Boolean(audio),
  };
}

async function readExact(file, start, size) {
  if (start < 0 || size < 8 || start + size > file.size) return null;
  return file.slice(start, start + size).arrayBuffer();
}

async function loadMoov(file) {
  const size = file.size;
  if (size < 16) return null;

  const headLen = Math.min(size, HEAD_PROBE);
  const headBuffer = await file.slice(0, headLen).arrayBuffer();
  const headView = new DataView(headBuffer);

  let off = 0;
  while (off + 8 <= headLen) {
    const head = readHeader(headView, off, headLen);
    if (!head) break;
    if (head.type === 'moov') {
      return readExact(file, off, head.size);
    }
    if (off + head.size > headLen) break;
    off += head.size;
  }

  // moov 在文件末尾时，从尾部找 box 头
  const tailLen = Math.min(size, TAIL_PROBE);
  const tailBase = size - tailLen;
  const tailBuffer = await file.slice(tailBase, size).arrayBuffer();
  const tailView = new DataView(tailBuffer);
  const bytes = new Uint8Array(tailBuffer);

  for (let i = bytes.length - 8; i >= 4; i -= 1) {
    if (bytes[i] !== 0x6d || bytes[i + 1] !== 0x6f || bytes[i + 2] !== 0x6f || bytes[i + 3] !== 0x76) continue;
    const start = i - 4;
    const head = readHeader(tailView, start, tailLen);
    if (!head || head.type !== 'moov' || !head.size) continue;
    if (start + head.size > tailLen) continue;
    if (tailBase + start + head.size > size) continue;
    const firstChild = readBox(tailView, start + head.header, start + head.size);
    if (!firstChild || !['mvhd', 'trak', 'udta', 'meta', 'free', 'iods'].includes(firstChild.type)) continue;
    return readExact(file, tailBase + start, head.size);
  }

  return null;
}

export async function probeVideoFile(file) {
  const name = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  const looksMp4 = /video\/(mp4|quicktime|x-m4v)/.test(mime) || /\.(mp4|m4v|mov)$/.test(name);
  if (!looksMp4) return null;

  try {
    const buffer = await loadMoov(file);
    if (!buffer) return null;
    return parseMoov(buffer, file.size);
  } catch (err) {
    console.warn('MP4 参数读取失败', err);
    return null;
  }
}
