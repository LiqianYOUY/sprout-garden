import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, validateBackup } from '../src/core.js';
import { cleanGarden, equivalentGarden, readGarden, writeGarden } from '../src/github.js';

const token = ['github', 'pat', 'example'].join('_');
const repo = { private: true, full_name: 'LiqianYOUY/sprout-garden-data' };
const base = 'https://api.github.com/repos/' + repo.full_name;
const sha = 'a'.repeat(40);
const next = 'b'.repeat(40);
const bytes = data => Buffer.from(JSON.stringify(data, null, 2));
const file = data => ({
  type: 'file', sha, size: bytes(data).length,
  encoding: 'base64', content: bytes(data).toString('base64').replace(/.{60}/g, '$&\n'),
});

function mockGitHub(t, ...replies) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, ...options });
    const value = replies.shift();
    if (value instanceof Error) throw value;
    return value instanceof Response ? value : Response.json(value);
  });
  return calls;
}

function example() {
  const data = createInitialState();
  const plant = data.plants[0];
  plant.notes = '结果了 🍓';
  data.entries.push({
    id: 'entry', plantId: plant.id, date: '2025-07-01', createdAt: plant.createdAt, type: 'note',
    text: '长出新叶', sourceId: 'sample-import',
    comparison: ['2025-06-30', '2025-07-01'].map(date => ({
      date, caption: '新叶', description: '叶片', photo: 'data:image/jpeg;base64,/9j/',
    })),
  });
  data.entries.push({ id: 'memo', plantId: '', type: 'garden', text: '下雨', date: '2025-07-01', createdAt: plant.createdAt });
  return validateBackup(data);
}

test('read UTF-8 from main and write with the previous blob SHA, rechecking privacy', async t => {
  const state = example();
  state.plants[1].notes = '菜'.repeat(9000);
  const calls = mockGitHub(t, repo, file(state), repo, { content: { sha: next } });
  assert.deepEqual(await readGarden(token), { state, sha });
  assert.deepEqual(await writeGarden(token, state, sha), { sha: next });
  assert.deepEqual(calls.map(c => [c.method, c.url]), [
    ['GET', base], ['GET', base + '/contents/garden.json?ref=main'],
    ['GET', base], ['PUT', base + '/contents/garden.json'],
  ]);
  for (const call of calls) {
    assert.equal(call.cache, 'no-store');
    assert.equal(call.redirect, 'error');
    assert.equal(call.credentials, 'omit');
    assert.ok(call.signal instanceof AbortSignal);
    assert.equal(call.headers.Authorization, 'Bearer ' + token);
    assert.ok(!call.url.includes(token) && !call.body?.includes(token));
  }
  assert.equal(calls[1].headers.Accept, 'application/vnd.github.object+json');
  const submitted = JSON.parse(calls[3].body);
  assert.equal(submitted.branch, 'main');
  assert.equal(submitted.sha, sha);
  assert.deepEqual(Buffer.from(submitted.content, 'base64'), bytes(cleanGarden(state)));
});

test('legacy location fields stay out of GitHub without mutating local data or changing comparisons', async t => {
  const original = example();
  const legacy = structuredClone(original);
  legacy.settings.location = '旧位置';
  legacy.plants[0].location = '窗边';
  legacy.entries[0].city = '旧城市';
  const clean = cleanGarden(legacy);
  assert.ok(!('location' in clean.settings));
  assert.ok(clean.plants.every(p => !('location' in p)));
  assert.ok(clean.entries.every(e => !('city' in e)));
  assert.ok(equivalentGarden(legacy, clean));
  assert.ok(equivalentGarden(legacy, original));
  clean.entries[0].comparison[1].caption = '更改图注';
  assert.equal(legacy.entries[0].comparison[1].caption, '新叶');
  const calls = mockGitHub(t, repo, file(legacy), repo, { content: { sha: next } });
  assert.deepEqual(await readGarden(token), { state: original, sha });
  await writeGarden(token, legacy, sha);
  const sent = JSON.parse(Buffer.from(JSON.parse(calls[3].body).content, 'base64').toString('utf8'));
  assert.deepEqual(sent, cleanGarden(original));
  assert.equal(legacy.settings.location, '旧位置');
  assert.equal(legacy.plants[0].location, '窗边');
  assert.equal(legacy.entries[0].city, '旧城市');
});

test('network and body timeouts do not retry writes or leak sensitive information', async t => {
  const calls = mockGitHub(t, new Error(token), repo, new Response(token));
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  const timeout = err => err.code === 'TIMEOUT' && !err.message.includes(token);
  await assert.rejects(readGarden(token), timeout);
  await assert.rejects(writeGarden(token, example(), sha), timeout);
  assert.deepEqual(calls.map(c => c.method), ['GET', 'GET', 'PUT']);
});

test('large files use a raw blob pinned to the listed SHA and do not follow download links', async t => {
  const state = example();
  state.plants[0].photo = 'data:image/jpeg;base64,' + Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1024 * 1024),
  ]).toString('base64');
  const raw = bytes(state);
  const listing = { type: 'file', size: raw.length, sha, encoding: 'none', download_url: 'https://example.com' };
  const calls = mockGitHub(t, repo, listing, new Response(raw));
  const loaded = await readGarden(token);
  assert.equal(loaded.sha, sha);
  assert.ok(equivalentGarden(state, loaded.state));
  assert.equal(calls[2].url, base + '/git/blobs/' + sha);
  assert.equal(calls[2].headers.Accept, 'application/vnd.github.raw+json');
});

test('invalid credentials, missing SHA, malformed local data and wrong repositories fail before sending any data', async t => {
  const calls = mockGitHub(t, { ...repo, private: false }, { ...repo, full_name: 'unknown/data' }, { ...repo, private: 1 });
  const state = example();
  for (const value of ['', 'classic', token + '\nabc', null]) {
    await assert.rejects(readGarden(value), { code: 'AUTH' });
  }
  await assert.rejects(writeGarden(token, state), { code: 'CONFLICT' });
  await assert.rejects(writeGarden(token, { bad: true }, sha), { code: 'INVALID' });
  assert.equal(calls.length, 0);
  await assert.rejects(readGarden(token), { code: 'PRIVACY' });
  await assert.rejects(writeGarden(token, state, sha), { code: 'PRIVACY' });
  await assert.rejects(writeGarden(token, state, sha), { code: 'PRIVACY' });
  assert.deepEqual(calls.map(c => c.url), [base, base, base]);
});

test('conflicts never trigger an unconditional retry, and errors never include tokens or remote payloads', async t => {
  const calls = mockGitHub(t, repo, new Response(token, { status: 409 }), repo,
    new Response(token, { status: 422 }), new Response(token, { status: 401 }),
    new Error(token), repo, file({ ...example(), [token]: 1 }));
  const check = code => err => err.code === code && !err.message.includes(token) && !err.cause;
  await assert.rejects(writeGarden(token, example(), sha), check('CONFLICT'));
  await assert.rejects(writeGarden(token, example(), sha), check('CONFLICT'));
  await assert.rejects(readGarden(token), check('AUTH'));
  await assert.rejects(readGarden(token), check('NETWORK'));
  await assert.rejects(readGarden(token), check('INVALID'));
  assert.equal(calls.filter(c => c.method === 'PUT').length, 2);
});

test('rejects excessive sizes, invalid SHAs, malformed payloads and truncated data', async t => {
  const sample = file(example());
  const calls = mockGitHub(t,
    repo, { ...sample, size: 60 * 1024 * 1024 + 1 },
    repo, { ...sample, sha: '../../other', encoding: 'none' },
    repo, { ...sample, content: '???' },
    repo, { ...sample, size: sample.size + 1 });
  await assert.rejects(readGarden(token), { code: 'SIZE' });
  for (let i = 0; i < 3; i++) await assert.rejects(readGarden(token), { code: 'INVALID' });
  assert.equal(calls.length, 8);
});

test('garden comparison ignores browser IDs and creation timestamps, preserving plant links and actual differences', () => {
  const a = example();
  const b = example();
  b.entries[0].id = 'other-entry';
  b.entries[0].createdAt = b.plants[0].createdAt = '2025-11-01T00:00:00.000Z';
  assert.ok(equivalentGarden(a, b));
  for (const edit of [
    s => { s.plants[0].propagation = 'cutting'; },
    s => { s.plants[0].notes = ''; },
    s => { s.entries[0].plantId = s.plants[1].id; },
    s => { s.entries[0].comparison[1].photo = 'data:image/jpeg;base64,/9j/AA=='; },
    s => { s.entries[0].comparison[0].caption = '新图注'; },
    s => { s.entries[0].sourceId = 'different-import'; },
    s => { s.entries[1].text = '晴天'; },
    s => { s.settings.reminderTime = '05:00'; },
    s => { s.entries.pop(); },
  ]) {
    const updated = structuredClone(b);
    edit(updated);
    assert.equal(equivalentGarden(a, updated), false);
  }
});
