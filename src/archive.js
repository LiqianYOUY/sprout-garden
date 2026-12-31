// Read a small garden ZIP entirely in memory. Only record.json and its referenced
// photos supply application data. Companion Markdown is never rendered or executed.
const MAX_TOTAL = 8 * 1024 * 1024;
const MAX_PHOTO = 2 * 1024 * 1024;
const MAX_TEXT = 256 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function check(valid, message = 'ZIP 文件不完整或已损坏。') {
  if (!valid) throw new Error(message);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = (value >>> 8) ^ crcTable[(value ^ byte) & 255];
  return (value ^ 0xffffffff) >>> 0;
}

// The ZIP directory contains exact sizes, even for streamed archives whose
// local headers defer those sizes until the data descriptor.
function directory(bytes) {
  const view = new DataView(bytes.buffer);
  const short = offset => view.getUint16(offset, true);
  const long = offset => view.getUint32(offset, true);
  let end = bytes.length - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && (long(end) !== 0x06054b50 || end + 22 + short(end + 20) !== bytes.length)) end--;
  check(end >= earliest);
  const count = short(end + 10);
  const start = long(end + 16);
  check(!long(end + 4) && short(end + 8) === count && count > 0 && count <= 32, '请选择单个种植记录包。');
  check(start + long(end + 12) === end);
  const entries = new Map();
  let cursor = start, total = 0;
  for (let i = 0; i < count; i++) {
    check(cursor + 46 <= end && long(cursor) === 0x02014b50 && short(cursor + 34) === 0);
    const flags = short(cursor + 8), method = short(cursor + 10);
    check((flags & ~0x080e) === 0 && [0, 8].includes(method), '请使用无密码的普通 ZIP 压缩包。');
    const checksum = long(cursor + 16), packed = long(cursor + 20), size = long(cursor + 24);
    const nameLength = short(cursor + 28), local = long(cursor + 42);
    const kind = long(cursor + 38) >>> 28;
    check(kind === 0 || kind === 8 || kind === 4, 'ZIP 中包含不支持的文件类型。');
    const nameStart = cursor + 46;
    cursor = nameStart + nameLength + short(cursor + 30) + short(cursor + 32);
    check(cursor <= end && nameLength > 0 && nameLength <= 512);
    const name = utf8.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const isPhoto = /^photos\/[^/\\:\x00-\x1f]+\.(?:jpe?g|png|webp)$/i.test(name);
    check(isPhoto || name === 'record.json' || name === 'journal.md' || (name === 'photos/' && size === 0),
      'ZIP 仅支持 record.json、journal.md 和 photos 文件夹内的照片。');
    check(!entries.has(name), 'ZIP 内有重名文件。');
    check(size <= (isPhoto ? MAX_PHOTO : MAX_TEXT), isPhoto ? '单张照片不能超过 2 MiB。' : '记录文件不能超过 256 KiB。');
    total += size;
    check(total <= MAX_TOTAL, '解压后的文件总大小不能超过 8 MiB。');

    check(local + 30 <= start && long(local) === 0x04034b50);
    check(short(local + 6) === flags && short(local + 8) === method && short(local + 26) === nameLength);
    const data = local + 30 + nameLength + short(local + 28);
    let finish = data + packed;
    check(finish <= start && utf8.decode(bytes.subarray(local + 30, local + 30 + nameLength)) === name);
    let fields = local + 14;
    if (flags & 8) {
      if (long(finish) === 0x08074b50) finish += 4;
      fields = finish;
      finish += 12;
      check(finish <= start);
    }
    check(long(fields) === checksum && long(fields + 4) === packed && long(fields + 8) === size);
    entries.set(name, { local, finish, method, checksum, size, bytes: bytes.subarray(data, data + packed) });
  }
  check(cursor === end);
  let boundary = 0;
  for (const entry of [...entries.values()].sort((a, b) => a.local - b.local)) {
    check(entry.local >= boundary);
    boundary = entry.finish;
  }
  return entries;
}

async function extract({ method, checksum, size, bytes }) {
  let output = bytes;
  if (method === 8) {
    let decoder;
    try { decoder = new DecompressionStream('deflate-raw'); }
    catch { throw new Error('当前浏览器不支持解压，请更新浏览器后重试。'); }
    output = new Uint8Array(size);
    let written = 0;
    const stream = new Blob([bytes]).stream().pipeThrough(decoder);
    try {
      await stream.pipeTo(new WritableStream({
        write(chunk) {
          check(written + chunk.length <= size);
          output.set(chunk, written);
          written += chunk.length;
        },
      }));
    } catch { throw new Error('ZIP 解压失败，请检查压缩包。'); }
    check(written === size);
  }
  check(output.length === size && crc32(output) === checksum, 'ZIP 文件校验失败。');
  return output;
}

async function imageData(item, bytes) {
  const extension = item.file.split('.').pop().toLowerCase();
  const mime = extension === 'jpg' ? 'image/jpeg' : 'image/' + extension;
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  const matches = {
    'image/jpeg': head.startsWith('\xff\xd8\xff'),
    'image/png': head.startsWith('\x89PNG\r\n\x1a\n'),
    'image/webp': head.startsWith('RIFF') && head.slice(8) === 'WEBP',
  };
  check(item.mime_type === mime && matches[mime], '照片格式与记录不符。');
  check(typeof item.sha256 === 'string' && /^[a-f\d]{64}$/i.test(item.sha256), '照片缺少有效的 SHA-256 校验值。');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  check(hex === item.sha256.toLowerCase(), '照片与记录中的校验值不符。');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return 'data:' + mime + ';base64,' + btoa(binary);
}

export async function readGardenArchive(file) {
  check(file.size <= MAX_TOTAL, 'ZIP 文件不能超过 8 MiB。');
  const entries = directory(new Uint8Array(await file.arrayBuffer()));
  check(entries.has('record.json'), 'ZIP 中缺少 record.json。');
  const json = await extract(entries.get('record.json'));
  let record;
  try { record = JSON.parse(utf8.decode(json)); }
  catch { throw new Error('record.json 格式错误。'); }
  check(record && typeof record === 'object' && !Array.isArray(record), '种植记录格式错误。');
  const images = new Map();
  if (record.comparison != null) {
    const photos = record.comparison.photos;
    check(Array.isArray(photos) && photos.length === 2, '生长对比需要两张照片。');
    for (const item of photos) {
      check(typeof item?.file === 'string' && item.file.startsWith('photos/') && !item.file.endsWith('/') &&
        entries.has(item.file) && !images.has(item.file), '对比照片缺失或重复。');
      images.set(item.file, item);
    }
  }
  for (const [name, entry] of entries) {
    if (name === 'record.json') continue;
    const item = images.get(name);
    check(item || name === 'journal.md' || name === 'photos/', 'ZIP 中有未关联的照片。');
    const data = await extract(entry);
    if (item) item.photo = await imageData(item, data);
  }
  return record;
}
