import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journalContent, previewJournal } from '../src/journal.js';
import { buildJournalMerge } from '../src/merge.js';
import { createInitialState } from '../src/core.js';

const date = '2025-01-04';
const image = 'data:image/jpeg;base64,/9j/';
const record = {
  id: 'one', date, city: '园圃', note: '降雨 <停止>',
  sowings: [{ id: 'berry', name: '草莓', seeds: 3, variety: 'A & B' }],
  comparison: {
    id: 'buds', name: '青椒', note: '开花', days_between_records: 5,
    photos: [
      { position: 'before', recorded: '2024-12-30', photo: image, caption: '花苞' },
      { position: 'after', recorded: date, photo: image, caption: '花瓣' },
    ]
  },
};

test('both photos belong to the observation day, with separate dates and a computed interval', () => {
  const { state } = buildJournalMerge(createInitialState(), record);
  const html = journalContent(state, state.entries, 'all', date);
  assert.equal(html.match(/<figure>/g).length, 2);
  assert.match(html, /2024年12月30日/);
  assert.match(html, /相隔 5 天/);
  assert.match(html, /播种 3 粒/);
  assert.match(html, /A &amp; B/);
  assert.match(html, /降雨 &lt;停止&gt;/);
  assert.doesNotMatch(journalContent(state, state.entries, 'all', '2024-12-30'), /<figure>/);
});

test('plant-specific and garden-wide notes filter independently and duplicate packages are read-only', () => {
  const base = createInitialState();
  const plan = buildJournalMerge(base, record);
  const { state } = plan;
  assert.match(previewJournal(base, record, plan), /确认合并/);
  assert.doesNotMatch(previewJournal(state, record, buildJournalMerge(state, record)), /确认合并/);
  const garden = journalContent(state, state.entries, ':garden', '');
  assert.match(garden, /降雨/);
  assert.doesNotMatch(garden, /播种 3 粒|<figure>/);
  const plant = journalContent(state, state.entries, state.plants[0].id, date);
  assert.match(plant, /播种 3 粒/);
  assert.doesNotMatch(plant, /降雨|<figure>/);
});

test('journal summaries omit empty totals and keep one import button without exposing location', () => {
  const base = createInitialState();
  base.plants[0].location = '二楼窗台';
  const empty = journalContent(base, [], 'all', '');
  assert.equal(empty.match(/data-action="merge-journal"/g).length, 1);
  assert.doesNotMatch(empty, /journal-totals/);
  const plan = buildJournalMerge(base, record);
  const { state } = plan;
  state.entries[0].city = record.city; // Older backups include a city on each entry.
  const html = journalContent(state, state.entries, 'all', date);
  assert.match(html, /3 条记录 · 播种 3 粒 · 2 张照片/);
  assert.doesNotMatch(html, /采收 0 g|园圃/);
  assert.doesNotMatch(previewJournal(base, record, plan), /二楼窗台/);
  assert.equal(state.plants[0].location, '二楼窗台');
  assert.equal(state.entries[0].city, record.city);
});

test('only hides exact automated care notes, preserving custom text and harvest totals', () => {
  const state = createInitialState();
  const plantId = state.plants[0].id;
  state.entries = [
    { type: 'water', text: '完成浇水' },
    { type: 'feed', text: '完成施肥' },
    { type: 'water', text: '完成浇水，盆底有水流出' },
    { type: 'note', text: '完成施肥' },
    { type: 'harvest', text: '', weight: 80 },
  ].map((entry, i) => ({ ...entry, id: 'item-' + i, date, plantId }));
  const html = journalContent(state, state.entries, 'all', '');
  assert.doesNotMatch(html, /<p>完成浇水<\/p>/);
  assert.match(html, /<p>完成浇水，盆底有水流出<\/p>/);
  assert.equal(html.match(/<p>完成施肥<\/p>/g).length, 1);
  assert.match(html, /5 条记录 · 采收 80 g/);
  assert.equal(state.entries[0].text, '完成浇水');
});
