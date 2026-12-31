import {
  uid,
  today,
  createInitialState,
  defaultPropagation,
  addDays,
  daysBetween,
  getTasks,
  completeTask,
  validateBackup,
  calendarICS,
} from './core.js?v=4';
import { loadState, saveState, loadImportBackup } from './storage.js?v=4';
import { cleanGarden, equivalentGarden, readGarden, writeGarden } from './github.js?v=4';
import { esc, icon, button } from './ui.js?v=4';
import { readGardenArchive } from './archive.js';
import { buildJournalMerge } from './merge.js?v=4';
import { journalContent, previewJournal, photoDetail } from './journal.js?v=4';
import { buildEntryForm, entryFromForm, syncFields, changePicture } from './entry-form.js?v=4';
import { catalog, stages, categories } from './catalog.js?v=4';

const $ = (s, root = document) => root.querySelector(s);
const art = (p) => p.photo || `./assets/${catalog[p.species] ? p.species : 'custom'}.svg`;
const profile = (p) => catalog[p.species] || catalog.custom;
let state,
  busy = false,
  ready = false,
  view = 'home',
  gardenFilter = 'all',
  search = '',
  journalFilter = 'all',
  careFilter = 'today';
let journalDate = '',
  dialogPhoto = '',
  toastTimer,
  notificationKey = '',
  lastDate = today();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('sprout-garden') : null;
const nav = [
  ['home', 'home', '花园概览', '概览'],
  ['garden', 'leaf', '我的植物', '植物'],
  ['journal', 'book', '生长日记', '日记'],
  ['care', 'calendar', '养护日历', '养护'],
  ['library', 'grid', '种植指南', '指南'],
];
const viewTitles = {
  home: '花园概览',
  garden: '我的植物',
  journal: '生长日记',
  care: '养护日历',
  library: '种植指南',
  settings: '花园设置',
};

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 4000);
}
function go(page) {
  if (location.hash.slice(1) === page) {
    readRoute();
    render();
  } else location.hash = page;
}
function readRoute() {
  const [page, date] = location.hash.slice(1).split('/');
  view = Object.hasOwn(viewTitles, page) ? page : 'home';
  journalDate = '';
  if (view === 'journal' && date) {
    try {
      daysBetween(date, today());
      journalDate = date;
    } catch {
      /* Use the full journal. */
    }
  }
}
function dateText(date) {
  return new Date(date + 'T12:00:00').toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
}
const propagationLabels = { seed: '种子', cutting: '扦插' };
const media = { pot: '盆栽', ground: '地栽', water: '水培' };
const plantStage = (p) =>
  p.status === 'planned' ? '待种' : p.status === 'archived' ? '已归档' : stages[p.stage];
const addPlant = () => button(icon('plus') + ' 添加植物', 'add-plant', 'btn btn-primary');

function heading(title, actions = '') {
  return `<div class="page-heading"><h1>${title}</h1>${actions && `<div class="heading-actions">${actions}</div>`}</div>`;
}

function render() {
  if (!ready) return;
  const due = getTasks(state);
  const pages = {
    home: homePage,
    garden: gardenPage,
    journal: journalPage,
    care: carePage,
    library: libraryPage,
    settings: settingsPage,
  };
  const links = (mobile = false) =>
    nav
      .map(
        ([id, ic, label, short]) =>
          `<a href="#${id}" class="nav-link ${view === id ? 'active' : ''}" ${view === id ? 'aria-current="page"' : ''}>
      ${icon(ic)}<span>${mobile ? short : label}</span>
      ${id === 'care' && due.length && view !== 'home' && view !== 'care' ? `<span class="nav-count">${due.length}</span>` : ''}
    </a>`,
      )
      .join('');
  const name = esc(state.settings.gardenName);
  $('#app').innerHTML = `<a class="skip-link" href="#content">跳到内容</a>
    <aside class="sidebar">
      <a class="brand" href="#home"><span class="brand-mark">${icon('sprout')}</span>${name}</a>
      <nav aria-label="主导航">${links()}</nav>
      <a href="#settings" class="nav-link sidebar-bottom ${view === 'settings' ? 'active' : ''}">${icon('settings')} 花园设置</a>
    </aside>
    <div class="workspace">
      <header class="topbar"><a href="#home" class="mobile-brand">${icon('sprout')} ${name}</a>
        <a class="icon-button" href="#settings" aria-label="花园设置">${icon('settings')}</a>
      </header>
      <main id="content" tabindex="-1" data-view="${view}">
        ${syncBanner()}
        ${pages[view]()}
      </main>
    </div>
    <nav class="mobile-nav" aria-label="手机导航">${links(true)}</nav>`;
  document.title = `${viewTitles[view]} · ${state.settings.gardenName}`;
}

function daySummary(entries) {
  const photos = entries.reduce((n, e) => n + (e.comparison?.length || (e.photo ? 1 : 0)), 0);
  const seeds = entries.reduce((n, e) => n + (e.seeds || 0), 0);
  const names = [
    ...new Set(entries.map((e) => state.plants.find((p) => p.id === e.plantId)?.name).filter(Boolean)),
  ];
  const date = entries[0].date;
  const dateLabel = date.slice(0, 4) === today().slice(0, 4) ? dateText(date) : date;
  const parts = [
    seeds && '播种 ' + seeds + ' 粒',
    photos && photos + ' 张照片',
    entries.length + ' 条记录',
  ].filter(Boolean);
  const thumb = entries.find((e) => e.comparison || e.photo);
  const cover = thumb?.comparison?.[1].photo || thumb?.photo;
  return `<a class="day-link" href="#journal/${date}" data-action="open-day" data-date="${date}">
    ${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : `<span class="day-icon">${icon('book')}</span>`}
    <time datetime="${date}">${dateLabel}</time>
    <span class="day-text"><strong>${esc(names.join('、') || '花园备注')}</strong><span>${parts.join(' · ')}</span></span>
    ${icon('arrow')}</a>`;
}

function homePage() {
  const growing = state.plants.filter((p) => p.status === 'growing');
  const plants = growing.length ? growing : state.plants.filter((p) => p.status === 'planned');
  const tasks = getTasks(state);
  const latest = new Map();
  for (const e of sortedEntries()) {
    if (!latest.has(e.date)) {
      if (latest.size === 3) break;
      latest.set(e.date, []);
    }
    latest.get(e.date).push(e);
  }
  const date = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  const header = tasks.length ? `今天有 ${tasks.length} 项养护` : '今天暂无待办';
  return `<section class="garden-banner">
    <time datetime="${today()}">${date}</time>
    <h1>${header}</h1>
    <div class="home-actions">${button(icon('plus') + ' 添加记录', 'new-entry', 'btn btn-primary')}
      ${button('添加植物', 'add-plant', 'btn btn-outline')}</div>
  </section>
  ${
    plants.length
      ? `<section class="home-plants">
    <div class="section-heading"><h2>${growing.length ? '正在种植' : '准备种植'}</h2>
      <a class="text-link" data-action="all-plants" href="#garden">全部植物 ${icon('arrow')}</a></div>
    <div class="plant-grid">${plants.map((p) => plantCard(p, tasks)).join('')}</div>
  </section>`
      : ''
  }
  ${
    latest.size
      ? `<section class="recent-section">
    <div class="section-heading"><h2>最近日记</h2><a class="text-link" data-action="clear-filter" href="#journal">全部日记 ${icon('arrow')}</a></div>
    <div class="day-list">${[...latest.values()].map(daySummary).join('')}</div>
  </section>`
      : ''
  }`;
}

function careActions(task) {
  const water = task.type === 'water';
  const data = `data-id="${esc(task.id)}" data-due="${task.due}"`;
  return `<div class="task-actions">
    ${button(water ? '已浇水' : '已施肥', 'complete-task', 'mini-btn', data)}
    ${button('明天提醒', 'snooze-task', 'mini-text', data)}
    ${button('跳过', 'skip-task', 'mini-text', data)}
  </div>`;
}

function plantCard(p, tasks) {
  const stage = plantStage(p);
  const days = p.plantedAt && p.plantedAt <= today() ? daysBetween(p.plantedAt, today()) + 1 : null;
  const due = tasks?.filter((t) => t.plantId === p.id) || [];
  const data = `data-id="${esc(p.id)}"`;
  const growing = p.status === 'growing';
  const upcoming = [p.nextWater, p.nextFeed].filter(Boolean).sort()[0];
  let footer;
  if (!growing)
    footer = button(
      (p.status === 'planned' ? '开始种植' : '重新种植') + ' ' + icon('arrow'),
      'start-plant',
      'text-link',
      data,
    );
  else if (due.length) footer = due.map(careActions).join('');
  else
    footer = `<div class="plant-next">${upcoming ? icon(upcoming === p.nextWater ? 'water' : 'leaf') + (upcoming===today()?'今天':dateText(upcoming)) + (upcoming === p.nextWater ? ' 检查水分' : ' 施肥') : '暂无提醒'}
    ${button(icon('plus'), 'plant-entry', 'small-icon', data + ` aria-label="记录${esc(p.name)}的生长"`)}</div>`;
  return `<article class="plant-card">
    <button class="plant-open" data-action="detail" ${data} aria-label="查看${esc(p.name)}">
      <span class="plant-visual"><img src="${esc(art(p))}" alt="" loading="lazy">
      <span class="plant-badge ${p.status}">${stage}</span></span>
      <span class="plant-title"><strong>${esc(p.name)}</strong>
        <span>${propagationLabels[p.propagation]}${growing && days ? ` · 第 ${days} 天` : ''}</span>
      </span>
    </button>
    <div class="plant-card-footer">${footer}</div>
  </article>`;
}
function gardenPage() {
  const filters = [
    ['all', '全部'],
    ['growing', '在种'],
    ['planned', '待种'],
    ['vegetable', '蔬菜'],
    ['fruit', '水果'],
    ['archived', '已归档'],
  ];
  const plants = state.plants
    .filter((p) =>
      gardenFilter === 'all'
        ? p.status !== 'archived'
        : ['planned', 'growing', 'archived'].includes(gardenFilter)
          ? p.status === gardenFilter
          : p.category === gardenFilter && p.status !== 'archived',
    )
    .filter((p) => (p.name + ' ' + profile(p).en).toLowerCase().includes(search.toLowerCase().trim()));
  return `${heading('我的植物', addPlant())}
    <div class="toolbar">
      <div class="filter-tabs" role="group" aria-label="筛选植物">${filters
        .map(([id, label]) =>
          button(
            label,
            'filter-garden',
            `filter ${gardenFilter === id ? 'active' : ''}`,
            `data-filter="${id}" aria-pressed="${gardenFilter === id}"`,
          ),
        )
        .join('')}</div>
      <label class="search-field">${icon('search')}<input type="search" id="plant-search" placeholder="搜索植物" aria-label="搜索植物" value="${esc(search)}"></label>
    </div>
    <div class="plant-grid full-grid">${plants.map((p) => plantCard(p)).join('') || '<div class="empty-state">没有匹配的植物</div>'}</div>`;
}
function sortedEntries() {
  return [...state.entries].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}
function journalPage() {
  return journalContent(state, sortedEntries(), journalFilter, journalDate);
}
function taskCard(task) {
  const plant = state.plants.find((p) => p.id === task.plantId);
  const water = task.type === 'water';
  const date = task.overdue ? `已过 ${task.overdue} 天` : task.due === today() ? '今天' : dateText(task.due);
  return `<div class="task-card">
    <img src="${esc(art(plant))}" alt="" class="task-thumbnail">
    <div class="task-info">
      ${button(esc(plant.name), 'detail', 'plain-button', `data-id="${esc(plant.id)}"`)}
      <span>${water ? '检检查水分' : '施肥'}${careFilter === 'week' || task.overdue ? ' · ' + date : ''}</span>
    </div>
    ${task.due > today() ? button('编辑档案', 'edit-plant', 'text-link', `data-id="${esc(plant.id)}"`) : careActions(task)}
  </div>`;
}

function carePage() {
  const all = getTasks(state, addDays(today(), 6));
  const shown = careFilter === 'week' ? all : all.filter((t) => t.due <= today());
  return `${heading('养护日历', button(icon('download') + ' 导出 30 天日历', 'calendar', 'btn btn-outline'))}
    <div class="week-strip">${Array.from({ length: 7 }, (_, i) => {
      const day = addDays(today(), i);
      const count = all.filter((t) => t.due === day || (i === 0 && t.due < day)).length;
      const weekday =
        i === 0 ? '今天' : new Date(day + 'T12:00:00').toLocaleDateString('zh-CN', { weekday: 'short' });
      return `<div class="week-day ${i === 0 ? 'is-today' : ''}"><span>${weekday}</span>
        <strong>${Number(day.slice(-2))}</strong><small>${count ? count + ' 项' : '–'}</small></div>`;
    }).join('')}</div>
    <section class="panel care-list">
      <div class="section-heading"><div class="filter-tabs">
        ${button('今天', 'care-today', `filter ${careFilter === 'today' ? 'active' : ''}`)}
        ${button('未来 7 天', 'care-week', `filter ${careFilter === 'week' ? 'active' : ''}`)}
      </div><a href="#settings" class="text-link">提醒设置 ${icon('arrow')}</a></div>
      ${shown.length ? shown.map(taskCard).join('') : '<p class="muted">暂无待办</p>'}
    </section>`;
}

function activePlant(species) {
  return state.plants.find((p) => p.species === species && p.status !== 'archived');
}
function libraryPage() {
  return `${heading('种植指南')}<div class="library-grid">
    ${Object.entries(catalog)
      .filter(([key]) => key !== 'custom')
      .map(
        ([key, p]) =>
          `<article class="guide-card">
        <button class="guide-open" data-action="guide" data-species="${key}">
          <img src="./assets/${key}.svg" alt="" loading="lazy">
          <span class="guide-title"><strong>${p.name}</strong>${icon('arrow')}</span>
          <span>${p.hint}</span>
        </button>
      </article>`,
      )
      .join('')}
  </div>`;
}

function settingsPage() {
  return `${heading('花园设置')}
  <div class="settings-grid">
    <section class="panel">
      <form id="settings-form">
        <label>花园名称<input name="gardenName" value="${esc(state.settings.gardenName)}" maxlength="60" required></label>
        <div class="form-row">
          <label>每日光照（小时）<input name="lightHours" type="number" min="0" max="24" step="0.5" value="${state.settings.lightHours ?? ''}" placeholder="可不填"></label>
          <label>日历提醒时间<input type="time" name="reminderTime" value="${state.settings.reminderTime || '09:00'}" required></label>
        </div>
        <button class="btn btn-primary" type="submit">保存设置</button>
      </form>
      <div class="settings-action">
        <div><h3>网页提醒</h3><p>仅在网页打开时生效</p></div>
        ${button(state.settings.notifications ? '关闭' : '开启', 'notifications', 'btn btn-outline')}
      </div>
    </section>
    <section class="panel">
      ${githubSettings()}
      <h2>备份与恢复</h2>
      <div class="backup-actions">
        ${button(icon('download') + ' 导出备份', 'export', 'btn btn-outline')}
        ${button(icon('upload') + ' 恢复备份', 'import', 'btn btn-outline')}
      </div>
      ${button('导出上次导入前的备份', 'before-import', 'text-link')}
    </section>
  </div>`;
}

function openDialog(title, body, { wide = false } = {}) {
  const dialog = $('#modal');
  dialog.scrollTop = 0;
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML = `<div class="dialog-top"><div><h2 id="modal-title">${title}</h2></div>${button(icon('close'), 'close-dialog', 'icon-button', `aria-label="关闭窗口"`)}</div>${body}`;
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
}
function closeDialog() {
  const dialog = $('#modal');
  dialog.close();
  dialog.replaceChildren();
  document.body.classList.remove('modal-open');
  dialogPhoto = '';
}
$('#modal').addEventListener('cancel', (e) => {
  if (busy) e.preventDefault();
});
$('#modal').addEventListener('close', () => {
  if (!$('#modal').open) {
    $('#modal').replaceChildren();
    document.body.classList.remove('modal-open');
  }
});
$('#modal').addEventListener('click', (e) => {
  if (!busy && e.target === $('#modal')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog();
  }
});
function photoField(photo = '') {
  return `<label class="photo-upload"><input type="file" name="photo" id="photo-input" accept="image/jpeg,image/png,image/webp"><span id="photo-preview">${photo ? `<img src="${esc(photo)}" alt="已选照片">` : icon('camera')}</span><span><strong>添加照片</strong><small>JPG、PNG 或 WebP</small></span></label>${photo ? button('移除照片', 'remove-photo', 'mini-text') : ''}`;
}
function selectField(name, label, values, value) {
  return `<label>${label}<select name="${name}" id="${name}-select">${Object.entries(values)
    .map(
      ([key, title]) =>
        `<option value="${esc(key)}" ${value === key ? 'selected' : ''}>${esc(title)}</option>`,
    )
    .join('')}</select></label>`;
}
function plantForm(id = null, species = 'custom', start = false, planned = false) {
  const original = id ? state.plants.find((p) => p.id === id) : null;
  if (id && !original) return;
  const p = original
    ? { ...original }
    : {
        name: species === 'custom' ? '' : catalog[species].name,
        species,
        category: catalog[species].category,
        status: planned ? 'planned' : 'growing',
        stage: defaultPropagation(species) === 'seed' ? 'seed' : 'seedling',
        plantedAt: planned ? '' : today(),
        propagation: defaultPropagation(species),
        method: 'pot',
        potSize: '',
        drainage: true,
        notes: '',
        photo: '',
        waterEvery: catalog[species].waterEvery,
        feedEvery: 0,
        nextWater: planned ? '' : today(),
        nextFeed: '',
      };
  if (start) {
    p.status = 'growing';
    p.plantedAt = today();
    p.nextWater = today();
    if (p.feedEvery) p.nextFeed = addDays(today(), p.feedEvery);
    p.stage = p.propagation === 'seed' ? 'seed' : 'seedling';
  }
  dialogPhoto = p.photo || '';
  const typeLabels = Object.fromEntries(Object.entries(catalog).map(([k, v]) => [k, v.name]));
  const statuses = { growing: '在种', planned: '待种' };
  if (p.status === 'archived') statuses.archived = '已归档';
  openDialog(
    start ? '开始种植' : id ? '编辑档案' : '添加植物',
    `<form id="plant-form" data-id="${esc(id)}">
    <div class="form-row">
      ${selectField('species', '植物类型', typeLabels, p.species)}
      <label>名称或品种<input name="name" value="${esc(p.name)}" maxlength="100" required></label>
    </div>
    <div class="form-row">
      ${selectField('propagation', '种植方式', propagationLabels, p.propagation)}
      ${selectField('status', '状态', statuses, p.status)}
    </div>
    <div class="form-row" data-growing>
      <label>种植日期<input type="date" name="plantedAt" max="${today()}" value="${esc(p.plantedAt)}"></label>
      ${selectField('stage', '生长阶段', stages, p.stage)}
    </div>
    <label>备注<textarea name="notes" maxlength="10000" rows="2">${esc(p.notes)}</textarea></label>
    <details class="plant-extra" data-growing>
      <summary>养护提醒</summary>
      <div class="form-row">
        <label>水分检查间隔（天）<input type="number" name="waterEvery" min="1" max="60" step="1" value="${p.waterEvery}" required></label>
        <label>下次检查水分<input type="date" name="nextWater" value="${esc(p.nextWater)}"></label>
      </div>
      <div class="form-row">
        <label>施肥间隔（天，0 关闭）<input type="number" name="feedEvery" min="0" max="365" step="1" value="${p.feedEvery}" required></label>
        <label>下次施肥<input type="date" name="nextFeed" value="${esc(p.nextFeed)}"></label>
      </div>
    </details>
    <details class="plant-extra">
      <summary>分类、容器和照片</summary>
      <div class="form-row">
        ${selectField('category', '分类', categories, p.category)}
        ${selectField('method', '栽培环境', media, p.method)}
      </div>
      <label>容器尺寸<input name="potSize" value="${esc(p.potSize)}" maxlength="80" placeholder="例如直径 18 cm"></label>
      <label class="check-label"><input type="checkbox" name="drainage" ${p.drainage ? 'checked' : ''}>有排水孔</label>
      ${photoField(p.photo)}
    </details>
    <p class="form-error" role="alert"></p>
    <div class="dialog-actions">${button('取消', 'close-dialog', 'btn btn-outline')}<button type="submit" class="btn btn-primary">保存</button></div>
  </form>`,
  );
  const form = $('#plant-form');
  syncPlantForm(form);
  form.addEventListener(
    'invalid',
    (e) => {
      const section = e.target.closest('details');
      if (section) section.open = true;
    },
    true,
  );
}

function syncPlantForm(form, changed = '') {
  const f = form.elements;
  if (changed === 'species') {
    const info = catalog[f.species.value];
    f.name.value = f.species.value === 'custom' ? '' : info.name;
    f.category.value = info.category;
    f.waterEvery.value = info.waterEvery;
    f.propagation.value = defaultPropagation(f.species.value);
  }
  if (changed === 'status' && f.status.value === 'growing') {
    f.plantedAt.value ||= today();
    f.nextWater.value ||= today();
    if (f.propagation.value === 'seed') f.stage.value = 'seed';
  }
  if (['species', 'propagation'].includes(changed) && ['seed', 'seedling'].includes(f.stage.value)) {
    if (f.propagation.value === 'cutting') f.stage.value = 'seedling';
    else if (!form.dataset.id) f.stage.value = 'seed';
  }
  for (const field of form.querySelectorAll('[data-growing]')) field.hidden = f.status.value !== 'growing';
  f.nextFeed.disabled = Number(f.feedEvery.value) === 0;
}

function detailDialog(id) {
  const p = state.plants.find((p) => p.id === id);
  if (!p) return;
  const entries = sortedEntries().filter((e) => e.plantId === id);
  const growing = p.status === 'growing';
  const data = `data-id="${esc(id)}"`;
  const fields = [
    ['种植方式', propagationLabels[p.propagation]],
    ['品种', entries.find((e) => e.variety)?.variety],
    ['种植日期', p.plantedAt],
    ['栽培环境', [media[p.method], p.potSize].filter(Boolean).join(' · ')],
    ['检检查水分', growing && p.nextWater && dateText(p.nextWater)],
    ['下次施肥', growing && p.nextFeed && dateText(p.nextFeed)],
  ];
  openDialog(
    esc(p.name),
    `<div class="detail-head">
    <img src="${esc(art(p))}" alt="">
    <div><span class="badge">${plantStage(p)}</span>
      <dl>${fields
        .filter(([, v]) => v)
        .map(([key, val]) => `<div><dt>${key}</dt><dd>${esc(val)}</dd></div>`)
        .join('')}</dl>
    </div>
  </div>
  ${p.notes ? `<p class="detail-notes">${esc(p.notes)}</p>` : ''}
  <div class="detail-actions">
    ${growing ? button(icon('plus') + ' 添加记录', 'plant-entry', 'btn btn-primary', data) : button('开始种植', 'start-plant', 'btn btn-primary', data)}
    ${button(icon('edit') + ' 编辑档案', 'edit-plant', 'btn btn-outline', data)}
    ${button('种植指南', 'guide', 'btn btn-outline', `data-species="${p.species}"`)}
  </div>
  ${entries.length ? button(icon('book') + ` 查看 ${entries.length} 条日记 ` + icon('arrow'), 'plant-journal', 'text-link', data) : ''}
  ${p.status !== 'archived' ? `<div class="archive-row">${button(icon('archive') + ' 归档', 'archive-plant', 'mini-text', data)}</div>` : ''}`,
  );
}

function guideDialog(species) {
  const p = catalog[species] || catalog.custom;
  const existing = activePlant(species);
  openDialog(
    p.name + ' · 种植指南',
    `<div class="guide-detail">
    <img src="./assets/${species}.svg" alt="">
    <ol class="guide-steps">${p.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    ${p.source ? `<a class="text-link guide-source" href="${p.source}" target="_blank" rel="noopener noreferrer">${p.sourceLabel} ${icon('arrow')}</a>` : ''}
    ${!existing ? button(icon('plus') + ' 加入待种清单', 'add-template', 'btn btn-primary', `data-species="${species}"`) : ''}
  </div>`,
  );
}

function entryForm(plantId = '', id = null) {
  const old = id ? state.entries.find((e) => e.id === id) : null;
  if (id && !old) return;
  const chosen =
    plantId ||
    (view === 'journal' && state.plants.find((p) => p.id === journalFilter)?.id) ||
    state.plants.find((p) => p.status === 'growing')?.id ||
    state.plants[0]?.id;
  const e = old || {
    plantId: chosen || '',
    date: journalDate && journalDate <= today() ? journalDate : today(),
    type: chosen && (plantId || view !== 'journal' || journalFilter !== ':garden') ? 'note' : 'garden',
  };
  openDialog(old ? '编辑记录' : '添加记录', buildEntryForm(state.plants, e));
  syncFields($('#entry-form'));
}
// The fine-grained credential lives in this page only. Never include it in a backup or URL.
let connection = null,
  syncIssue = '';
const tokenLink =
  'https://github.com/settings/personal-access-tokens/new?name=Sprout+Garden&target_name=LiqianYOUY&contents=write';
const repoURL = 'https://github.com/LiqianYOUY/sprout-garden-data';

function syncBanner() {
  if (view === 'settings') return '';
  if (syncIssue)
    return `<div class="sync-banner" role="status">${esc(syncIssue)} <a href="#settings">处理同步 ${icon('arrow')}</a></div>`;
  if (!connection && !state.entries.length && (view === 'home' || view === 'journal')) {
    return `<div class="sync-banner">${button('从 GitHub 读取花园 ' + icon('arrow'), 'connect-github', 'text-link')}</div>`;
  }
  return '';
}
function githubSettings() {
  return `<div class="sync-panel"><h2>GitHub 同步</h2>
    <p>${esc(syncIssue || (connection ? '已连接，保存时自动同步。' : '未连接。连接后，保存时自动同步。'))}</p>
    <div class="backup-actions">
      ${button(connection ? '检查更新' : '连接 GitHub', 'connect-github', 'btn btn-primary')}
      ${connection ? button('断开', 'disconnect-github', 'btn btn-outline') : ''}
      <a href="${repoURL}" class="text-link" target="_blank" rel="noreferrer">私有仓库 ${icon('arrow')}</a>
    </div>
  </div>`;
}
function connectDialog() {
  if (connection) return checkRemote(connection.token);
  openDialog(
    '连接 GitHub',
    `<form id="github-form" autocomplete="off">
    <p>新建细粒度令牌，只勾选 <strong>sprout-garden-data</strong>，允许 Contents 读写。</p>
    <a class="text-link guide-source" href="${tokenLink}" target="_blank" rel="noreferrer">去 GitHub 创建令牌 ${icon('arrow')}</a>
    <label>访问令牌<input type="password" name="access" required autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <p class="form-help">令牌仅在本页使用。刷新或关闭后需重新连接。</p>
    <p class="form-error" role="alert"></p>
    <div class="dialog-actions">${button('取消', 'close-dialog', 'btn btn-outline')}<button class="btn btn-primary" type="submit">连接并检查</button></div>
  </form>`,
  );
  $('#github-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.currentTarget.elements.access;
    const token = input.value.trim();
    input.value = '';
    checkRemote(token);
  });
}
function disconnect(message = '') {
  connection = null;
  syncIssue = message;
}
function setBusy(value) {
  busy = value;
  document.body.classList.toggle('saving', value);
}
async function checkRemote(token) {
  if (busy) return;
  const original = state;
  const form = $('#github-form');
  const wasOpen = $('#modal').open;
  setBusy(true);
  if (form) $('.form-error', form).textContent = '正在读取…';
  else toast('正在检查 GitHub…');
  try {
    const remote = await readGarden(token);
    if ((wasOpen && (!form?.isConnected || !$('#modal').open)) || original !== state) return;
    if (equivalentGarden(state, remote.state)) {
      connection = { token, sha: remote.sha };
      syncIssue = '';
      closeDialog();
      render();
      toast('已与 GitHub 同步。');
      return;
    }
    const blank = equivalentGarden(state, createInitialState());
    const describe = (s) => {
      const latest = s.entries.reduce((date, e) => (e.date > date ? e.date : date), '');
      return (
        s.plants.length + ' 份档案，' + s.entries.length + ' 条日记' + (latest ? '，最近 ' + latest : '')
      );
    };
    openDialog(
      '选择要保留的版本',
      `<p>GitHub · ${describe(remote.state)}</p><p>本机 · ${describe(state)}</p>
      <p class="info-note">使用 GitHub 版本会替换本机数据。${blank ? '' : '使用本机版本会更新私有仓库。'}</p>
      ${button('先导出本机备份', 'export', 'text-link')}
      <p class="form-error" role="alert"></p>
      <div class="dialog-actions">
        ${button('取消', 'close-dialog', 'btn btn-outline')}
        ${blank ? '' : button('使用本机版本', 'use-local', 'btn btn-outline')}
        ${button('使用 GitHub 版本', 'use-remote', 'btn btn-primary')}
      </div>`,
    );
    const choose = async (useLocal) => {
      if (busy || state !== original) return;
      setBusy(true);
      const error = $('#modal .form-error');
      error.textContent = '正在同步…';
      try {
        let sha = remote.sha;
        if (useLocal) {
          ({ sha } = await writeGarden(token, original, sha));
        } else {
          state = await saveState(remote.state, { backupBeforeImport: true });
          journalFilter = 'all';
          channel?.postMessage('saved');
        }
        connection = { token, sha };
        syncIssue = '';
        closeDialog();
        render();
        toast('已与 GitHub 同步。');
      } catch (err) {
        error.textContent = err.message;
        disconnect('同步未完成，请重新连接。');
      } finally {
        setBusy(false);
      }
    };
    $('[data-action="use-local"]')?.addEventListener('click', () => choose(true));
    $('[data-action="use-remote"]').addEventListener('click', () => choose(false));
  } catch (err) {
    if (form && form.isConnected && $('#modal').open) $('.form-error', form).textContent = err.message;
    else toast(err.message);
    if (err.code === 'AUTH' || err.code === 'PRIVACY') disconnect(err.message);
    render();
  } finally {
    setBusy(false);
  }
}

async function commit(next, message, close = true, backupBeforeImport = false) {
  if (busy) return false;
  setBusy(true);
  try {
    state = await saveState(cleanGarden(next), { backupBeforeImport });
    if (close) closeDialog();
    channel?.postMessage('saved');
    if (connection) {
      try {
        toast('正在同步到 GitHub…');
        const result = await writeGarden(connection.token, state, connection.sha);
        connection.sha = result.sha;
        syncIssue = '';
        message = '已同步到 GitHub。';
      } catch (err) {
        disconnect('有改动未同步。' + err.message);
        message = syncIssue;
      }
    } else {
      syncIssue = '有改动未同步到 GitHub。';
    }
    render();
    if (message) toast(message);
    return true;
  } catch (err) {
    const error = $('#modal[open] .form-error');
    if (error) error.textContent = err.message;
    else toast(err.message);
    return false;
  } finally {
    setBusy(false);
  }
}

async function handlePlantForm(form) {
  const f = new FormData(form);
  const id = form.dataset.id;
  const old = state.plants.find((p) => p.id === id);
  const status = f.get('status');
  let plantedAt = f.get('plantedAt');
  if (status === 'growing' && !plantedAt && (!old || old.status !== 'growing' || old.plantedAt)) {
    $('.form-error', form).textContent = '请填写开始种植日期。';
    return;
  }
  const nextWater = f.get('nextWater');
  const feedEvery = Number(f.get('feedEvery'));
  if (status === 'growing' && !nextWater) {
    $('details[data-growing]', form).open = true;
    $('.form-error', form).textContent = '请填写下次检查水分的日期。';
    return;
  }
  const plant = {
    id: id || uid(),
    name: f.get('name').trim(),
    species: f.get('species'),
    category: f.get('category'),
    status,
    stage: f.get('stage'),
    plantedAt,
    propagation: f.get('propagation'),
    method: f.get('method'),
    potSize: f.get('potSize').trim(),
    drainage: f.get('drainage') === 'on',
    notes: f.get('notes').trim(),
    photo: dialogPhoto,
    waterEvery: Number(f.get('waterEvery')),
    feedEvery,
    nextWater: status === 'growing' ? nextWater : '',
    nextFeed: status === 'growing' && feedEvery ? f.get('nextFeed') || addDays(today(), feedEvery) : '',
    createdAt: old?.createdAt || new Date().toISOString(),
  };
  if (!plant.name) {
    $('.form-error', form).textContent = '请输入植物名称。';
    return;
  }
  let entries = state.entries;
  if (old && old.status === 'growing' && status === 'growing' && old.stage !== plant.stage) {
    entries = [
      ...entries,
      {
        id: uid(),
        plantId: plant.id,
        type: 'stage',
        date: today(),
        text: `生长阶段更新为${stages[plant.stage]}`,
        photo: '',
        height: null,
        weight: null,
        createdAt: new Date().toISOString(),
      },
    ];
  }
  await commit(
    {
      ...state,
      plants: old ? state.plants.map((p) => (p.id === id ? plant : p)) : [...state.plants, plant],
      entries,
    },
    '植物已保存。',
  );
}
async function handleEntryForm(form) {
  const id = form.dataset.id;
  const old = state.entries.find((e) => e.id === id);
  let entry;
  try {
    entry = entryFromForm(form, old);
  } catch (err) {
    $('.form-error', form).textContent = err.message;
    return;
  }
  const plants = state.plants.map((p) => {
    if (old || p.id !== entry.plantId) return p;
    if (entry.type === 'stage') return { ...p, stage: form.elements.stage.value };
    if (entry.type === 'sow' && p.status === 'planned') {
      return {
        ...p,
        status: 'growing',
        propagation: 'seed',
        stage: 'seed',
        plantedAt: entry.date,
        nextWater: today(),
      };
    }
    if (p.status !== 'growing' || !['water', 'feed'].includes(entry.type)) return p;
    const water = entry.type === 'water';
    const interval = water ? p.waterEvery : p.feedEvery;
    if (
      !interval ||
      state.entries.some((e) => e.plantId === p.id && e.type === entry.type && e.date > entry.date)
    )
      return p;
    return { ...p, [water ? 'nextWater' : 'nextFeed']: addDays(entry.date, interval) };
  });
  const entries = old ? state.entries.map((e) => (e.id === id ? entry : e)) : [...state.entries, entry];
  const saved = await commit({ ...state, plants, entries }, '记录已保存。');
  if (saved && view === 'journal') {
    if (journalFilter !== 'all' && journalFilter !== (entry.plantId || ':garden')) journalFilter = 'all';
    go(journalDate ? 'journal/' + entry.date : 'journal');
  }
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function selectArchive() {
  const input = $('#journal-file');
  input.value = '';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const record = await readGardenArchive(file);
      const base = state;
      const plan = buildJournalMerge(base, record);
      for (const photo of record.comparison?.photos || []) {
        const image = new Image();
        image.src = photo.photo;
        try {
          await image.decode();
        } catch {
          throw new Error('对比照片无法显示，请检查原图。');
        }
      }
      if ($('#modal').open || state !== base) throw new Error('页面已更新，请重新选择日记包。');
      openDialog('合并日记包', previewJournal(base, record, plan));
      const preview = $('#merge-preview');
      if (!preview) return;
      $('[data-action="confirm-merge"]', preview).addEventListener('click', async () => {
        if (busy || !preview.closest('dialog[open]')) return;
        try {
          if (state !== base) throw new Error('花园已更新，请重新选择日记包。');
          const links = Object.fromEntries(
            [...preview.querySelectorAll('select[data-link]')].map((el) => [el.dataset.link, el.value]),
          );
          const result = buildJournalMerge(base, record, links);
          if (!result.added) return closeDialog();
          if (await commit(result.state, '已合并 ' + result.added + ' 条记录。', true, true)) {
            journalFilter = 'all';
            go('journal/' + record.date);
          }
        } catch (err) {
          $('.form-error', preview).textContent = err.message;
        }
      });
    } catch (err) {
      toast('无法合并：' + err.message);
    }
  };
  input.click();
}

async function previousBackup() {
  try {
    const saved = await loadImportBackup();
    if (!saved) return toast('暂无导入前的备份。');
    download(
      'sprout-before-merge-' + saved.createdAt.slice(0, 10) + '.json',
      JSON.stringify(cleanGarden(saved.state), null, 2),
      'application/json',
    );
    toast('已导出备份。');
  } catch (err) {
    toast(err.message);
  }
}

async function importBackup() {
  const input = $('#backup-file');
  input.value = '';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      if (file.size > 60 * 1024 * 1024) throw new Error('备份超过 60 MB，请拆分照片后重试。');
      const imported = validateBackup(JSON.parse(await file.text()));
      openDialog(
        '导入备份',
        `<p>备份中有 <strong>${imported.plants.length}</strong> 株植物、<strong>${imported.entries.length}</strong> 条生长记录。</p><div class="info-note">恢复会替换整个花园。追加日记请用“合并日记包”。</div><div class="dialog-actions">${button('先导出当前备份', 'export', 'btn btn-outline')}${button('确认恢复备份', 'confirm-import', 'btn btn-primary')}</div>`,
      );
      $('#modal')
        .querySelector('[data-action="confirm-import"]')
        .addEventListener('click', () => commit(imported, '备份已导入。', true, true));
    } catch (err) {
      toast('无法导入：' + err.message);
    }
  };
  input.click();
}
async function compressPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('请使用 JPG、PNG 或 WebP 图片。');
  if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20 MB，请选择小一点的照片。');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const result = canvas.toDataURL('image/jpeg', 0.8);
  if (result.length > 2 * 1024 * 1024) throw new Error('压缩后图片仍太大，请换一张。');
  return result;
}
async function notifyDue() {
  if (!state?.settings.notifications || !('Notification' in window) || Notification.permission !== 'granted')
    return;
  const tasks = getTasks(state);
  if (!tasks.length) return;
  const key = today() + ':' + tasks.map((t) => t.id + ':' + t.due).join(',');
  if (key === notificationKey) return;
  notificationKey = key;
  const text = `今天有 ${tasks.length} 项养护待办。`;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification('一方小院 · 养护提醒', {
        body: text,
        icon: './assets/icon.svg',
        tag: 'sprout-due',
      });
    } else new Notification('一方小院', { body: text, tag: 'sprout-due' });
  } catch {
    toast('当前浏览器不支持系统通知，可以改用日历提醒。');
  }
}

document.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-action]');
  if (!target || busy) return;
  const { action, id, species, filter } = target.dataset;
  if (action === 'reload') return location.reload();
  if (action === 'close-dialog') return closeDialog();
  if (action === 'add-plant') return plantForm();
  if (action === 'add-template')
    return activePlant(species)
      ? detailDialog(activePlant(species).id)
      : plantForm(null, species, false, true);
  if (action === 'start-plant') return plantForm(id, 'custom', true);
  if (action === 'edit-plant') return plantForm(id);
  if (action === 'detail') return detailDialog(id);
  if (action === 'guide') return guideDialog(species);
  if (action === 'new-entry') return entryForm();
  if (action === 'plant-entry') return entryForm(id);
  if (action === 'edit-entry') return entryForm('', id);
  if (action === 'all-plants') {
    gardenFilter='all';
    search='';
    return;
  }
  if (action === 'filter-garden') {
    gardenFilter = filter;
    render();
    return;
  }
  if (action === 'connect-github') return connectDialog();
  if (action === 'disconnect-github') {
    disconnect();
    render();
    return;
  }
  if (action === 'plant-journal') {
    closeDialog();
    journalFilter = id;
    go('journal');
    return;
  }
  if (action === 'care-today' || action === 'care-week') {
    careFilter = action === 'care-today' ? 'today' : 'week';
    render();
    return;
  }
  if (action === 'view-photo') {
    const e = state.entries.find((x) => x.id === id);
    if (e) openDialog('查看原图', photoDetail(e, Number(target.dataset.index)), { wide: true });
    return;
  }
  if (action === 'open-day') {
    e.preventDefault();
    if ($('#modal').open) closeDialog();
    journalFilter = 'all';
    return go('journal/' + target.dataset.date);
  }
  if (action === 'merge-journal') return selectArchive();
  if (action === 'before-import') return previousBackup();
  if (action === 'clear-filter') {
    e.preventDefault();
    journalFilter = 'all';
    go('journal');
    return;
  }
  if (action === 'remove-entry-photo') {
    const field = target.closest('.photo-slot');
    $('input', field).value = '';
    $('img', field)?.remove();
    target.hidden = true;
    return;
  }
  if (action === 'remove-photo') {
    dialogPhoto = '';
    $('#photo-preview').innerHTML = icon('camera');
    target.remove();
    return;
  }
  if (action === 'archive-plant') {
    const p = state.plants.find((p) => p.id === id);
    openDialog(
      '归档植物',
      `<p>归档「${esc(p.name)}」后暂停提醒，保留日记和照片。</p><div class="dialog-actions">${button('取消', 'close-dialog', 'btn btn-outline')}${button('确认归档', 'confirm-archive', 'btn btn-primary', `data-id="${esc(id)}"`)}</div>`,
    );
    return;
  }
  if (action === 'confirm-archive')
    return commit(
      { ...state, plants: state.plants.map((p) => (p.id === id ? { ...p, status: 'archived' } : p)) },
      '植物已归档。',
    );
  if (['complete-task', 'snooze-task', 'skip-task'].includes(action)) {
    const task = getTasks(state, addDays(today(), 6)).find(
      (t) => t.id === id && t.due === target.dataset.due,
    );
    if (!task || task.due > today()) {
      render();
      return;
    }
    const next = completeTask(state, task, {
      date: today(),
      action: action === 'complete-task' ? 'complete' : action === 'snooze-task' ? 'snooze' : 'skip',
    });
    return commit(
      next,
      action === 'complete-task'
        ? '已记录。'
        : action === 'snooze-task'
          ? '已延后到明天。'
          : '已跳过，下次提醒已更新。',
      false,
    );
  }
  if (action === 'export') {
    download(
      `sprout-garden-${today()}.json`,
      JSON.stringify(cleanGarden(state), null, 2),
      'application/json',
    );
    toast('备份已导出。');
    return;
  }
  if (action === 'import') return importBackup();
  if (action === 'calendar') {
    if (!state.plants.some((p) => p.status === 'growing')) {
      toast('先开始种植并设置提醒，再导出日历。');
      return;
    }
    download('sprout-care-' + today() + '.ics', calendarICS(state), 'text/calendar;charset=utf-8');
    toast('日历已导出。请打开文件，导入手机日历并开启提醒。');
    return;
  }
  if (action === 'notifications') {
    if (state.settings.notifications)
      return commit(
        { ...state, settings: { ...state.settings, notifications: false } },
        '已关闭网页提醒。',
        false,
      );
    if (!('Notification' in window)) {
      toast('此浏览器不支持通知，请使用手机日历提醒。');
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      await commit(
        { ...state, settings: { ...state.settings, notifications: true } },
        '网页运行时会提醒到期养护。',
        false,
      );
      notifyDue();
    } else toast('通知权限未开启，可使用日历提醒。');
  }
});
document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (!['plant-form', 'entry-form', 'settings-form'].includes(form.id)) return;
  e.preventDefault();
  if (busy || form.dataset.photoLoading === 'true' || form.querySelector('[aria-busy=true]')) return;
  if (form.id === 'plant-form') return handlePlantForm(form);
  if (form.id === 'entry-form') return handleEntryForm(form);
  const f = new FormData(form);
  const settings = {
    ...state.settings,
    gardenName: f.get('gardenName').trim(),
    reminderTime: f.get('reminderTime'),
  };
  if (f.get('lightHours') !== '') settings.lightHours = Number(f.get('lightHours'));
  else delete settings.lightHours;
  return commit({ ...state, settings }, '花园设置已保存。', false);
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'plant-search') {
    search = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const input = $('#plant-search');
    input.focus();
    try {
      input.setSelectionRange(pos, pos);
    } catch {}
  }
});
document.addEventListener('change', async (e) => {
  const input = e.target;
  if (input.id === 'journal-filter') {
    journalFilter = input.value;
    render();
  }
  if (input.closest('#entry-form')) {
    if (input.matches('select,input[type=checkbox]')) syncFields(input.form);
    if (input.matches('input[type=file]')) await changePicture(input, compressPhoto);
    return;
  }
  if (input.id === 'journal-date') {
    go(input.value ? 'journal/' + input.value : 'journal');
    return;
  }
  if (input.closest('#plant-form') && ['species', 'status', 'propagation', 'feedEvery'].includes(input.name))
    syncPlantForm(input.form, input.name);
  if (input.id === 'photo-input' && input.files[0]) {
    const form = input.form;
    const token = Symbol();
    form.photoToken = token;
    form.dataset.photoLoading = 'true';
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const photo = await compressPhoto(input.files[0]);
      if (!form.isConnected || form.photoToken !== token) return;
      dialogPhoto = photo;
      $('#photo-preview', form).innerHTML = `<img src="${esc(dialogPhoto)}" alt="已选照片">`;
      if (!form.querySelector('[data-action="remove-photo"]'))
        form
          .querySelector('.photo-upload')
          .insertAdjacentHTML('afterend', button('移除照片', 'remove-photo', 'mini-text'));
    } catch (err) {
      if (form.isConnected) {
        toast('照片无法读取，请选择有效的 JPG、PNG 或 WebP 图片。');
        input.value = '';
      }
    } finally {
      if (form.photoToken === token) {
        form.dataset.photoLoading = 'false';
        submit.disabled = false;
      }
    }
  }
});
window.addEventListener('hashchange', () => {
  const page = location.hash.slice(1);
  if (page === 'content') {
    $('#content')?.focus();
    return;
  }
  readRoute();
  closeDialog();
  render();
  window.scrollTo({ top: 0 });
});
channel?.addEventListener('message', async () => {
  if (busy) return;
  if ($('#modal').open || view === 'settings') {
    toast('花园已在另一页更新，请刷新。');
    return;
  }
  try {
    state = await loadState();
    if (connection) disconnect('另一页面修改了记录，请重新连接。');
    render();
  } catch {
    toast('读取更新失败，请刷新重试。');
  }
});

try {
  state = await loadState();
  ready = true;
  readRoute();
  render();
} catch (err) {
  $('#app').innerHTML =
    `<div class="startup-error"><span class="brand-mark">${icon('sprout')}</span><h1>暂时无法打开花园记录</h1><p>请检查浏览器的网站存储权限后重试。</p><p>${esc(err.message)}</p><button class="btn btn-primary" data-action="reload">重新打开</button></div>`;
}
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('./sw.js')
    .then(() => notifyDue())
    .catch(() => console.warn('Offline cache unavailable'));
setInterval(() => {
  if (!ready) return;
  if (today() !== lastDate) {
    lastDate = today();
    if (!$('#modal').open) render();
  }
  notifyDue();
}, 60000);
