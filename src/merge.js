import { catalog } from './catalog.js?v=4';
import { daysBetween, defaultPropagation, today, uid, validateBackup, validateId } from './core.js?v=4';

function crop(item) {
  const name = item?.name;
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || name.includes('\0')) {
    throw new Error('请检查记录中的植物名称');
  }
  const species = Object.keys(catalog).find(key => catalog[key].name === name.trim()) || 'custom';
  return { name: name.trim(), species };
}

/** Prefer a single active plant. If there are several candidates, let the user choose. */
export function suggestPlant(state, item) {
  const { name, species } = crop(item);
  const active = state.plants.filter(plant => plant.status === 'growing'
    && (plant.name === name || (species !== 'custom' && plant.species === species)));
  if (active.length) return active.length === 1 ? active[0].id : ':new';
  const planned = state.plants.filter(plant => plant.status === 'planned' && plant.name === name);
  return planned.length === 1 ? planned[0].id : ':new';
}

function comparisonPair(item, date) {
  const photos = item.photos;
  if (!Array.isArray(photos) || photos.length !== 2
      || photos[0]?.position !== 'before' || photos[1]?.position !== 'after') {
    throw new Error('请按先后顺序提供两张对比照片');
  }
  const days = daysBetween(photos[0].recorded, photos[1].recorded);
  if (days <= 0 || photos[1].recorded > date || days !== item.days_between_records) {
    throw new Error('请检查照片日期及间隔天数');
  }
  return photos.map(({ recorded, caption, description, photo }) => ({ date: recorded, caption, description, photo }));
}

/** One preview is one complete proposed state. No changes are made to the current garden. */
export function buildJournalMerge(state, record, links = {}) {
  if (!record || typeof record !== 'object' || !Array.isArray(record.sowings) || record.sowings.length > 500) {
    throw new Error('请检查记录包中的播种列表');
  }
  validateId(record.id, '记录包 ID');
  const { date, sowings, comparison, note = '' } = record;
  const now = today();
  daysBetween(date, now);
  if (typeof note !== 'string' || note.length > 10000) {
    throw new Error('请检查记录包中的备注');
  }
  const total = sowings.reduce((sum, item) => {
    if (!Number.isInteger(item?.seeds) || item.seeds < 1 || item.seeds > 1_000_000) {
      throw new Error('播种数量应为 1 至 1,000,000 之间的整数');
    }
    return sum + item.seeds;
  }, 0);
  if (record.total_seeds !== undefined && total !== record.total_seeds) throw new Error('播种数量合计不符');

  const plants = [...state.plants];
  const entries = [...state.entries];
  const imported = new Set(entries.map(entry => entry.sourceId));
  const incoming = new Set();
  const createdAt = new Date().toISOString();
  let seedCount = 0, skipped = 0;

  function linkPlant(item, isSowing) {
    const { name, species } = crop(item);
    const link = Object.hasOwn(links, item.id) ? links[item.id] : suggestPlant(state, item);
    const stage = isSowing ? 'seed' : 'vegetative';
    const plantedAt = isSowing ? date : '';
    const nextWater = date > now ? date : now;
    if (link === ':new') {
      const { category, waterEvery } = catalog[species];
      const propagation = isSowing ? 'seed' : defaultPropagation(species);
      const plant = { id: uid(), name, species, category, status: 'growing', propagation, stage, plantedAt, nextWater, waterEvery, createdAt };
      plants.push(plant);
      return plant.id;
    }
    const index = plants.findIndex(plant => plant.id === link);
    const plant = plants[index];
    if (!plant || plant.status === 'archived') throw new Error('请选择在种或待种的植物');
    if (plant.status === 'planned') {
      const propagation = isSowing ? 'seed' : plant.propagation;
      plants[index] = { ...plant, status: 'growing', propagation, stage, plantedAt: plant.plantedAt || plantedAt, nextWater: plant.nextWater || nextWater };
    }
    return link;
  }

  function append(item, fields) {
    const sourceId = validateId(item.id, '导入记录 ID');
    if (incoming.has(sourceId)) throw new Error('记录包中有重复的 ID');
    incoming.add(sourceId);
    if (imported.has(sourceId)) {
      skipped++;
      return;
    }
    const plantId = fields.type === 'garden' ? '' : linkPlant(item, fields.type === 'sow');
    entries.push({ id: uid(), plantId, sourceId, date, createdAt, ...fields });
    seedCount += fields.seeds ?? 0;
  }

  if (comparison != null) append(comparison, {
    type: 'note', text: comparison.note, comparison: comparisonPair(comparison, date),
  });
  for (const sowing of sowings) {
    append(sowing, { type: 'sow', variety: sowing.variety, seeds: sowing.seeds });
  }
  if (note.trim()) append(record, { type: 'garden', text: note });
  if (!incoming.size) throw new Error('记录包中没有可导入的日记');

  return {
    state: validateBackup({ ...state, plants, entries }),
    added: entries.length - state.entries.length,
    skipped,
    plantsAdded: plants.length - state.plants.length,
    seedCount,
  };
}
