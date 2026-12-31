import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, today, validateBackup } from '../src/core.js';
import { buildJournalMerge, suggestPlant } from '../src/merge.js';

const examplePhoto = frame => 'data:image/jpeg;base64,' + Buffer.from('\xff\xd8\xff' + frame, 'latin1').toString('base64');

function journal() {
  return {
    id: 'journal-1', date: '2024-03-01', city: '测试花园', note: '准备多一个花盆',
    sowings: [
      { id: 'seed-a', name: '草莓', variety: '试验 A', seeds: 2 },
      { id: 'seed-b', name: '香葱', variety: '试验 B', seeds: 3 },
    ],
    total_seeds: 5,
    comparison: {
      id: 'growth', name: '青椒', note: '第一朵花开放', days_between_records: 2,
      photos: [
        { position: 'before', recorded: '2024-02-28', caption: '花苞', description: '开花前', photo: examplePhoto('a') },
        { position: 'after', recorded: '2024-03-01', caption: '开花', description: '花开后', photo: examplePhoto('b') },
      ],
    },
  };
}

test('a merge preserves prior entries, plant details and settings, including after backup round trip', () => {
  const state = createInitialState();
  const planned = state.plants.find(plant => plant.species === 'tomato');
  const existing = state.plants.find(plant => plant.species === 'pepper');
  Object.assign(existing, { status: 'growing', location: '窗边', stage: 'flowering', nextWater: '2024-04-06', plantedAt: '2024-02-01' });
  const berry = state.plants.find(plant => plant.species === 'strawberry');
  Object.assign(berry, { notes: '原备注', photo: examplePhoto('cover'), waterEvery: 3 });
  state.settings.location = '室内';
  state.entries.push({
    id: 'growth', plantId: existing.id, type: 'note', date: '2024-02-23',
    text: '先前记录', photo: examplePhoto('flower'), createdAt: existing.createdAt, height: 12, weight: null,
  });
  const old = structuredClone(state);
  const record = journal();
  const result = buildJournalMerge(state, record);
  assert.deepEqual(state, old);
  assert.equal(result.added, 4);
  assert.equal(result.skipped, 0);
  assert.equal(result.seedCount, 5);
  assert.equal(result.plantsAdded, 1);
  const restored = validateBackup(JSON.parse(JSON.stringify(result.state)));
  assert.deepEqual(restored, result.state);
  assert.deepEqual(restored.entries[0], old.entries[0]);
  assert.deepEqual(restored.settings, old.settings);
  assert.deepEqual(restored.plants.find(p => p.id === planned.id), planned);
  assert.deepEqual(restored.plants.find(p => p.id === existing.id), existing);
  assert.deepEqual(restored.plants.find(p => p.id === berry.id), {
    ...berry, status: 'growing', stage: 'seed', plantedAt: record.date, nextWater: today(),
  });
  const newEntries = restored.entries.slice(1);
  assert.ok(newEntries.every(entry => entry.date === record.date && !Object.hasOwn(entry, 'city')));
  assert.deepEqual(newEntries.filter(e => e.type === 'sow').map(e => [e.variety, e.seeds]), [['试验 A', 2], ['试验 B', 3]]);
  const garden = newEntries.find(e => e.type === 'garden');
  assert.equal(garden.text, record.note);
  assert.equal(garden.plantId, '');
  const comparison = newEntries.find(e => e.comparison);
  assert.equal(comparison.plantId, existing.id);
  assert.equal(comparison.text, record.comparison.note);
  assert.equal(comparison.photo, '');
  assert.deepEqual(comparison.comparison, record.comparison.photos.map(p => ({
    date: p.recorded, caption: p.caption, description: p.description, photo: p.photo,
  })));
});

test('sowing uses seeds for new and planned plants while keeping established plants unchanged', () => {
  const record = journal();
  record.sowings[0].name = '空心菜';
  const state = createInitialState();
  const plant = state.plants.find(p => p.species === 'kangkong');
  assert.equal(plant.propagation, 'cutting');
  for (const link of [plant.id, ':new']) {
    const result = buildJournalMerge(state, record, { 'seed-a': link }).state;
    const target = result.entries.find(e => e.sourceId === 'seed-a').plantId;
    const crop = result.plants.find(p => p.id === target);
    assert.equal(crop.status, 'growing');
    assert.equal(crop.propagation, 'seed');
  }
  plant.status = 'growing';
  const merged = buildJournalMerge(state, record).state;
  assert.deepEqual(merged.plants.find(p => p.id === plant.id), plant);
});

test('a comparison preserves a planned propagation choice or defaults by species for new plants', () => {
  const record = journal();
  record.comparison.name = '空心菜';
  const state = createInitialState();
  const plant = state.plants.find(p => p.species === 'kangkong');
  plant.propagation = 'seed';
  const selected = buildJournalMerge(state, record).state;
  assert.equal(selected.plants.find(p => p.id === plant.id).propagation, 'seed');
  const separate = buildJournalMerge(state, record, { growth: ':new' }).state;
  const id = separate.entries.find(e => e.sourceId === 'growth').plantId;
  assert.equal(separate.plants.find(p => p.id === id).propagation, 'cutting');
});

test('re-import after editing does not replace edits or duplicate plants, entries, or photos', () => {
  const state = buildJournalMerge(createInitialState(), journal()).state;
  const pepper = state.plants.find(p => p.species === 'pepper');
  assert.equal(pepper.plantedAt, '');
  assert.equal(pepper.stage, 'vegetative');
  const edit = state.entries.find(entry => entry.type === 'garden');
  edit.text = '用户更新的备注';
  const duplicate = buildJournalMerge(state, journal(), { 'seed-b': ':new' });
  assert.deepEqual(duplicate, { state, added: 0, skipped: 4, plantsAdded: 0, seedCount: 0 });
  const partial = { ...state, entries: state.entries.filter(e => e.sourceId !== 'seed-b') };
  const repaired = buildJournalMerge(partial, journal());
  assert.equal(repaired.skipped, 3);
  assert.equal(repaired.added, 1);
  assert.equal(repaired.plantsAdded, 0);
  assert.equal(repaired.seedCount, 3);
});

test('ambiguous matches default to a new plant and can be linked explicitly without altering it', () => {
  const record = journal();
  const item = record.comparison;
  const state = createInitialState();
  const template = state.plants.find(p => p.species === 'pepper');
  const first = { ...template, id: 'p1', name: '青椒一号', status: 'growing' };
  state.plants.push(first);
  assert.equal(suggestPlant(state, item), first.id);
  state.plants.push({ ...first, id: 'p2', name: '青椒二号' });
  assert.equal(suggestPlant(state, item), ':new');
  const { state: merged } = buildJournalMerge(state, record, { growth: 'p2' });
  assert.equal(merged.entries.find(e => e.comparison).plantId, 'p2');
  assert.deepEqual(merged.plants.find(p => p.id === first.id), first);
  assert.equal(merged.plants.find(p => p.id === template.id).status, 'planned');
  assert.throws(() => buildJournalMerge(state, record, { growth: 'removed' }));
});

test('invalid packages leave the garden untouched', () => {
  const state = createInitialState();
  const old = structuredClone(state);
  for (const change of [
    rec => { rec.total_seeds++; },
    rec => { rec.sowings[0].seeds = 1.5; },
    rec => { rec.sowings[1].seeds = 0; },
    rec => { rec.sowings[1].id = rec.id; },
    rec => { rec.id = '../evil'; },
    rec => { rec.comparison.photos[1].photo = 'https://example.com/image'; },
    rec => { rec.comparison.photos.reverse(); },
    rec => { rec.comparison.days_between_records++; },
    rec => { rec.comparison.photos[1].recorded = '2024-02-30'; },
    rec => { rec.date = '2024-02-29'; },
  ]) {
    const record = journal();
    change(record);
    assert.throws(() => buildJournalMerge(state, record));
    assert.deepEqual(state, old);
  }
});

test('backups reject malformed comparison pairs, orphan records and duplicate import IDs', () => {
  const { state } = buildJournalMerge(createInitialState(), journal());
  for (const change of [
    (comp, sow, garden) => { garden.plantId = comp.plantId; },
    (comp, sow) => { sow.sourceId = comp.sourceId; },
    (_, sow) => { sow.plantId = ''; },
    (_, sow) => { delete sow.seeds; },
    comp => { comp.comparison[0].photo = ''; },
    comp => { comp.comparison[0].date = comp.comparison[1].date; },
    comp => { comp.comparison[0].file = 'ignored'; },
    comp => { comp.comparison.pop(); },
  ]) {
    const data = structuredClone(state);
    change(data.entries.find(e => e.comparison), data.entries.find(e => e.type === 'sow'), data.entries.find(e => e.type === 'garden'));
    assert.throws(() => validateBackup(data));
  }
});
