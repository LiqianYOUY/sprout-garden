const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
 sprout:'M12 22v-9M12 13C5 14 3 9 3 4c6 0 10 3 9 9Zm0-3c0-6 4-9 9-9 0 6-3 9-9 9Z',
 home:'m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z M9 21v-8h6v8',
 leaf:'M20 3C9 1 2 6 4 14s15 10 16-11ZM5 20 15 10',
 book:'M12 5v16M3 3c4 0 7 1 9 3 2-2 5-3 9-3v16c-4 0-7 0-9 2-2-2-5-2-9-2Z',
 bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
 grid:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
 plus:'M12 5v14M5 12h14',arrow:'M5 12h14m-5-5 5 5-5 5',check:'m5 12 4 4L19 6',
 water:'M12 2C9 6 4 11 4 15a8 8 0 0 0 16 0c0-4-5-9-8-13ZM8 15c0 3 2 4 4 4',
 sun:'M12 3V1m0 22v-2M3 12H1m22 0h-2M5 5 3 3m18 18-2-2M5 19l-2 2M21 3l-2 2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
 settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM9 2h6l1 3 3 1 3 3v6l-3 1-1 3-3 3H9l-1-3-3-1-3-3V9l3-1 1-3Z',
 calendar:'M4 5h16v16H4ZM8 2v6m8-6v6M4 10h16',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
 close:'m6 6 12 12M6 18 18 6',download:'M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5',upload:'M12 16V4m-5 5 5-5 5 5M3 16v5h18v-5',
 camera:'M3 7h4l2-3h6l2 3h4v14H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
 edit:'m15 4 5 5M4 20l5-1L21 7l-5-5L4 14ZM3 22h18',clock:'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
 harvest:'M7 8c-9 0-5 14 1 14 3-2 5-2 8 0 6 0 10-14 1-14-2 0-3 1-5 1s-3-1-5-1ZM12 9V3m0 3c0-4 3-5 6-4 0 3-3 4-6 4Z',
 pin:'M12 22s8-8 8-14A8 8 0 0 0 4 8c0 6 8 14 8 14ZM15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
 heart:'M12 21 3 12C-3 4 8-1 12 6c4-7 15-2 9 6Z',info:'M12 11v6m0-10v.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
 archive:'M3 3h18v5H3ZM5 8v13h14V8M9 12h6'
};
const icon = (name, cls='') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.leaf}"/></svg>`;
const button=(label,action,cls='btn',extra='')=>`<button type="button" class="${cls}" data-action="${action}" ${extra}>${label}</button>`;

export {esc, icon, button};
