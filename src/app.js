import {uid,today,addDays,daysBetween,getTasks,completeTask,validateBackup,calendarICS} from './core.js?v=3';
import {loadState,saveState,loadImportBackup} from './storage.js?v=3';
import {esc,icon,button} from './ui.js';
import {readGardenArchive} from './archive.js';
import {buildJournalMerge} from './merge.js';
import {weightText, renderEntry, journalContent, previewJournal, photoDetail} from './journal.js';
import {buildEntryForm, entryFromForm, syncFields, changePicture} from './entry-form.js';
import {catalog,stages,categories} from './catalog.js?v=3';

const $ = (s, root=document) => root.querySelector(s);
const art = p => p.photo || `./assets/${catalog[p.species]?p.species:'custom'}.svg`;
const profile = p => catalog[p.species]||catalog.custom;
let state, busy=false, ready=false, view='home', gardenFilter='all', search='', journalFilter='all', careFilter='today';
let journalDate='', dialogPhoto='', toastTimer, notificationKey='', lastDate=today();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('sprout-garden') : null;
const nav = [['home','home','花园概览'],['garden','leaf','我的植物'],['journal','book','生长日记'],['care','calendar','养护日历'],['library','grid','种植指南']];
const viewTitles={home:'花园概览',garden:'我的植物',journal:'生长日记',care:'养护日历',library:'种植指南',settings:'花园设置'};

function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4000);}
function go(page){
  if(location.hash.slice(1)===page){readRoute();render();}
  else location.hash=page;
}
function readRoute(){
  const [page,date] = location.hash.slice(1).split('/');
  view = Object.hasOwn(viewTitles,page) ? page : 'home';
  journalDate = '';
  if(view==='journal' && date){
    try { daysBetween(date,today()); journalDate=date; } catch { /* Use the full journal. */ }
  }
}
function dateText(date){return new Date(date+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric'});}
function empty(title,text,action='',label=''){return `<div class="empty-state">${icon('sprout')}<h3>${title}</h3><p>${text}</p>${action?button(label,action,'btn btn-primary'):''}</div>`;}
function totalHarvest(){return state.entries.filter(e=>e.type==='harvest').reduce((n,e)=>n+(e.weight||0),0);}

function heading(eyebrow,title,description,actions=''){return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${description}</p></div><div class="heading-actions">${actions}</div></div>`;}
function render(){
 if(!ready)return;
 const due=getTasks(state);const growing=state.plants.filter(p=>p.status==='growing');
 $('#app').innerHTML=`<a class="skip-link" href="#content">跳到内容</a><aside class="sidebar"><a class="brand" href="#home"><span class="brand-mark">${icon('sprout')}</span><span>一方小院<small>SPROUT GARDEN</small></span></a><div class="nav-label">我的花园</div><nav aria-label="主导航">${nav.map(([id,ic,label])=>`<a href="#${id}" class="nav-link ${view===id?'active':''}" ${view===id?'aria-current="page"':''}>${icon(ic)}<span>${label}</span>${id==='care'&&due.length?`<span class="nav-count">${due.length}</span>`:''}</a>`).join('')}</nav><div class="sidebar-note"><span class="little-sun">${icon('sun')}</span><p>添加植物，<br>记录浇水与收获。</p><small>MY GARDEN</small></div><div class="sidebar-bottom"><a href="#settings" class="nav-link ${view==='settings'?'active':''}">${icon('settings')}<span>花园设置</span></a><div class="storage-note"><span></span>记录保存在此浏览器</div></div></aside><div class="workspace"><header class="topbar"><span class="breadcrumb">我的花园 <i>/</i> <strong>${viewTitles[view]}</strong></span><span class="mobile-brand">${icon('sprout')} 一方小院</span><div class="topbar-right"><span class="top-date">${new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})}</span><button class="icon-button notification" data-action="view-care" aria-label="查看养护提醒">${icon('bell')}${due.length?'<span class="notification-dot"></span>':''}</button><a class="avatar" href="#settings" aria-label="花园设置">苗</a></div></header><main id="content" tabindex="-1" data-view="${view}">${({home:homePage,garden:gardenPage,journal:journalPage,care:carePage,library:libraryPage,settings:settingsPage}[view]||homePage)()}</main><footer class="page-footer"><span>${icon('sprout')} 一方小院 · 种植记录</span><span>SPROUT GARDEN</span></footer></div><nav class="mobile-nav" aria-label="手机导航">${nav.map(([id,ic,label])=>`<a href="#${id}" class="${view===id?'active':''}" ${view===id?'aria-current="page"':''}>${icon(ic)}<span>${label.replace('花园概览','概览').replace('我的植物','植物').replace('生长日记','日记').replace('养护日历','养护').replace('种植指南','指南')}</span></a>`).join('')}</nav>`;
 document.title=`${viewTitles[view]} · 一方小院`;
}
function homePage(){
 const growing=state.plants.filter(p=>p.status==='growing');const planned=state.plants.filter(p=>p.status==='planned');const tasks=getTasks(state);
 return `${heading('GARDEN OVERVIEW',esc(state.settings.gardenName||'一方小院'),'查看植物状态、养护待办和最近记录。',button(icon('plus')+' 添加植物','add-plant','btn btn-primary'))}<section class="hero"><div class="hero-text"><span class="hero-kicker">GARDEN JOURNAL</span><h2>记录植物生长，<br>安排日常养护。</h2><p>添加照片，记录浇水、施肥和采收。</p>${button('添加记录 '+icon('arrow'),'new-entry','btn btn-cream')}</div></section><div class="stats"><article><span class="stat-icon sage">${icon('leaf')}</span><div><span>正在种植</span><strong>${growing.length}<small>份档案</small></strong></div></article><article><span class="stat-icon blue">${icon('water')}</span><div><span>待办养护</span><strong>${tasks.length}<small>项待完成</small></strong></div></article><article><span class="stat-icon peach">${icon('book')}</span><div><span>生长记录</span><strong>${state.entries.length}<small>条记录</small></strong></div></article><article><span class="stat-icon yellow">${icon('harvest')}</span><div><span>采收总量</span><strong>${weightText(totalHarvest())}<small>累计采收</small></strong></div></article></div><div class="dashboard-grid"><div class="dashboard-main"><section><div class="section-heading"><div><h2>${growing.length?'正在种植':'待种清单'}</h2><p>${growing.length?'查看植物状态和下次养护时间。':'选择植物，开始种植。'}</p></div><a class="text-link" href="#garden">全部植物 ${icon('arrow')}</a></div><div class="plant-grid">${(growing.length?growing:planned).slice(0,3).map(plantCard).join('')||empty('添加植物','添加植物后，可记录生长和设置提醒。','add-plant','添加植物')}</div>${!growing.length?'<div class="gentle-note">'+icon('info')+'点击“开始种植”设置日期和养护提醒。</div>':''}</section><section class="recent-section"><div class="section-heading"><div><h2>最近的生长记录</h2><p>最近添加的日记和养护记录。</p></div><a class="text-link" href="#journal">查看日记 ${icon('arrow')}</a></div>${state.entries.length?`<div class="recent-list">${sortedEntries().slice(0,4).map(e=>entryCard(e,true)).join('')}</div>`:`<div class="first-entry"><span class="dashed-icon">${icon('camera')}</span><div><h3>还没有生长记录</h3><p>记录长势、浇水或采收，也可以添加照片。</p></div>${button(icon('plus')+' 添加记录','new-entry','btn btn-outline')}</div>`}</section></div><aside class="dashboard-aside"><section class="panel today-panel"><div class="section-heading"><h2>${icon('sun')} 今日养护</h2><span class="count-pill">${tasks.length} 项</span></div><p class="muted small">今天需要处理的养护事项。</p>${tasks.length?tasks.slice(0,4).map(taskCard).join(''):`<div class="care-empty">${icon('check')}<h3>${growing.length?'今日暂无待办':'还没有养护提醒'}</h3><p>${growing.length?'后续安排可在养护日历中查看。':'开始种植后可设置提醒。'}</p></div>`}<a class="full-link" href="#care">查看养护日历 ${icon('arrow')}</a></section><section class="tip-card"><div class="eyebrow">${icon('leaf')} GARDEN NOTES</div><h3>浇水前检查盆土</h3><p>检查盆土湿度，再决定是否浇水。种植指南中有各类植物的浇水要点。</p><a href="#library" class="text-link">查看种植指南 ${icon('arrow')}</a><span class="tip-leaf">${icon('leaf')}</span></section></aside></div>`;
}
function plantCard(p){const pr=profile(p);const stage=p.status==='planned'?'准备种植':p.status==='archived'?'已归档':stages[p.stage];const days=p.plantedAt?Math.max(1,daysBetween(p.plantedAt,today())+1):null;return `<article class="plant-card"><button class="plant-visual" data-action="detail" data-id="${esc(p.id)}" aria-label="查看${esc(p.name)}"><img src="${esc(art(p))}" alt="${esc(p.name)}${p.photo?'照片':'植物插画'}" loading="lazy"><span class="plant-badge ${p.status==='planned'?'planned':''}"><span></span>${stage}</span>${p.status==='growing'&&days?`<span class="plant-day">第 ${days} 天</span>`:''}</button><div class="plant-card-body"><div class="plant-card-title"><button class="plain-button" data-action="detail" data-id="${esc(p.id)}"><h3>${esc(p.name)}</h3></button><span class="plant-category">${categories[p.category]||'其他'}</span></div><span class="plant-english">${pr.en}</span><p class="plant-location">${icon(p.location?'pin':'sun')}${esc(p.location||pr.light)}</p><div class="plant-card-footer">${p.status==='planned'?`<span>待种植</span>${button('开始种植 '+icon('arrow'),'start-plant','text-link',`data-id="${esc(p.id)}"`)}`:p.status==='archived'?`<span>种植已结束</span>${button('重新种植','start-plant','text-link',`data-id="${esc(p.id)}"`)}`:`<span>${icon('water')}${p.nextWater?'检查水分 · '+dateText(p.nextWater):'未设置提醒'}</span>${button(icon('plus'),'plant-entry','small-icon',`data-id="${esc(p.id)}" aria-label="记录${esc(p.name)}的生长"`)}`}</div></div></article>`;}
function gardenPage(){let plants=state.plants.filter(p=>gardenFilter==='all'?p.status!=='archived':gardenFilter==='planned'||gardenFilter==='growing'||gardenFilter==='archived'?p.status===gardenFilter:p.category===gardenFilter&&p.status!=='archived');plants=plants.filter(p=>(p.name+' '+p.location+' '+profile(p).en).toLowerCase().includes(search.toLowerCase()));return `${heading('MY PLANTS','我的植物','管理已种植物和待种计划。',button(icon('plus')+' 添加植物','add-plant','btn btn-primary'))}<div class="toolbar"><div class="filter-tabs" role="group" aria-label="筛选植物">${[['all','全部'],['growing','正在生长'],['planned','待种清单'],['vegetable','蔬菜'],['fruit','水果'],['archived','已归档']].map(([id,label])=>button(label,'filter-garden',`filter ${gardenFilter===id?'active':''}`,`data-filter="${id}" aria-pressed="${gardenFilter===id}"`)).join('')}</div><label class="search-field">${icon('search')}<input type="search" id="plant-search" placeholder="搜索植物名称或位置" aria-label="搜索植物" value="${esc(search)}"></label></div><div class="plant-grid full-grid">${plants.map(plantCard).join('')||empty('这里还没有植物','更换筛选条件，或添加植物。','add-plant','添加植物')}</div>`;}
function sortedEntries(){return [...state.entries].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));}
function entryCard(e,compact=false){
  return renderEntry(e,state.plants.find(p=>p.id===e.plantId),compact);
}
function journalPage(){
  return journalContent(state, sortedEntries(),journalFilter,journalDate);
}
function taskCard(task){const p=state.plants.find(p=>p.id===task.plantId);return `<div class="task-card"><img src="${esc(art(p))}" alt="" class="task-thumbnail"><div class="task-info"><h3>${esc(p.name)}</h3><span>${icon(task.type==='water'?'water':'leaf')}${task.type==='water'?'检查水分':'检查施肥计划'}${task.overdue>0?` <em>已到期 ${task.overdue} 天</em>`:''}</span><div class="task-actions">${task.due>today()?`<span class="future-task-note">${dateText(task.due)} 到期 · 可在植物档案中修改</span>`:`${button(task.type==='water'?'已浇水':'已施肥','complete-task','mini-btn',`data-id="${esc(task.id)}" data-due="${task.due}"`)}${button(task.type==='water'?'仍湿，明天提醒':'明天提醒','snooze-task','mini-text',`data-id="${esc(task.id)}" data-due="${task.due}"`)}${button('跳过','skip-task','mini-text',`data-id="${esc(task.id)}" data-due="${task.due}"`)}`}</div></div></div>`;}
function carePage(){const allTasks=getTasks(state,addDays(today(),6));const due=getTasks(state);const displayed=careFilter==='week'?allTasks:due;return `${heading('PLANT CARE','养护日历','查看浇水、施肥的提醒时间。',button(icon('download')+' 添加到手机日历','calendar','btn btn-outline'))}<div class="week-strip">${Array.from({length:7},(_,i)=>{const day=addDays(today(),i);const count=allTasks.filter(t=>t.due===day||(i===0&&t.due<day)).length;return `<div class="week-day ${i===0?'is-today':''}"><span>${i===0?'今天':new Date(day+'T12:00:00').toLocaleDateString('zh-CN',{weekday:'short'})}</span><strong>${Number(day.slice(-2))}</strong><small>${count?count+' 项养护':'·'}</small></div>`;}).join('')}</div><div class="care-layout"><section class="panel"><div class="section-heading"><h2>养护待办</h2><div class="filter-tabs">${button('今日','care-today',`filter ${careFilter==='today'?'active':''}`)}${button('未来 7 天','care-week',`filter ${careFilter==='week'?'active':''}`)}</div></div>${displayed.length?displayed.map(t=>`<div class="care-task-wrap">${careFilter==='week'?`<span class="due-date">${t.due<today()?'已到期':dateText(t.due)}</span>`:''}${taskCard(t)}</div>`).join(''):empty('暂无养护待办','在植物档案中设置提醒。','add-plant','添加植物')}</section><aside><section class="tip-card"><div class="eyebrow">${icon('water')} CARE TIPS</div><h3>浇水与施肥</h3><p>浇水前检查盆土湿度。今天不用浇水时，可延后或跳过提醒。</p><p>施肥频率可在植物档案中设置，用量参考肥料说明。</p></section><section class="panel reminder-info"><h3>${icon('bell')} 提醒方式</h3><p>网页运行时可接收通知。关闭网页后的提醒，请导入手机日历。</p>${button('设置提醒 '+icon('arrow'),'view-settings','text-link')}<small>调整计划后，请重新导入日历。</small></section></aside></div>`;}
function libraryPage(){return `${heading('GROWING GUIDES','种植指南','查看常见蔬果的种植方法和养护要点。')}<div class="library-note">${icon('sun')} 室内种植时，留意窗边每天的直射光时长。</div><div class="library-grid">${Object.entries(catalog).filter(([k])=>k!=='custom').map(([key,p])=>`<article class="guide-card"><div class="guide-cover"><img src="./assets/${key}.svg" alt="${p.name}插画" loading="lazy"><span>${categories[p.category]}</span></div><div class="guide-body"><div class="eyebrow">${p.en}</div><h2>${p.name}</h2><p>${p.hint}</p><div class="guide-actions">${button('养护指南 '+icon('arrow'),'guide','text-link',`data-species="${key}"`)}${button(icon('plus')+' 想种','add-template','btn btn-small',`data-species="${key}"`)}</div></div></article>`).join('')}</div>`;}
function settingsPage(){return `${heading('SETTINGS','花园设置','管理花园信息、提醒和备份。')}<div class="settings-grid"><section class="panel"><h2>我的花园</h2><form id="settings-form"><label>花园名字<input name="gardenName" value="${esc(state.settings.gardenName)}" maxlength="60" required></label><label>城市 / 花园位置<input name="location" value="${esc(state.settings.location)}" maxlength="160" placeholder="例如：悉尼 · 客厅窗边"></label><div class="form-row"><label>每日光照（小时）<input type="number" name="lightHours" min="0" max="24" step="0.5" value="${state.settings.lightHours??''}" placeholder="尚未记录"></label><label>日历提醒时间<input type="time" name="reminderTime" value="${state.settings.reminderTime||'09:00'}" required></label></div><p class="form-help">日历提醒使用手机或电脑的当地时间。</p><button class="btn btn-primary" type="submit">保存设置</button></form></section><section class="panel"><h2>提醒与日历</h2><div class="settings-action"><div><h3>浏览器通知</h3><p>${state.settings.notifications?'已开启 · 仅在网页运行时提醒':'尚未开启'}</p></div>${button(state.settings.notifications?'关闭':'开启通知','notifications','btn btn-outline')}</div><div class="settings-action"><div><h3>手机日历提醒</h3><p>导出未来 30 天的水分 / 施肥检查。</p></div>${button(icon('download')+' 导出','calendar','btn btn-outline')}</div><div class="info-note">导入后，在手机日历中开启通知。调整养护计划后，删除旧计划并重新导入。</div></section><section class="panel"><h2>数据备份</h2><p class="muted">记录和照片保存在当前浏览器。手机和电脑各自保存，换设备时可导入备份。</p><div class="backup-actions">${button(icon('download')+' 导出完整备份','export','btn btn-primary')}${button(icon('upload')+' 恢复备份','import','btn btn-outline')}</div><div class="backup-actions">${button('合并日记包','merge-journal','btn btn-outline')}${button('导出上次合并前的备份','before-import','text-link')}</div><p class="form-help">备份包含植物、日记、照片和设置。清除网站数据前请先导出。</p></section><section class="panel about-panel"><span class="brand-mark">${icon('sprout')}</span><h2>一方小院</h2><p>Sprout Garden 1.1</p><p class="small muted">家庭种植记录与养护管理</p><a class="text-link" href="https://github.com/LiqianYOUY/sprout-garden" target="_blank" rel="noopener noreferrer">查看项目源码 ${icon('arrow')}</a></section></div>`;}

function openDialog(title,body,{wide=false}={}){const dialog=$('#modal');dialog.scrollTop=0;dialog.className=wide?'wide':'';dialog.innerHTML=`<div class="dialog-top"><div><span class="eyebrow">SPROUT GARDEN</span><h2 id="modal-title">${title}</h2></div>${button(icon('close'),'close-dialog','icon-button',`aria-label="关闭窗口"`)}</div>${body}`;if(!dialog.open)dialog.showModal();document.body.classList.add('modal-open');}
function closeDialog(){$('#modal').close();document.body.classList.remove('modal-open');dialogPhoto='';}
$('#modal').addEventListener('close',()=>document.body.classList.remove('modal-open'));
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog();}});
function photoField(photo=''){return `<label class="photo-upload"><input type="file" name="photo" id="photo-input" accept="image/jpeg,image/png,image/webp"><span id="photo-preview">${photo?`<img src="${esc(photo)}" alt="已选照片">`:icon('camera')}</span><span><strong>添加照片</strong><small>JPG、PNG 或 WebP · 自动压缩存储</small></span></label>${photo?button('移除照片','remove-photo','mini-text'):''}`;}
function plantForm(id=null,species='custom',start=false,planned=false){
 const original=id?state.plants.find(p=>p.id===id):null;if(id&&!original)return;
 const p=original?{...original}:{name:species==='custom'?'':catalog[species].name,species,category:catalog[species].category,status:planned?'planned':'growing',stage:'seedling',plantedAt:planned?'':today(),location:state.settings.location||'',method:'pot',potSize:'',drainage:true,notes:'',photo:'',waterEvery:catalog[species].waterEvery,feedEvery:0,nextWater:planned?'':today(),nextFeed:''};
 if(start){p.status='growing';p.plantedAt=today();p.nextWater=today();if(p.feedEvery)p.nextFeed=addDays(today(),p.feedEvery);p.stage='seedling';}
 dialogPhoto=p.photo||'';
 openDialog(start?'开始种植':id?'编辑植物档案':'添加植物',`<form id="plant-form" data-id="${esc(id||'')}"><div class="form-row"><label>植物类型<select name="species" id="species-select">${Object.entries(catalog).map(([key,v])=>`<option value="${key}" ${p.species===key?'selected':''}>${v.name} · ${v.en}</option>`).join('')}</select></label><label>植物名字 / 品种<input name="name" value="${esc(p.name)}" placeholder="例如：草莓 / Albion" maxlength="80" required></label></div><div class="form-row"><label>分类<select name="category">${Object.entries(categories).map(([k,v])=>`<option value="${k}" ${p.category===k?'selected':''}>${v}</option>`).join('')}</select></label><label>种植状态<select name="status" id="status-select"><option value="growing" ${p.status==='growing'?'selected':''}>正在种植</option><option value="planned" ${p.status==='planned'?'selected':''}>待种清单</option>${p.status==='archived'?'<option value="archived" selected>已归档</option>':''}</select></label></div><div class="form-row"><label>开始种植日期<input type="date" name="plantedAt" max="${today()}" value="${esc(p.plantedAt)}"></label><label>生长阶段<select name="stage">${Object.entries(stages).map(([k,v])=>`<option value="${k}" ${p.stage===k?'selected':''}>${v}</option>`).join('')}</select></label></div><label>种植位置<input name="location" value="${esc(p.location)}" maxlength="160" placeholder="例如：客厅向阳的窗边"></label><div class="form-row"><label>种植方式<select name="method"><option value="pot" ${p.method==='pot'?'selected':''}>盆栽</option><option value="ground" ${p.method==='ground'?'selected':''}>地栽</option><option value="water" ${p.method==='water'?'selected':''}>水培</option></select></label><label>花盆大小 / 容量<input name="potSize" value="${esc(p.potSize)}" maxlength="80" placeholder="例如：直径 18 cm"></label></div><label class="check-label"><input type="checkbox" name="drainage" ${p.drainage?'checked':''}>容器有排水孔</label><div class="form-divider"><h3>${icon('water')} 养护提醒</h3><p>设置水分检查和施肥的间隔。</p></div><div class="form-row"><label>每隔几天检查水分<input type="number" name="waterEvery" min="1" max="60" step="1" value="${p.waterEvery}" required></label><label>下次检查水分<input type="date" name="nextWater" value="${esc(p.nextWater)}"></label></div><div class="form-row"><label>施肥间隔（天，0 为关闭）<input type="number" name="feedEvery" min="0" max="365" step="1" value="${p.feedEvery}" required></label><label>下次施肥检查<input type="date" name="nextFeed" value="${esc(p.nextFeed)}"></label></div><label>种植备注<textarea name="notes" maxlength="4000" rows="3" placeholder="记录植物来源、用土或种植计划">${esc(p.notes)}</textarea></label>${photoField(p.photo)}<p class="form-error" role="alert"></p><div class="dialog-actions">${button('取消','close-dialog','btn btn-outline')}<button type="submit" class="btn btn-primary">${start?'开始种植':id?'保存修改':'添加到我的花园'}</button></div></form>`);
}
function detailDialog(id){const p=state.plants.find(p=>p.id===id);if(!p)return;const pr=profile(p);const entries=sortedEntries().filter(e=>e.plantId===id);openDialog(esc(p.name),`<div class="detail-head"><img src="${esc(art(p))}" alt="${esc(p.name)}"><div><div class="eyebrow">${pr.en}</div><span class="badge">${p.status==='planned'?'准备种植':p.status==='archived'?'已归档':stages[p.stage]}</span><p>${esc(pr.hint)}</p><dl><div><dt>种植位置</dt><dd>${esc(p.location||'尚未填写')}</dd></div><div><dt>种植日期</dt><dd>${esc(p.plantedAt||'未填写')}</dd></div><div><dt>方式 / 容器</dt><dd>${({pot:'盆栽',ground:'地栽',water:'水培'})[p.method]}${p.potSize?' · '+esc(p.potSize):''}</dd></div><div><dt>检查水分</dt><dd>每 ${p.waterEvery} 天${p.status==='growing'&&p.nextWater?' · 下次 '+dateText(p.nextWater):''}</dd></div><div><dt>排水孔</dt><dd>${p.drainage?'有':'未勾选'}</dd></div></dl></div></div>${p.notes?`<div class="detail-notes">${esc(p.notes)}</div>`:''}<div class="detail-actions">${p.status==='planned'?button(icon('sprout')+' 开始种植','start-plant','btn btn-primary',`data-id="${esc(id)}"`):button(icon('plus')+' 记录生长','plant-entry','btn btn-primary',`data-id="${esc(id)}"`)}${button(icon('edit')+' 编辑档案','edit-plant','btn btn-outline',`data-id="${esc(id)}"`)}${button('养护指南','guide','btn btn-outline',`data-species="${p.species}"`)}</div><h3 class="detail-section-title">生长记录 <span>${entries.length}</span></h3>${entries.length?entries.map(e=>entryCard(e)).join(''):'<p class="muted">暂无记录。</p>'}${p.status!=='archived'?`<div class="archive-row">${button(icon('archive')+' 归档这株植物','archive-plant','mini-text',`data-id="${esc(id)}"`)}<small>保留日记与照片，停止后续提醒。</small></div>`:''}`,{wide:true});}
function entryForm(plantId='',id=null){
  const old=id?state.entries.find(e=>e.id===id):null;
  if(id&&!old)return;
  const chosen=plantId||(view==='journal'&&state.plants.find(p=>p.id===journalFilter)?.id)||state.plants.find(p=>p.status==='growing')?.id||state.plants[0]?.id;
  const e=old||{plantId:chosen||'',date:journalDate&&journalDate<=today()?journalDate:today(),type:chosen&&(plantId||view!=='journal'||journalFilter!==':garden')?'note':'garden'};
  openDialog(old?'编辑记录':'添加记录',buildEntryForm(state.plants,e));
  syncFields($('#entry-form'));
}
function guideDialog(species){const p=catalog[species]||catalog.custom;openDialog(p.name+' · 种植指南',`<div class="guide-detail"><img src="./assets/${catalog[species]?species:'custom'}.svg" alt="${p.name}插画"><div class="eyebrow">${p.latin}</div><h3>${p.tag}</h3><p>${p.hint}</p><ol class="guide-steps">${p.steps.map(s=>`<li>${s}</li>`).join('')}</ol>${p.source?`<a class="text-link guide-source" href="${p.source}" target="_blank" rel="noopener noreferrer">参考：${p.sourceLabel} ${icon('arrow')}</a>`:''}${button(icon('plus')+' 加入待种清单','add-template','btn btn-primary',`data-species="${species}"`)}</div>`);}

async function commit(next,message,close=true,backupBeforeImport=false){if(busy)return false;busy=true;document.body.classList.add('saving');try{state=await saveState(next,{backupBeforeImport});if(close)closeDialog();render();channel?.postMessage('saved');if(message)toast(message);return true;}catch(err){console.error('Save failed',err);const error=$('#modal[open] .form-error');if(error)error.textContent='保存失败：'+err.message;else toast('保存失败：'+err.message);return false;}finally{busy=false;document.body.classList.remove('saving');}}
async function handlePlantForm(form){const f=new FormData(form);const id=form.dataset.id;const old=state.plants.find(p=>p.id===id);const status=f.get('status');let plantedAt=f.get('plantedAt');if(status==='growing'&&!plantedAt&&(!old||old.status!=='growing'||old.plantedAt)){$('.form-error',form).textContent='请填写开始种植日期。';return;}const nextWater=f.get('nextWater');const feedEvery=Number(f.get('feedEvery'));if(status==='growing'&&!nextWater){$('.form-error',form).textContent='请填写下次检查水分的日期。';return;}const plant={id:id||uid(),name:f.get('name').trim(),species:f.get('species'),category:f.get('category'),status,stage:f.get('stage'),plantedAt,location:f.get('location').trim(),method:f.get('method'),potSize:f.get('potSize').trim(),drainage:f.get('drainage')==='on',notes:f.get('notes').trim(),photo:dialogPhoto,waterEvery:Number(f.get('waterEvery')),feedEvery,nextWater:status==='growing'?nextWater:'',nextFeed:status==='growing'&&feedEvery?(f.get('nextFeed')||addDays(today(),feedEvery)):'',createdAt:old?.createdAt||new Date().toISOString()};if(!plant.name){$('.form-error',form).textContent='请输入植物名称。';return;}let entries=state.entries;if(old&&old.stage!==plant.stage){entries=[...entries,{id:uid(),plantId:plant.id,type:'stage',date:today(),text:`生长阶段更新为：${stages[plant.stage]}`,photo:'',height:null,weight:null,createdAt:new Date().toISOString()}];}await commit({...state,plants:old?state.plants.map(p=>p.id===id?plant:p):[...state.plants,plant],entries},'植物已保存。');}
async function handleEntryForm(form){
  const id=form.dataset.id;
  const old=state.entries.find(e=>e.id===id);
  let entry;
  try { entry=entryFromForm(form,old); }
  catch(err){ $('.form-error',form).textContent=err.message; return; }
  const plants=state.plants.map(p=>{
    if(old||p.id!==entry.plantId)return p;
    if(entry.type==='stage')return {...p,stage:form.elements.stage.value};
    if(entry.type==='sow'&&p.status==='planned'){
      return {...p,status:'growing',stage:'seed',plantedAt:entry.date,nextWater:today()};
    }
    if(p.status!=='growing'||!['water','feed'].includes(entry.type))return p;
    const water=entry.type==='water';
    const interval=water?p.waterEvery:p.feedEvery;
    if(!interval||state.entries.some(e=>e.plantId===p.id&&e.type===entry.type&&e.date>entry.date))return p;
    return {...p,[water?'nextWater':'nextFeed']:addDays(entry.date,interval)};
  });
  const entries=old?state.entries.map(e=>e.id===id?entry:e):[...state.entries,entry];
  const saved=await commit({...state,plants,entries},'记录已保存。');
  if(saved&&view==='journal'){
    if(journalFilter!=='all'&&journalFilter!==(entry.plantId||':garden'))journalFilter='all';
    go(journalDate?'journal/'+entry.date:'journal');
  }
}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);}
function selectArchive(){
  const input=$('#journal-file');
  input.value='';
  input.onchange=async()=>{
    const file=input.files[0];
    if(!file)return;
    try {
      const record=await readGardenArchive(file);
      const base=state;
      const plan=buildJournalMerge(base,record);
      for(const photo of record.comparison?.photos||[]){
        const image=new Image();
        image.src=photo.photo;
        try{await image.decode();}
        catch{throw new Error('对比照片无法显示，请检查原图。');}
      }
      if($('#modal').open||state!==base)throw new Error('页面已更新，请重新选择日记包。');
      openDialog('合并日记包',previewJournal(base,record,plan));
      const preview=$('#merge-preview');
      if(!preview)return;
      $('[data-action="confirm-merge"]',preview).addEventListener('click',async()=>{
        if(busy||!preview.closest('dialog[open]'))return;
        try{
          if(state!==base)throw new Error('花园已更新，请重新选择日记包。');
          const links=Object.fromEntries([...preview.querySelectorAll('select[data-link]')].map(el=>[el.dataset.link,el.value]));
          const result=buildJournalMerge(base,record,links);
          if(!result.added)return closeDialog();
          if(await commit(result.state,'已合并 '+result.added+' 条记录。',true,true)){
            journalFilter='all';
            go('journal/'+record.date);
          }
        }catch(err){$('.form-error',preview).textContent=err.message;}
      });
    }catch(err){toast('无法合并：'+err.message);}
  };
  input.click();
}

async function previousBackup(){
  try {
    const saved=await loadImportBackup();
    if(!saved)return toast('还没有合并过日记包。');
    download('sprout-before-merge-'+saved.createdAt.slice(0,10)+'.json',JSON.stringify(saved.state,null,2),'application/json');
    toast('已导出上次合并前的备份。');
  }catch(err){toast(err.message);}
}

async function importBackup(){const input=$('#backup-file');input.value='';input.onchange=async()=>{const file=input.files[0];if(!file)return;try{if(file.size>60*1024*1024)throw new Error('备份超过 60 MB，请拆分照片后重试。');const imported=validateBackup(JSON.parse(await file.text()));openDialog('导入备份',`<p>备份中有 <strong>${imported.plants.length}</strong> 株植物、<strong>${imported.entries.length}</strong> 条生长记录。</p><div class="info-note">恢复备份会替换全部数据。要追加日记，请取消并选择“合并日记包”。</div><div class="dialog-actions">${button('先导出当前备份','export','btn btn-outline')}${button('确认恢复备份','confirm-import','btn btn-primary')}</div>`);$('#modal').querySelector('[data-action="confirm-import"]').addEventListener('click',()=>commit(imported,'备份已导入。'));}catch(err){toast('无法导入：'+err.message);}};input.click();}
async function compressPhoto(file){if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('请使用 JPG、PNG 或 WebP 图片。');if(file.size>20*1024*1024)throw new Error('图片超过 20 MB，请选择小一点的照片。');const bitmap=await createImageBitmap(file);const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const result=canvas.toDataURL('image/jpeg',0.8);if(result.length>2*1024*1024)throw new Error('压缩后图片仍太大，请换一张。');return result;}
async function notifyDue(){if(!state?.settings.notifications||!('Notification'in window)||Notification.permission!=='granted')return;const tasks=getTasks(state);if(!tasks.length)return;const key=today()+':'+tasks.map(t=>t.id+':'+t.due).join(',');if(key===notificationKey)return;notificationKey=key;const text=`今天有 ${tasks.length} 项养护待办。`;try{if('serviceWorker'in navigator){const reg=await navigator.serviceWorker.ready;await reg.showNotification('一方小院 · 养护提醒',{body:text,icon:'./assets/icon.svg',tag:'sprout-due'});}else new Notification('一方小院',{body:text,tag:'sprout-due'});}catch{toast('当前浏览器不支持系统通知，可以改用日历提醒。');}}

document.addEventListener('click',async e=>{const target=e.target.closest('[data-action]');if(!target||busy)return;const {action,id,species,filter}=target.dataset;
 if(action==='close-dialog')return closeDialog();
 if(action==='add-plant')return plantForm();
 if(action==='add-template')return plantForm(null,species,false,true);
 if(action==='start-plant')return plantForm(id,'custom',true);
 if(action==='edit-plant')return plantForm(id);
 if(action==='detail')return detailDialog(id);
 if(action==='guide')return guideDialog(species);
 if(action==='new-entry')return entryForm();
 if(action==='plant-entry')return entryForm(id);
 if(action==='edit-entry')return entryForm('',id);
 if(action==='filter-garden'){gardenFilter=filter;render();return;}
 if(action==='view-care')return go('care');
 if(action==='view-settings')return go('settings');
 if(action==='care-today'||action==='care-week'){careFilter=action==='care-today'?'today':'week';render();return;}
 if(action==='view-photo'){
   const e=state.entries.find(x=>x.id===id);
   if(e)openDialog('查看原图',photoDetail(e,Number(target.dataset.index)),{wide:true});
   return;
 }
 if(action==='open-day'){
   e.preventDefault();
   if($('#modal').open)closeDialog();
   journalFilter='all';
   return go('journal/'+target.dataset.date);
 }
 if(action==='merge-journal')return selectArchive();
 if(action==='before-import')return previousBackup();
 if(action==='clear-filter'){journalFilter='all';go('journal');return;}
 if(action==='remove-entry-photo'){
   const field=target.closest('.photo-slot');
   $('input',field).value='';
   $('img',field)?.remove();
   target.hidden=true;
   return;
 }
 if(action==='remove-photo'){dialogPhoto='';$('#photo-preview').innerHTML=icon('camera');target.remove();return;}
 if(action==='archive-plant'){const p=state.plants.find(p=>p.id===id);openDialog('归档植物',`<p>归档「${esc(p.name)}」后，会保留所有日记与照片，并停止提醒。你可以在“已归档”里重新开始种植。</p><div class="dialog-actions">${button('取消','close-dialog','btn btn-outline')}${button('确认归档','confirm-archive','btn btn-primary',`data-id="${esc(id)}"`)}</div>`);return;}
 if(action==='confirm-archive')return commit({...state,plants:state.plants.map(p=>p.id===id?{...p,status:'archived'}:p)},'植物已归档。');
 if(['complete-task','snooze-task','skip-task'].includes(action)){const task=getTasks(state,addDays(today(),6)).find(t=>t.id===id&&t.due===target.dataset.due);if(!task||task.due>today()){render();return;}const next=completeTask(state,task,{date:today(),action:action==='complete-task'?'complete':action==='snooze-task'?'snooze':'skip'});return commit(next,action==='complete-task'?'已记录，下次提醒已更新。':action==='snooze-task'?'已延后到明天。':'已跳过，下次提醒已更新。',false);}
 if(action==='export'){download(`sprout-garden-${today()}.json`,JSON.stringify(state,null,2),'application/json');toast('备份已导出。');return;}
 if(action==='import')return importBackup();
 if(action==='calendar'){if(!state.plants.some(p=>p.status==='growing')){toast('先开始种植并设置提醒，再导出日历。');return;}download('sprout-care-'+today()+'.ics',calendarICS(state),'text/calendar;charset=utf-8');toast('日历已导出。请打开文件，导入手机日历并开启提醒。');return;}
 if(action==='notifications'){if(state.settings.notifications)return commit({...state,settings:{...state.settings,notifications:false}},'已关闭网页提醒。',false);if(!('Notification'in window)){toast('此浏览器不支持通知，请使用手机日历提醒。');return;}const permission=await Notification.requestPermission();if(permission==='granted'){await commit({...state,settings:{...state.settings,notifications:true}},'网页运行时会提醒到期养护。',false);notifyDue();}else toast('通知权限未开启，可使用日历提醒。');}
});
document.addEventListener('submit',async e=>{const form=e.target;if(!['plant-form','entry-form','settings-form'].includes(form.id))return;e.preventDefault();if(busy||form.dataset.photoLoading==='true'||form.querySelector('[aria-busy=true]'))return;if(form.id==='plant-form')return handlePlantForm(form);if(form.id==='entry-form')return handleEntryForm(form);const f=new FormData(form);const settings={...state.settings,gardenName:f.get('gardenName').trim(),location:f.get('location').trim(),reminderTime:f.get('reminderTime')};if(f.get('lightHours')!=='')settings.lightHours=Number(f.get('lightHours'));else delete settings.lightHours;return commit({...state,settings},'花园设置已保存。',false);});
document.addEventListener('input',e=>{if(e.target.id==='plant-search'){search=e.target.value;const pos=e.target.selectionStart;render();const input=$('#plant-search');input.focus();try{input.setSelectionRange(pos,pos);}catch{}}});
document.addEventListener('change',async e=>{const input=e.target;if(input.id==='journal-filter'){journalFilter=input.value;render();}
 if(input.closest('#entry-form')){
   if(input.matches('select,input[type=checkbox]'))syncFields(input.form);
   if(input.matches('input[type=file]'))await changePicture(input,compressPhoto);
   return;
 }
 if(input.id==='journal-date'){go(input.value?'journal/'+input.value:'journal');return;}
 if(input.id==='species-select'){const p=catalog[input.value];const form=input.form;form.elements.name.value=input.value==='custom'?'':p.name;form.elements.category.value=p.category;form.elements.waterEvery.value=p.waterEvery;}
 if(input.id==='photo-input'&&input.files[0]){const form=input.form;const token=Symbol();form.photoToken=token;form.dataset.photoLoading='true';const submit=form.querySelector('[type="submit"]');submit.disabled=true;try{const photo=await compressPhoto(input.files[0]);if(!form.isConnected||form.photoToken!==token)return;dialogPhoto=photo;$('#photo-preview',form).innerHTML=`<img src="${esc(dialogPhoto)}" alt="已选照片">`;if(!form.querySelector('[data-action="remove-photo"]'))form.querySelector('.photo-upload').insertAdjacentHTML('afterend',button('移除照片','remove-photo','mini-text'));}catch(err){if(form.isConnected){toast('照片无法读取，请选择有效的 JPG、PNG 或 WebP 图片。');input.value='';}}finally{if(form.photoToken===token){form.dataset.photoLoading='false';submit.disabled=false;}}}
});
window.addEventListener('hashchange',()=>{const page=location.hash.slice(1);if(page==='content'){$('#content')?.focus();return;}readRoute();closeDialog();render();window.scrollTo({top:0});});
channel?.addEventListener('message',async()=>{if(busy)return;if($('#modal').open||view==='settings'){toast('另一页面更新了花园；请保留当前输入，刷新后继续编辑。');return;}try{state=await loadState();render();}catch{toast('读取更新失败，请刷新重试。');}});
window.addEventListener('online',()=>toast('网络已连接。'));
try{state=await loadState();ready=true;readRoute();render();}catch(err){$('#app').innerHTML=`<div class="startup-error"><span class="brand-mark">${icon('sprout')}</span><h1>暂时无法打开花园记录</h1><p>请检查浏览器的网站存储权限后重试。</p><p>${esc(err.message)}</p><button class="btn btn-primary" onclick="location.reload()">重新打开</button></div>`;}
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').then(()=>notifyDue()).catch(()=>console.warn('Offline cache unavailable'));
setInterval(()=>{if(!ready)return;if(today()!==lastDate){lastDate=today();if(!$('#modal').open)render();}notifyDue();},60000);
