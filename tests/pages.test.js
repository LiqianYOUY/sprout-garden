import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('garden pages have no obsolete storage notice, location controls or repeated care labels', async () => {
  const files = ['app.js', 'journal.js', 'catalog.js', 'entry-form.js'];
  for (const file of files) {
    const content = await readFile(new URL('../src/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(content, /记录只?保存在(此|当前)浏览器|种植位置|花园位置|检检查|name="location"|\.city\b/);
  }
});

test('the offline cache includes every local module and stylesheet used by the page', async () => {
  const read = name => readFile(new URL('../'+name,import.meta.url),'utf8');
  const html = await read('index.html');
  const worker = await read('sw.js');
  const queue = [...html.matchAll(/(?:src|href)="(\.\/src\/[^"]+)"/g)].map(m=>m[1]);
  const checked = new Set();
  while(queue.length) {
    const path = queue.pop();
    if(checked.has(path))continue;
    checked.add(path);
    assert.ok(worker.includes("'" + path + "'"), 'Missing from offline cache: '+path);
    const source = await read(path.split('?')[0]);
    for(const m of source.matchAll(/from ['"]\.\/([^'"]+)['"]/g))queue.push('./src/'+m[1]);
  }
  assert.ok([...checked].some(file=>file.includes('github.js')));
});
