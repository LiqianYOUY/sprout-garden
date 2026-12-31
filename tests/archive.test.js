import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32, deflateRawSync } from 'node:zlib';
import { readGardenArchive } from '../src/archive.js';

// A tiny ZIP writer for in-memory fixtures, using Node's own CRC and deflater.
function pack(files, { method = 8, flags = 0, declaredSize } = {}) {
  const locals = [], directory = [];
  let offset = 0;
  for (const [path, content] of files) {
    const name = Buffer.from(path), bytes = Buffer.from(content);
    const data = method === 8 ? deflateRawSync(bytes) : bytes;
    const fields = Buffer.alloc(12);
    fields.writeUInt32LE(crc32(bytes));
    fields.writeUInt32LE(data.length, 4);
    fields.writeUInt32LE(declaredSize ?? bytes.length, 8);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20);
    shared.writeUInt16LE(flags, 2);
    shared.writeUInt16LE(method, 4);
    fields.copy(shared, 10);
    shared.writeUInt16LE(name.length, 22);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50);
    shared.copy(header, 6);
    header.writeUInt32LE(offset, 42);
    directory.push(header, name);
    const descriptor = flags & 8 ? fields : Buffer.alloc(0);
    if (flags & 8) shared.fill(0, 10, 22);
    locals.push(Buffer.from('504b0304', 'hex'), shared, name, data, descriptor);
    offset += 30 + name.length + data.length + descriptor.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, index, end]);
}

const read = (files, options) => readGardenArchive(new Blob([pack(files, options)]));
const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
function fixture() {
  const photos = ['first', 'second'].map(label => ({
    caption: label, file: 'photos/' + label + '.png', mime_type: 'image/png',
    sha256: createHash('sha256').update(sample).digest('hex'),
  }));
  const record = { id: 'trial', note: '新叶', comparison: { photos } };
  const files = () => [
    ['record.json', JSON.stringify(record)],
    ['journal.md', 'companion text'],
    ['photos/second.png', sample],
    ['photos/first.png', sample],
  ];
  return { record, photos, files };
}

test('stored, deflated and streamed archives preserve manifest order, captions and original image bytes', async () => {
  for (const options of [{ method: 0 }, { method: 8 }, { method: 8, flags: 8 }]) {
    const { record, photos, files } = fixture();
    const imported = await read(files(), options);
    for (const item of photos) item.photo = 'data:image/png;base64,' + sample.toString('base64');
    assert.deepEqual(imported, record);
  }
  assert.deepEqual(await read([['record.json', '{"note":"test"}']]), { note: 'test' });
});

test('a ZIP with valid CRC still fails on a wrong photo digest, MIME mismatch, duplicate or missing references', async () => {
  const { photos, files } = fixture();
  await assert.rejects(read(files().slice(0, -1)), /缺失/);
  photos[0].sha256 = 'f'.repeat(64);
  await assert.rejects(read(files()), /校验值/);
  photos[0].mime_type = 'image/jpeg';
  await assert.rejects(read(files()), /格式/);
  photos[0].file = photos[1].file;
  await assert.rejects(read(files()), /重复/);
});

test('rejects unsafe paths, ambiguous manifests, unsupported ZIPs and corrupt compressed data', async () => {
  const record = ['record.json', '{}'];
  await assert.rejects(read([record, ['photos/../file.jpg', sample]]), /仅支持/);
  await assert.rejects(read([record, record]), /重名/);
  await assert.rejects(read([record], { method: 12 }), /普通 ZIP/);
  await assert.rejects(read([record], { flags: 1 }), /无密码/);
  const damaged = pack([record, ['journal.md', 'text']], { method: 0 });
  damaged[damaged.indexOf('text')] ^= 1;
  await assert.rejects(readGardenArchive(new Blob([damaged])), /校验失败/);
  await assert.rejects(readGardenArchive(new Blob([damaged.subarray(0, -2)])), /已损坏/);
});

test('enforces size limits before inflating, and aborts streams that expand beyond the declared size', async () => {
  const record = ['record.json', JSON.stringify({ note: 'a'.repeat(65536) })];
  await assert.rejects(read([record], { declaredSize: 1 }), /解压失败/);
  await assert.rejects(read([record], { declaredSize: 512 * 1024 }), /256 KiB/);
  await assert.rejects(read([record, ['photos/large.png', Buffer.alloc(2 * 1024 * 1024 + 1)]]), /单张照片/);
  const large = Array.from({ length: 4 }, (_, n) => ['photos/' + n + '.png', Buffer.alloc(2 * 1024 * 1024)]);
  await assert.rejects(read([record, ...large]), /总大小/);
});
