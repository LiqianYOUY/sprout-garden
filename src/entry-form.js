import { daysBetween, today, uid } from './core.js?v=4';
import { entryTypes, stages } from './catalog.js?v=4';
import { esc, icon, button } from './ui.js?v=4';

function option(value, label, selected) {
  return `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
}

function pictureSlot(index, image, date) {
  const title = index ? '后拍的照片' : '先拍的照片';
  return `<section class="photo-slot">
    <label class="photo-upload">
      <input type="file" accept="image/jpeg,image/png,image/webp" name="photo${index}">
      <span class="picture-preview">${icon('camera')}${image.photo ? `<img src="${esc(image.photo)}" alt="已选照片">` : ''}</span>
      <strong>${title}</strong>
    </label>
    ${button('移除照片', 'remove-entry-photo', 'mini-text', `${image.photo ? '' : 'hidden'} aria-label="移除${title}"`)}
    <div data-show="pair">
      <label>${index ? '后拍' : '先拍'}日期<input type="date" name="date${index}" value="${esc(image.date ?? date)}" max="${today()}" required></label>
      <label>图注<input name="caption${index}" maxlength="160" value="${esc(image.caption)}" placeholder="例如，长出第一片新叶"></label>
    </div>
  </section>`;
}

export function buildEntryForm(plants, e) {
  const pair = e.comparison;
  const choices = plants.map(p => option(
    p.id, p.name + ({ planned:'（待种）', archived:'（已归档）' }[p.status] ?? ''), e.plantId
  ));
  // Keep original structured records intact when only editing captions or notes.
  const keepType = e.id && (pair || e.type === 'sow' || e.type === 'garden');
  const types = Object.entries(entryTypes)
    .filter(([type]) => (!keepType || type === e.type) && (plants.length || type === 'garden'))
    .map(([type, label]) => option(type, label, e.type));
  return `<form id="entry-form" data-id="${esc(e.id)}">
    <div class="form-row">
      <label>记录类型<select name="type">${types.join('')}</select></label>
      <label>记录日期<input type="date" name="date" value="${esc(e.date)}" max="${today()}" required></label>
    </div>
    <label data-show="plant">选择植物<select name="plantId" required>${choices.join('')}</select></label>
    <div class="form-row" data-show="sow">
      <label>品种<input name="variety" maxlength="160" value="${esc(e.variety)}" placeholder="可不填"></label>
      <label>播种数量（粒）<input type="number" name="seeds" inputmode="numeric" min="1" max="1000000" step="1" value="${esc(e.seeds)}" required></label>
    </div>
    <label data-show="stage">更新生长阶段<select name="stage" required>
      <option value="">选择阶段</option>${Object.entries(stages).map(([value, name]) => option(value, name)).join('')}
    </select></label>
    <label>记录内容<textarea name="text" rows="3" maxlength="10000">${esc(e.text)}</textarea></label>
    <div class="form-row" data-show="plant">
      <label>株高（cm）<input name="height" type="number" min="0" max="100000" step="any" value="${esc(e.height)}" placeholder="可不填"></label>
      <label data-show="harvest">本次采收（g）<input name="weight" type="number" min="0" max="1000000000" step="any" value="${esc(e.weight)}" placeholder="可不填"></label>
    </div>
    <div data-show="plant">
      <label class="check-label" data-show="note"><input type="checkbox" name="pair"${pair ? ' checked disabled' : ''}>前后照片对比</label>
      <div class="entry-pictures">
        ${pictureSlot(0, pair?.[0] ?? { photo: e.photo }, '')}
        ${pictureSlot(1, pair?.[1] ?? {}, e.date)}
      </div>
    </div>
    <p class="form-error" role="alert"></p>
    <div class="dialog-actions">${button('取消', 'close-dialog', 'btn btn-outline')}<button class="btn btn-primary" type="submit">保存记录</button></div>
  </form>`;
}

export function syncFields(form) {
  const fields = form.elements;
  const type = fields.type.value;
  const pair = fields.pair.checked && (type === 'note' || fields.pair.disabled);
  const visible = {
    plant: type !== 'garden', sow: type === 'sow', note: type === 'note',
    stage: type === 'stage' && !form.dataset.id, harvest: type === 'harvest', pair,
  };
  for (const group of form.querySelectorAll('[data-show]')) group.hidden = !visible[group.dataset.show];
  const [before, after] = form.querySelectorAll('.photo-slot');
  after.hidden = !pair;
  before.querySelector('strong').textContent = pair ? '先拍的照片' : '添加照片';
  before.querySelector('button').setAttribute('aria-label', pair ? '移除先拍的照片' : '移除照片');
  for (const field of form.querySelectorAll('input, select, textarea')) {
    if (field !== fields.pair) field.disabled = Boolean(field.closest('[hidden]'));
  }
}

export async function changePicture(input, compressPhoto) {
  const file = input.files[0];
  if (!file) return;
  const form = input.form;
  const slot = input.closest('.photo-slot');
  const error = form.querySelector('.form-error');
  const dialog = form.closest('dialog');
  const current = () => form.isConnected && (!dialog || dialog.open) && input.files[0] === file;
  slot.setAttribute('aria-busy', 'true');
  error.textContent = '';
  try {
    const photo = await compressPhoto(file);
    if (!current()) return;
    const image = slot.querySelector('img') ?? document.createElement('img');
    image.alt = '已选照片';
    image.src = photo;
    slot.querySelector('.picture-preview').append(image);
    slot.querySelector('button').hidden = false;
  } catch {
    if (current()) {
      error.textContent = '无法读取照片，请选择 20 MB 以内的 JPG、PNG 或 WebP 文件。';
      input.value = '';
    }
  } finally {
    if (!input.files.length || input.files[0] === file) slot.removeAttribute('aria-busy');
  }
}

export function entryFromForm(form, old) {
  if (form.querySelector('[aria-busy=true]')) throw new Error('照片处理中，请稍候。');
  const f = form.elements;
  const type = f.type.value;
  const date = f.date.value;
  if (!date || daysBetween(date, today()) < 0) throw new Error('请选择今天或之前的记录日期。');
  const entry = {
    ...old, id: old?.id ?? uid(), createdAt: old?.createdAt ?? new Date().toISOString(),
    type, date, plantId: type === 'garden' ? '' : f.plantId.value,
    text: f.text.value.trim(), photo: old?.photo ?? '', height: old?.height ?? null, weight: old?.weight ?? null,
  };
  if (type === 'garden') {
    if (!entry.text) throw new Error('请填写花园备注。');
    return entry;
  }
  if (!entry.plantId) throw new Error('请选择植物。');
  if (type === 'sow') {
    entry.variety = f.variety.value.trim();
    entry.seeds = Number(f.seeds.value);
    if (!Number.isInteger(entry.seeds) || entry.seeds < 1 || entry.seeds > 1000000) {
      throw new Error('播种数量应为 1 至 1,000,000 之间的整数。');
    }
  }
  if (type === 'stage' && !old) {
    const stage = stages[f.stage.value];
    if (!stage) throw new Error('请选择生长阶段。');
    entry.text = [`生长阶段更新为${stage}`, entry.text].filter(Boolean).join('\n');
  }
  entry.height = f.height.value === '' ? null : Number(f.height.value);
  if (type === 'harvest') entry.weight = f.weight.value === '' ? null : Number(f.weight.value);
  const slots = [...form.querySelectorAll('.photo-slot')];
  const photos = slots.map(slot => slot.querySelector('img')?.getAttribute('src') ?? '');
  if (old?.comparison || (type === 'note' && f.pair.checked)) {
    if (!photos[0] || !photos[1]) throw new Error('对比需要两张照片。');
    if (!f.date0.value || !f.date1.value || daysBetween(f.date0.value, f.date1.value) <= 0 || f.date1.value > date) {
      throw new Error('请按先后顺序填写两个拍摄日期，最晚为记录当天。');
    }
    entry.photo = '';
    entry.comparison = photos.map((photo, i) => {
      const previous = old?.comparison?.[i];
      return {
        date: f[`date${i}`].value, caption: f[`caption${i}`].value.trim(), photo,
        description: previous?.photo === photo ? previous.description : '',
      };
    });
  } else {
    entry.photo = photos[0];
  }
  if (type === 'note' && !entry.text && !entry.photo && !entry.comparison && entry.height === null) {
    throw new Error('请填写文字、株高或添加照片。');
  }
  return entry;
}
