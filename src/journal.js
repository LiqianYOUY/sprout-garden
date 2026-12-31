import { esc, button, icon } from './ui.js';
import { entryTypes } from './catalog.js?v=3';
import { daysBetween } from './core.js?v=3';
import { suggestPlant } from './merge.js';

const shortDate = (date, year = false) => {
  const [y, m, d] = date.split('-');
  return (year ? y + '年' : '') + Number(m) + '月' + Number(d) + '日';
};
export const weightText = grams => grams >= 1000 ? (grams/1000).toFixed(2) + ' kg' : grams + ' g';

function picture(image, id, index, pair = false, year = false) {
  const label = shortDate(image.date, year);
  const img = `<img loading="lazy" src="${esc(image.photo)}" alt="${esc(image.description || image.caption || label + '照片')}">`;
  const frame = id ? button(img, 'view-photo', 'journal-image',
    `data-id="${esc(id)}" data-index="${index}" aria-label="查看${label}原图"`) : img;
  return `<figure>${frame}${pair ? `<figcaption><time datetime="${image.date}">${label}</time>${esc(image.caption)}</figcaption>` : ''}</figure>`;
}

function pictures(entry, preview = false) {
  const pair = entry.comparison;
  if (!pair && !entry.photo) return '';
  const year = pair && pair[0].date.slice(0,4) !== pair[1].date.slice(0,4);
  return `<div class="journal-photos ${pair ? 'paired' : 'single'}">${(pair || [entry])
    .map((image, i) => picture(image, preview ? '' : entry.id, i, !!pair, year)).join('')}</div>`;
}

export function photoDetail(entry, index) {
  const image = entry.comparison?.[index] || entry;
  const ext = image.photo.split(';',1)[0].split('/')[1].replace('jpeg','jpg');
  return `<div class="journal-original">
    <img src="${esc(image.photo)}" alt="${esc(image.description || image.caption || '日记照片')}">
    <div><strong>${shortDate(image.date, true)} ${esc(image.caption)}</strong>
    <a class="btn btn-outline" href="${esc(image.photo)}" download="garden-${image.date}.${ext}">${icon('download')} 保存照片</a></div>
    ${image.description ? `<p>${esc(image.description)}</p>` : ''}
  </div>`;
}

export function renderEntry(entry, plant, compact = false, grouped = false) {
  const { type, comparison, height, weight, variety, seeds } = entry;
  const name = plant?.name || '花园备注';
  const label = comparison ? '生长对比' : type === 'sow' ? `播种 ${seeds} 粒` : plant ? entryTypes[type] : '';
  const symbol = comparison ? 'camera' : ({garden:'book',sow:'sprout',water:'water',harvest:'harvest',feed:'sun'})[type] || 'leaf';
  const metrics = [
    comparison && `相隔 ${daysBetween(comparison[0].date,comparison[1].date)} 天`,
    height != null && `株高 ${height} cm`, weight != null && `采收 ${weightText(weight)}`,
  ].filter(Boolean);
  return `<article class="journal-entry ${compact ? 'condensed' : ''} ${comparison ? 'with-pair' : ''}">
    <header>
      <span class="entry-marker ${type}">${icon(symbol)}</span>
      <div><h3>${esc(name)}${label ? `<span>${esc(label)}</span>` : ''}</h3>
      ${!grouped ? `<a href="#journal/${entry.date}" data-action="open-day" data-date="${entry.date}">${shortDate(entry.date,true)}</a>` : ''}
      ${variety ? `<div class="variety">${esc(variety)}</div>` : ''}</div>
      ${metrics.length ? `<div class="journal-metrics">${metrics.map(m => `<span>${m}</span>`).join('')}</div>` : ''}
      ${button(icon('edit'),'edit-entry','icon-button',`data-id="${esc(entry.id)}" aria-label="编辑${esc(name + label)}"`)}
    </header>
    ${pictures(entry)}
    ${entry.text ? `<p>${esc(entry.text)}</p>` : ''}
  </article>`;
}

function daySection(date, entries, plants) {
  const city = [...new Set(entries.map(e => e.city).filter(Boolean))].map(esc).join(' · ');
  const weekday = new Date(date+'T12:00:00').getDay();
  const render = e => renderEntry(e, plants.get(e.plantId), false, true);
  const split = entries.length >= 3 && entries.length <= 5 && entries.filter(e=>e.comparison).length === 1;
  return `<section class="journal-day">
    <header><h2><a href="#journal/${date}">${shortDate(date,true)}</a></h2>
      <span>周${'日一二三四五六'[weekday]}</span>${city ? `<span>${icon('pin')}${city}</span>` : ''}
    </header>
    ${split ? `<div class="journal-split">${render(entries.find(e=>e.comparison))}<div>${entries.filter(e=>!e.comparison).map(render).join('')}</div></div>` : entries.map(render).join('')}
  </section>`;
}

export function journalContent(state, entries, filter, date) {
  const plants = new Map(state.plants.map(p=>[p.id,p]));
  const days = new Map();
  let count = 0, seeds = 0, photos = 0, harvest = 0;
  for(const e of entries) {
    if (date && date !== e.date) continue;
    if (filter !== 'all' && (filter === ':garden' ? e.type !== 'garden' : e.plantId !== filter)) continue;
    if (!days.has(e.date)) days.set(e.date, []);
    days.get(e.date).push(e);
    count++;
    seeds += e.seeds || 0;
    photos += e.comparison?.length || (e.photo ? 1 : 0);
    if (e.type === 'harvest') harvest += e.weight || 0;
  }
  const filtered = !!date || filter !== 'all';
  const options = [['all','全部植物和备注'],[':garden','花园备注'],...state.plants.map(p=>[p.id,p.name])];
  const stats = [['book',count,'条记录'],['sprout',seeds,'粒种子'],['camera',photos,'张照片'],['harvest',weightText(harvest),'采收量']];
  return `<div class="journal-view">
    <div class="page-heading">
      <div><div class="eyebrow">GROWTH JOURNAL</div><h1>生长日记</h1></div>
      <div class="heading-actions">
        ${button(icon('upload')+' 合并日记包','merge-journal','btn btn-outline')}
        ${button(icon('plus')+' 添加记录','new-entry','btn btn-primary')}
      </div>
    </div>
    <div class="journal-tools">
      <select id="journal-filter" aria-label="按植物筛选">${options.map(([id, label])=>`<option value="${esc(id)}" ${id===filter?'selected':''}>${esc(label)}</option>`).join('')}</select>
      <input id="journal-date" aria-label="按日期筛选" type="date" value="${esc(date)}">
      ${filtered ? button('查看全部','clear-filter','text-link') : ''}
    </div>
    ${count ? `<div class="journal-totals">${stats.map(([symbol,n,label])=>`<div>${icon(symbol)}<strong>${n}</strong><span>${label}</span></div>`).join('')}</div>
      ${[...days].map(([date, group])=>daySection(date, group, plants)).join('')}`
      : `<div class="empty-state">${icon('book')}<h3>${date ? shortDate(date,true) : ''}暂无记录</h3>
        <p>${!state.entries.length && date ? '记录保存在各自的浏览器里。换设备后，可在这里导入日记包。' : filtered ? '试试其他日期或植物。' : '可以记录播种、浇水、采收，或添加生长照片。'}</p>
        ${button('选择日记包（ZIP）','merge-journal','btn btn-outline')}</div>`}
  </div>`;
}

export function previewJournal(state, record, plan) {
  if (!plan.added) return `<p>这 ${plan.skipped} 条记录都已保存。</p><div class="dialog-actions">${button('关闭','close-dialog','btn btn-primary')}</div>`;
  const incoming = new Map(plan.state.entries.slice(state.entries.length).map(e=>[e.sourceId,e]));
  const choices = state.plants.filter(p=>p.status!=='archived');
  const rows = [record.comparison,...record.sowings].filter(item=>item && incoming.has(item.id)).map(item=>{
    const entry = incoming.get(item.id);
    const suggested = suggestPlant(state, item);
    const options = choices.map(p=>`<option value="${esc(p.id)}" ${p.id===suggested?'selected':''}>${esc(p.name)} · ${p.status==='planned'?'开始种植': '在种'}${p.location?' · '+esc(p.location):''}</option>`);
    return `<div class="merge-row">
      <div><strong>${esc(item.name)} · ${entry.comparison ? '生长对比' : '播种 '+entry.seeds+' 粒'}</strong>
        <div>${esc(entry.variety)}</div></div>
      <select aria-label="${esc(item.name)}关联档案" data-link="${esc(item.id)}">
        <option value=":new">新建档案</option>${options.join('')}
      </select>${pictures(entry,true)}
    </div>`;
  });
  return `<div id="merge-preview">
    <p>${shortDate(record.date,true)} · 新增 ${plan.added} 条${plan.skipped ? ' · 跳过 '+plan.skipped+' 条重复记录':''}</p>
    ${rows.join('')}
    ${incoming.has(record.id) ? `<div class="merge-row"><strong>花园备注</strong><p>${esc(incoming.get(record.id).text)}</p></div>` : ''}
    <p class="merge-help">保留现有记录，合并前自动备份。</p>
    <p class="form-error" role="alert"></p>
    <div class="dialog-actions">${button('取消','close-dialog','btn btn-outline')}${button('确认合并','confirm-merge','btn btn-primary')}</div>
  </div>`;
}
