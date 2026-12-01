/* 极简 ZIP 打包：只做 STORE（不压缩）
   图片和视频本身已经是压缩格式，再 deflate 收益很小；
   不压缩也让实现保持零依赖、可流式分块计算校验值。
   单个包超过 4GB 时明确报错，避免生成损坏的 zip。 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crcUpdate(crc, bytes) {
  let c = crc;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  }
  return c;
}

function u16(value) {
  return [value & 0xFF, (value >>> 8) & 0xFF];
}

function u32(value) {
  return [value & 0xFF, (value >>> 8) & 0xFF, (value >>> 16) & 0xFF, (value >>> 24) & 0xFF];
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/* files: [{ name, blob }]，返回 zip Blob */
export async function buildZip(files, onProgress) {
  const encoder = new TextEncoder();
  const stamp = dosDateTime(new Date());
  const parts = [];
  const central = [];
  let offset = 0;

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const nameBytes = encoder.encode(file.name);
    if (nameBytes.length > 0xFFFF) throw new Error('文件名过长');
    if (offset > 0xFFFFFFFF) throw new Error('打包内容超过 4GB，请分批导出');

    let crc = 0xFFFFFFFF;
    let size = 0;
    const chunk = 2 * 1024 * 1024;
    for (let pos = 0; pos < file.blob.size; pos += chunk) {
      const bytes = new Uint8Array(await file.blob.slice(pos, pos + chunk).arrayBuffer());
      crc = crcUpdate(crc, bytes);
      size += bytes.length;
    }
    crc = (crc ^ 0xFFFFFFFF) >>> 0;

    if (offset + size + nameBytes.length + 30 > 0xFFFFFFFF) {
      throw new Error('打包内容超过 4GB，请分批导出');
    }

    const header = new Uint8Array([
      ...u32(0x04034B50), ...u16(20), ...u16(0x0800), ...u16(0),
      ...u16(stamp.time), ...u16(stamp.date),
      ...u32(crc), ...u32(size), ...u32(size),
      ...u16(nameBytes.length), ...u16(0),
    ]);
    parts.push(header, nameBytes, file.blob);

    central.push({ nameBytes, crc, size, offset });
    offset += header.length + nameBytes.length + size;

    if (onProgress) onProgress(i + 1, files.length, file.name);
  }

  const centralParts = [];
  let centralSize = 0;
  for (const entry of central) {
    const record = new Uint8Array([
      ...u32(0x02014B50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0),
      ...u16(stamp.time), ...u16(stamp.date),
      ...u32(entry.crc), ...u32(entry.size), ...u32(entry.size),
      ...u16(entry.nameBytes.length), ...u16(0), ...u16(0),
      ...u16(0), ...u16(0), ...u32(0), ...u32(entry.offset),
    ]);
    centralParts.push(record, entry.nameBytes);
    centralSize += record.length + entry.nameBytes.length;
  }

  if (offset + centralSize > 0xFFFFFFFF) throw new Error('打包内容超过 4GB，请分批导出');

  const eocd = new Uint8Array([
    ...u32(0x06054B50), ...u16(0), ...u16(0),
    ...u16(central.length), ...u16(central.length),
    ...u32(centralSize), ...u32(offset), ...u16(0),
  ]);

  return new Blob([...parts, ...centralParts, eocd], { type: 'application/zip' });
}
