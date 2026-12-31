
const MODULE = 'regenSplice';

const DEFAULTS = {
    binds: { chat: {}, char: {} },
    themeNotes: {},
    themeHome: '',
    themeAuto: '',
    schHome: null,
    wiHome: {},
    comboHome: null,
    trcOn: false,
    trcTags: '',
    trcHard: true,
    enabled: true,
    maxKeep: 20,
    ball: true,
    ballSize: 46,
    ballPos: null,
    ballDock: '',
    ballImage: '',
    ballImageSize: 600,
    ballShape: 'square',
    splitRatio: 0.4,
    panelWidth: 720,
    panelHeight: 94,
    panelSide: 'bottom',
    ballOpacity: 100,
    ballSpot: 'float',
    barIcon: '',
    sideWidth: 420,
    editFont: 15,
    accent: '',
    panelBg: '',
    panelText: '',
    dim: 45,
    pzRatio: 0.45,
    pzWideRatio: 0.5,
    pzSchemes: {},
    pzRadio: {},
    snapKeep: 30,
    lastKind: 'msg',
    bzTab: 'seg',
    bzLib: [],
    rxView: 'html',
    cpRecent: [],
    cpSaved: [],
    findExclude: '',
    readerBody: 'content',
    libMax: 500,

    versionChip: true,
    tapEdit: true,
    selectGuard: true,
    editBodyOnly: true,
    branchChip: true,
    branchNotes: {},
    branchRenames: {},
    jumpBar: true,
    holdScroll: true,
    wiByDepth: false,

    pzDividers: '',
    pzRulesByPreset: {},
    personaFav: [],
    apiList: [],
    retryOn: false,
    imeGuard: true,
    jumpGuard: true,
    fmtFix: true,
    welcomeSort: true,
    welcomeNoAsst: true,
    tocRules: [],
    selMerge: true,
    fastOpen: true,
    fastFirst: 8,
    fastTarget: 0,
    fastMig: false,
    retryMig: false,
    retryTimes: 2,
    retryDelay: 3,
    retryNextApi: false,
};

const ctx = () => SillyTavern.getContext();

function settings() {
    const es = ctx().extensionSettings;
    if (!es[MODULE] || typeof es[MODULE] !== 'object') es[MODULE] = {};
    const s = es[MODULE];
    for (const k of Object.keys(DEFAULTS)) {
        if (!(k in s)) s[k] = DEFAULTS[k] && typeof DEFAULTS[k] === 'object' ? structuredClone(DEFAULTS[k]) : DEFAULTS[k];
    }
    return s;
}

function pruneSettings() {
    const s = settings();
    if (!s.retryMig) {
        s.retryMig = true;
        s.retryOn = false;
    }
    const old = Object.keys(s).filter(k => !Object.hasOwn(DEFAULTS, k));
    if (!old.length) return ctx().saveSettingsDebounced();
    for (const k of old) delete s[k];
    ctx().saveSettingsDebounced();
}

let pending = null;

function onGenStarted(type, _opts, dryRun) {
    if (dryRun || type === 'quiet') return;
    pending = null;
    if (type !== 'regenerate' || !settings().enabled) return;

    const chat = ctx().chat;
    const last = chat[chat.length - 1];
    if (!last || last.is_user || last.is_system) return;

    const sid = Number.isInteger(last.swipe_id) ? last.swipe_id : 0;
    const swipes = Array.isArray(last.swipes) && last.swipes.length ? [...last.swipes] : [last.mes];
    swipes[sid] = last.mes;

    const info = Array.isArray(last.swipe_info) ? structuredClone(last.swipe_info) : [];
    while (info.length < swipes.length) info.push({ send_date: last.send_date, extra: {} });

    pending = { chat, chatId: favChatId(), index: chat.length - 1, swipes, info, msg: structuredClone(last) };
}

function onCharRendered(messageId) {
    if (!pending || pending.chat !== ctx().chat || pending.chatId !== favChatId()) return;
    const id = Number(messageId);
    if (id !== pending.index) return;

    const c = ctx();
    const msg = c.chat[id];
    if (!msg || msg.is_user) return;

    const p = pending;
    pending = null;

    const newText = msg.mes;
    const newInfo = msg.swipe_info?.[msg.swipe_id ?? 0] ?? { send_date: msg.send_date, extra: structuredClone(msg.extra || {}) };

    const swipes = [];
    const info = [];
    p.swipes.forEach((t, i) => {
        if (t !== newText && !swipes.includes(t)) {
            swipes.push(t);
            info.push(p.info[i]);
        }
    });
    swipes.push(newText);
    info.push(newInfo);

    const max = Math.max(2, parseInt(settings().maxKeep) || DEFAULTS.maxKeep);
    while (swipes.length > max) {
        swipes.shift();
        info.shift();
    }

    msg.swipes = swipes;
    msg.swipe_info = info;
    msg.swipe_id = swipes.length - 1;

    refreshSwipeUI(id, msg);
    const chat = c.chat;
    setTimeout(() => {
        if (ctx().chat === chat) Promise.resolve(ctx().saveChat()).catch(error => console.warn('[重生成拼接] 保存旧版本失败', error));
    }, 1500);
}

function onGenEnded() {
    const p = pending;
    if (!p) return;
    setTimeout(async () => {
        if (pending !== p) return;
        pending = null;
        const c = ctx();
        if (c.chat !== p.chat || favChatId() !== p.chatId || c.chat.length !== p.index) return;
        c.chat.push(p.msg);
        try {
            if (await c.saveChat() === false) throw new Error('聊天保存失败');
        } catch (error) {
            if (p.chat.at(-1) === p.msg) p.chat.pop();
            console.error('[重生成拼接] 恢复上一版回复失败', error);
            toastr.error('未能恢复上一版回复');
            return;
        }
        if (ctx().chat === p.chat) c.addOneMessage(p.msg);
        toastr.info('生成未完成，已恢复上一版回复');
    }, 500);
}

function refreshSwipeUI(id, msg) {
    updateVersionChip(id);
    const $mes = $(`#chat .mes[mesid="${id}"]`);
    $mes.find('.swipes-counter').text(`${msg.swipe_id + 1}/${msg.swipes.length}`);
    if (msg.swipes.length > 1 && id === ctx().chat.length - 1) {
        $mes.find('.swipe_left').css('display', 'flex');
        $mes.find('.swipe_right').css('display', 'flex');
    }
}

const BTN_HTML = '<button type="button" title="收藏这一楼" aria-label="收藏这一楼" class="mes_button rs_fav_btn fa-regular fa-star"></button>';
const UNDO_LIMIT = 100;
const TYPING_PAUSE = 800;

const CHAR_FIELDS = [
    ['description', '描述', '#description_textarea', false],
    ['personality', '性格', '#personality_textarea', false],
    ['scenario', '场景', '#scenario_pole', false],
    ['first_mes', '开场白', '#firstmessage_textarea', false],
    ['mes_example', '对话示例', '#mes_example_textarea', false],
    ['system_prompt', '系统提示词', '#system_prompt_textarea', true],
    ['post_history_instructions', '后置指令', '#post_history_instructions_textarea', true],
];

function injectButtons() {
    $('#message_template .mes_buttons .extraMesButtons, #chat .mes .extraMesButtons').each(function () {
        const menu = $(this);
        if (!menu.find('.rs_fav_btn').length) menu.prepend(BTN_HTML);
    });
}

function eachMatch(re, text, fn) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
        if (!m[0]) {
            re.lastIndex++;
            continue;
        }
        fn(m);
    }
}

function tagBlockRe(name, flags = 'gi') {
    const e = escapeRe(name);
    return new RegExp(`<${e}(?:\\s[^>]*)?>([\\s\\S]*?)(?:</${e}\\s*>|$)`, flags);
}

function previewText(text, max) {
    const one = (readerDisplay(text).text || String(text ?? '')).replace(/\s+/g, ' ').trim();
    return one.length > max ? one.slice(0, max) + '…' : one || '（空）';
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function fmtTime(t) {
    const d = new Date(t);
    const p = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function splitSentences(line) {
    return line.match(/[^。！？!?…]*[。！？!?…]+[”’」』"']*|[^。！？!?…]+$/g) || [line];
}


let dbPromise = null;
let idbLastError = null;
function db() {
    if (!dbPromise) {
        dbPromise = new Promise((res, rej) => {
            const r = indexedDB.open('regenSplice', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('snaps');
            r.onsuccess = () => {
                const d = r.result;
                d.onclose = () => { dbPromise = null; };
                d.onversionchange = () => {
                    d.close();
                    dbPromise = null;
                };
                res(d);
            };
            r.onerror = () => rej(r.error);
            r.onblocked = () => rej(new Error('blocked'));
        }).catch(error => {
            dbPromise = null;
            throw error;
        });
    }
    return dbPromise;
}

async function dbRun(job) {
    let last;
    for (let i = 0; i < 2; i++) {
        try {
            return await job(await db());
        } catch (error) {
            last = error;
            if (error?.rsKeep) break;
            try { (await dbPromise)?.close(); } catch { }
            dbPromise = null;
        }
    }
    throw last;
}

async function idbGet(key) {
    try {
        return await dbRun(d => new Promise((res, rej) => {
            const q = d.transaction('snaps').objectStore('snaps').get(key);
            q.onsuccess = () => res(q.result || []);
            q.onerror = () => rej(q.error);
        }));
    } catch (e) {
        console.warn('[重生成拼接] 读取存储失败', e);
        return [];
    }
}

async function idbPut(key, value) {
    try {
        return await dbRun(d => new Promise((res, rej) => {
            const tx = d.transaction('snaps', 'readwrite');
            tx.objectStore('snaps').put(value, key);
            tx.oncomplete = () => res(true);
            tx.onerror = () => rej(tx.error);
            tx.onabort = () => rej(tx.error || new Error('abort'));
        }));
    } catch (e) {
        console.warn('[重生成拼接] 存储失败', e);
        idbLastError = e;
        return false;
    }
}

async function idbUpdate(key, transform) {
    try {
        return await dbRun(database => new Promise((resolve, reject) => {
            const tx = database.transaction('snaps', 'readwrite');
            const store = tx.objectStore('snaps');
            const read = store.get(key);
            let next;
            let mine = null;
            read.onsuccess = () => {
                try {
                    next = transform(read.result || []);
                    store.put(next, key);
                } catch (error) {
                    mine = error;
                    tx.abort();
                }
            };
            tx.oncomplete = () => resolve(next);
            tx.onabort = () => {
                if (mine) {
                    const e = mine instanceof Error ? mine : new Error(String(mine));
                    e.rsKeep = true;
                    reject(e);
                } else reject(tx.error || new Error('abort'));
            };
        }));
    } catch (error) {
        console.warn('[重生成拼接] 更新存储失败', error);
        idbLastError = error;
        return null;
    }
}

const idbWhy = () => {
    const n = idbLastError?.name || '';
    return n === 'QuotaExceededError' ? '浏览器存储空间满了' : n ? `浏览器存储出错：${n}` : '浏览器存储出错';
};

const unHtml = h => $('<div>').html(String(h ?? '')).text();
const BIN_KEY = 'bin';
const BIN_DAYS = 30;
const BIN_MAX = 300;
const BIN_PREVIEW = 60;
const BIN_TYPES = { preset: '预设', extset: '插件设置', ls: '本地存储', api: 'API', ext: '插件', theme: '主题', css: '美化 CSS', fav: '收藏', card: '角色卡', persona: '用户人设', chat: '聊天文件', mes: '楼层', book: '世界书', pz: '预设条目', wi: '世界书条目', rx: '正则', swipe: '楼层版本', ver: '★版本', snap: '存档' };

const activeBinItems = list => list.filter(item => item.time >= Date.now() - BIN_DAYS * 864e5);

async function binAll() {
    return activeBinItems(await idbGet(BIN_KEY));
}

async function binAdd(items) {
    const list = (Array.isArray(items) ? items : [items]).map(x => ({ id: pzUid(), time: Date.now(), ...x }));
    if (!list.length) return true;
    if (list.length > BIN_MAX) return false;
    return !!await idbUpdate(BIN_KEY, old => [...list, ...activeBinItems(old)].slice(0, BIN_MAX));
}

async function binDrop(ids) {
    const set = new Set(ids);
    return !!await idbUpdate(BIN_KEY, old => activeBinItems(old).filter(x => !set.has(x.id)));
}

const getSnaps = key => idbGet(key);
const getLib = () => idbGet('library');
const getVers = key => idbGet('ver:' + key);
async function addSnaps(key, before, after) {
    const max = Math.max(2, parseInt(settings().snapKeep) || DEFAULTS.snapKeep);
    const saved = await idbUpdate(key, list => {
        for (const text of [before, after]) {
            if (list.at(-1)?.text !== text) list.push({ time: Date.now(), text });
        }
        return list.slice(-max);
    });
    if (!saved) toastr.warning('正文已保存，编辑存档写入失败');
}

async function buildRefs(key, initial) {
    const refs = [{ label: '打开时', text: initial }];
    const [versions, snaps, original] = await Promise.all([
        getVers(key), getSnaps(key), key ? idbGet('editOriginal:' + key) : [],
    ]);
    if (typeof original[0] === 'string') refs.push({ label: '原版', text: original[0], originalVersion: true });
    versions.forEach(v => refs.push({ label: `★ ${v.name}`, text: v.text, verId: v.id }));
    for (let i = snaps.length - 1; i >= 0; i--) {
        const sn = snaps[i];
        refs.push({ label: `存档 ${fmtTime(sn.time)}`, text: sn.text, snapIdx: i, time: sn.time });
    }
    return refs;
}

async function askConfirm(msg) {
    const c = ctx();
    if (c.callGenericPopup && c.POPUP_TYPE) {
        const r = await c.callGenericPopup(msg, c.POPUP_TYPE.CONFIRM);
        return r === 1 || r === true;
    }
    return window.confirm(msg);
}

function rsMenu(title, items) {
    $('#rs_menu').remove();
    const $m = $(`<div id="rs_menu"><div class="rs_shelf_sheet_in"><div class="rs_shelf_sheet_top"><div><b>${escapeHtml(title)}</b></div></div><div class="rs_shelf_acts"></div></div></div>`);
    const $acts = $m.find('.rs_shelf_acts');
    for (const it of items.filter(Boolean)) {
        $('<div class="rs_shelf_act"></div>').toggleClass('rs_shelf_danger', !!it.danger).text(it.t).on('click', e => {
            e.stopPropagation();
            $m.remove();
            it.fn();
        }).appendTo($acts);
    }
    $('<div class="rs_shelf_act rs_shelf_cancel">取消</div>').on('click', () => $m.remove()).appendTo($acts);
    $m.on('click', e => { if (e.target === $m[0]) $m.remove(); });
    $('#rs_panel').append($m);
}

function ioPick(accept, multiple = false) {
    return new Promise(res => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = accept;
        inp.multiple = multiple;
        inp.style.display = 'none';
        const done = files => {
            inp.remove();
            res(files);
        };
        inp.addEventListener('change', () => done([...(inp.files || [])]), { once: true });
        inp.addEventListener('cancel', () => done([]), { once: true });
        document.body.append(inp);
        inp.click();
    });
}

const ioName = n => String(n || '未命名').replace(/[\\/:*?"<>|\n\r]+/g, '_').slice(0, 120);

async function ioSave(name, data, type = 'application/json') {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const file = new File([blob], ioName(name), { type: blob.type || type });
    const touch = navigator.maxTouchPoints > 1 || /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
    if (touch && navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file] });
            return true;
        } catch (e) {
            if (e?.name === 'AbortError') return false;
        }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
}

async function ioJson(file) {
    try { return JSON.parse(await file.text()); } catch { return null; }
}

const ioBase = f => String(f?.name || '').replace(/\.[^.]+$/, '').trim() || '导入';

async function ioFreeName(name, taken, what) {
    let n = String(name || '').trim() || '导入';
    while (taken(n)) {
        const next = await askInput(`已经有叫「${n}」的${what}了，换个名字：`, `${n} 导入`);
        if (next === null) return null;
        n = next.trim();
        if (!n) return null;
    }
    return n;
}

async function askInput(msg, def = '') {
    const c = ctx();
    if (c.callGenericPopup && c.POPUP_TYPE) {
        const r = await c.callGenericPopup(msg, c.POPUP_TYPE.INPUT, def);
        return typeof r === 'string' ? r : null;
    }
    return window.prompt(msg, def);
}

function splitBody(raw) {
    raw = String(raw ?? '');
    const whole = { pre: '', body: raw, post: '' };
    const name = tagNames(settings().readerBody)[0];
    if (!settings().editBodyOnly || !name) return whole;
    const e = escapeRe(name);
    const m = new RegExp(`(<${e}(?:\\s[^>]*)?>)([\\s\\S]*?)(</${e}\\s*>)`, 'i').exec(raw);
    if (!m) return whole;
    const lines = m[2].split('\n');
    const fixed = l => !l.trim() || /^\s*(?:<([A-Za-z_][\w-]*)[^>]*>[^<]*<\/\1\s*>|<\/?[A-Za-z_][\w-]*[^>]*>)\s*$/.test(l);
    let i = 0;
    while (i < lines.length && fixed(lines[i])) i++;
    let j = lines.length;
    while (j > i && fixed(lines[j - 1])) j--;
    if (i >= j) return whole;
    return {
        pre: raw.slice(0, m.index) + m[1] + (i ? lines.slice(0, i).join('\n') + '\n' : ''),
        body: lines.slice(i, j).join('\n'),
        post: (j < lines.length ? '\n' + lines.slice(j).join('\n') : '') + m[3] + raw.slice(m.index + m[0].length),
    };
}

function msgTarget(id) {
    const msg = ctx().chat[id];
    if (!msg) return null;
    const versions = Array.isArray(msg.swipes) && msg.swipes.length ? [...msg.swipes] : [msg.mes];
    const cur = Number.isInteger(msg.swipe_id) ? msg.swipe_id : 0;
    versions[cur] = msg.mes;
    let ref = cur > 0 ? cur - 1 : versions.length - 1;
    const chat = ctx().chat;
    const floors = chat
        .map((m, i) => ({ m, i }))
        .filter(({ m, i }) => i !== id && m && String(m.mes ?? '').trim())
        .sort((x, y) => Math.abs(x.i - id) - Math.abs(y.i - id) || y.i - x.i)
        .map(({ m, i }) => ({ label: `第 ${i} 楼 ${m.name || ''}${m.is_system ? '（已隐藏）' : ''}`, text: splitBody(m.mes).body, group: '其他楼层' }));
    if (versions.length === 1) ref = floors.length ? 1 : 0;
    const raw = msg.mes;
    const parts = splitBody(raw);
    return {
        kind: 'msg',
        id,
        draftKey: `msg:${ctx().getCurrentChatId?.() ?? ''}:${id}${parts.pre || parts.post ? ':body' : ''}`,
        subtitle: `第 ${id} 楼`,
        pickers: '',
        refs: [
            ...versions.map((t, i) => ({ label: `版本 ${i + 1}${i === cur ? '（当前）' : ''}`, text: splitBody(t).body, group: '这一楼的版本', swipe: i === cur || versions.length < 2 ? undefined : i, message: msg, rawSwipe: t })),
            ...floors,
        ],
        ref,
        initial: lf(parts.body),
        bodyOnly: !!(parts.pre || parts.post),
        saveLabel: '保存',
        closeAfterSave: true,
        save: text => saveMessage(id, parts.pre + text + parts.post, msg, raw, cur),
    };
}

const VERSION_PREVIEW = 60;

function versionCount(m) {
    return Array.isArray(m?.swipes) ? m.swipes.length : 0;
}

function mesEl(id) {
    return document.querySelector(`#chat .mes[mesid="${id}"]`);
}

function ensureChip(el, cls, html) {
    const old = el.querySelector(`.${cls}`);
    if (old) return $(old);
    const $chip = $(html);
    const host = el.querySelector('.ch_name') || el.querySelector('.mes_block') || el;
    if (host.classList.contains('ch_name')) host.append($chip[0]);
    else host.prepend($chip[0]);
    return $chip;
}

function updateVersionChip(id, el = mesEl(id)) {
    if (!el) return;
    const m = ctx().chat[id];
    const n = versionCount(m);
    if (!settings().versionChip || n < 2) {
        el.querySelector('.rs_vchip')?.remove();
        return;
    }
    const $chip = ensureChip(el, 'rs_vchip', '<span class="rs_vchip"><span class="rs_vchip_arrow" data-d="-1">‹</span><span class="rs_vchip_num"></span><span class="rs_vchip_arrow" data-d="1">›</span></span>');
    const cur = Number.isInteger(m.swipe_id) ? m.swipe_id : 0;
    $chip.find('.rs_vchip_num').text(`${cur + 1}/${n}`);
    $chip.attr('data-id', id);
}

function updateChipsOf(el) {
    const id = Number(el.getAttribute('mesid'));
    updateVersionChip(id, el);
    updateBranchChip(id, el);
    tyWrap(el.querySelector('.mes_text'));
}

function updateAllVersionChips() {
    document.querySelectorAll('#chat .mes[mesid]').forEach(updateChipsOf);
    favMarksSoon();
}

let chipsAllTimer = 0;
function updateAllSoon() {
    clearTimeout(chipsAllTimer);
    chipsAllTimer = setTimeout(() => {
        updateAllVersionChips();
        indentSplitAll();
    }, 250);
}

function updateChipsById(id) {
    const el = Number.isInteger(Number(id)) ? mesEl(Number(id)) : null;
    if (el) updateChipsOf(el);
    else updateAllVersionChips();
    favMarksSoon();
}

const BRANCH_CACHE_KEY = 'regenSplice:branchMain:v4';
const branchMainCache = new Map((() => {
    try {
        return Object.entries(JSON.parse(localStorage.getItem(BRANCH_CACHE_KEY) || '{}'));
    } catch {
        return [];
    }
})());

function saveBranchCache() {
    try {
        localStorage.setItem(BRANCH_CACHE_KEY, JSON.stringify(Object.fromEntries(branchMainCache)));
    } catch { }
}
let branchInfo = null;
let branchLoading = null;

async function apiPost(url, body) {
    try {
        return await fetch(url, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body) });
    } catch (e) {
        console.error('[重生成拼接] 请求失败', url, e);
        return null;
    }
}

async function postJson(url, body) {
    const res = await apiPost(url, body);
    if (!res?.ok) throw new Error(`${url} ${res?.status}`);
    return res.json();
}

async function formPost(url, form) {
    const headers = { ...ctx().getRequestHeaders() };
    delete headers['Content-Type'];
    try {
        return await fetch(url, { method: 'POST', headers, body: form, cache: 'no-cache' });
    } catch (e) {
        console.error('[重生成拼接] 上传失败', url, e);
        return null;
    }
}

function flip(set, k) {
    if (set.has(k)) set.delete(k);
    else set.add(k);
}
function branchFileName(value) {
    return typeof value === 'string' ? value.replace(/\.jsonl$/i, '') : '';
}

function branchResolveFile(avatar, value) {
    const file = branchFileName(value);
    return settings().branchRenames?.[JSON.stringify([avatar, file])] || file;
}

function branchMessageLinks(messages, avatar) {
    const links = new Map();
    for (const [floor, message] of messages.entries()) {
        const extra = message?.extra;
        const names = Array.isArray(extra?.branches) ? extra.branches : [];
        for (const value of [...names, extra?.bookmark_link]) {
            const file = branchResolveFile(avatar, value);
            if (file) links.set(file, floor);
        }
    }
    return links;
}

async function branchChatMeta(ch, file) {
    const key = JSON.stringify([ch.avatar, file]);
    if (branchMainCache.has(key)) return branchMainCache.get(key);
    try {
        const data = await postJson('/api/chats/get', { ch_name: ch.name, file_name: file, avatar_url: ch.avatar });
        if (!Array.isArray(data) || !data[0]) return undefined;
        const meta = {
            parent: branchParentName(file, data[0].chat_metadata?.main_chat, ch.avatar),
            links: [...branchMessageLinks(data.slice(1), ch.avatar)],
        };
        branchMainCache.set(key, meta);
        return meta;
    } catch {
        return undefined;
    }
}

function branchNumberedName(file) {
    return file.match(/^(.*?) - (Branch|Checkpoint) #(\d+)$/i);
}

function branchParentName(file, value, avatar) {
    const parent = branchResolveFile(avatar, value);
    return parent === file ? '' : parent;
}

function branchApplyRecordedLinks(parents, sources) {
    for (const [file, parent] of parents) {
        if (parent === file) parents.set(file, '');
    }
    const candidates = new Map();
    for (const [source, links] of sources) {
        for (const [file, floor] of links) {
            if (file === source || !parents.has(file)) continue;
            if (!candidates.has(file)) candidates.set(file, new Map());
            candidates.get(file).set(source, floor);
        }
    }
    const floors = new Map();
    for (const [file, origins] of candidates) {
        const recorded = parents.get(file);
        if (origins.has(recorded)) floors.set(file, origins.get(recorded));
        else if (!parents.has(recorded) && origins.size === 1) {
            const [source, floor] = origins.entries().next().value;
            if (!branchLinkValid(parents, file, source)) continue;
            parents.set(file, source);
            floors.set(file, floor);
        }
    }
    for (const [file, recorded] of parents) {
        if (parents.has(recorded)) continue;
        const parent = branchNumberedName(file)?.[1];
        if (parent && parents.has(parent) && !candidates.has(file) && branchLinkValid(parents, file, parent)) {
            parents.set(file, parent);
        }
    }
    return floors;
}

async function branchChats(ch) {
    const list = await postJson('/api/characters/chats', { avatar_url: ch.avatar, simple: true });
    return (Array.isArray(list) ? list : Object.values(list || {}))
        .map(x => ({ file: String(x.file_name || '').replace(/\.jsonl$/i, ''), last: String(x.mes ?? '') }))
        .filter(x => x.file);
}

async function branchParents(ch, chats, sources) {
    const parents = new Map();
    for (let i = 0; i < chats.length; i += 3) {
        await Promise.all(chats.slice(i, i + 3).map(async ({ file }) => {
            const meta = await branchChatMeta(ch, file);
            parents.set(file, meta?.parent);
            if (sources && meta?.links.length) sources.set(file, meta.links);
        }));
    }
    saveBranchCache();
    return parents;
}

const branchAt = file => {
    const m = String(file).match(/^Branch #(\d+) - /);
    return m ? Number(m[1]) : null;
};

async function loadBranches() {
    const c = ctx();
    const ch = currentChar();
    if (!ch || c.groupId || !settings().branchChip) {
        branchInfo = null;
        return;
    }
    const cur = c.getCurrentChatId?.() ?? ch.chat;
    const chats = await branchChats(ch);
    const parent = branchParentName(cur, c.chatMetadata?.main_chat, ch.avatar);
    const curAt = branchAt(cur);
    const groups = new Map();
    const push = (k, x) => {
        if (!groups.has(k)) groups.set(k, []);
        if (!groups.get(k).some(y => y.file === x.file)) groups.get(k).push(x);
    };
    const candidates = chats.filter(x => x.file !== cur && branchAt(x.file) !== null);
    const mains = await branchParents(ch, candidates);
    candidates.forEach(x => {
        const k = branchAt(x.file);
        if (mains.get(x.file) === cur) push(k, { ...x, rel: '分支' });
        else if (parent && mains.get(x.file) === parent && k === curAt) push(k, { ...x, rel: '同级分支' });
    });
    if (parent && curAt !== null) {
        push(curAt, { ...(chats.find(x => x.file === parent) || { file: parent, last: '', date: '' }), rel: '主线' });
    }
    for (const [file, floor] of branchMessageLinks(c.chat || [], ch.avatar)) {
        const x = file !== cur && chats.find(y => y.file === file);
        if (x) push(floor, { ...x, rel: '分支 / 存档点' });
    }
    branchInfo = { cur, groups };
}

function refreshBranches() {
    if (branchLoading) return branchLoading;
    branchLoading = loadBranches()
        .catch(e => {
            console.warn('[重生成拼接] 读取分支失败', e);
            branchInfo = null;
        })
        .finally(() => {
            branchLoading = null;
            updateAllVersionChips();
        });
    return branchLoading;
}

function updateBranchChip(id, el = mesEl(id)) {
    if (!el) return;
    const list = settings().branchChip ? branchInfo?.groups.get(id) : null;
    if (!list?.length) {
        el.querySelector('.rs_bchip')?.remove();
        return;
    }
    const $chip = ensureChip(el, 'rs_bchip', '<span class="rs_bchip"><i class="fa-solid fa-code-branch"></i><span class="rs_bchip_num"></span></span>');
    $chip.find('.rs_bchip_num').text(list.length + 1);
    $chip.attr('data-id', id);
}

function branchTreeRows(chats, parents, cur) {
    const files = new Set(chats.map(x => x.file));
    const children = new Map();
    for (const x of chats) {
        const parent = parents.get(x.file);
        if (!files.has(parent) || parent === x.file) continue;
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(x);
    }
    const seen = new Set();
    const rows = [];
    function walk(root, unresolved) {
        const pending = [{ x: root, depth: 0, unresolved }];
        while (pending.length) {
            const row = pending.pop();
            if (seen.has(row.x.file)) continue;
            seen.add(row.x.file);
            rows.push(row);
            const next = children.get(row.x.file) || [];
            for (let i = next.length - 1; i >= 0; i--) {
                pending.push({ x: next[i], depth: row.depth + 1, unresolved: false });
            }
        }
    }
    const roots = chats.filter(x => !files.has(parents.get(x.file)));
    roots.sort((a, b) => Number(b.file === cur) - Number(a.file === cur));
    for (const x of roots) walk(x, !!parents.get(x.file) || !!branchNumberedName(x.file) || /^(?:Branch|Checkpoint) #\d+ - /.test(x.file));
    for (const x of chats) if (!seen.has(x.file)) walk(x, true);
    return rows;
}

function branchNoteKey(target, file) {
    return JSON.stringify([target.avatar, file]);
}

function branchLinkValid(parents, file, parent) {
    const seen = new Set([file]);
    while (parent) {
        if (seen.has(parent)) return false;
        seen.add(parent);
        parent = parents.get(parent);
    }
    return true;
}

function refreshBranchTree(target) {
    const parents = new Map(target.nativeParents);
    const notes = settings().branchNotes;
    const files = new Set(target.chats.map(x => x.file));
    for (const { file } of target.chats) {
        const note = notes[branchNoteKey(target, file)];
        if (files.has(note?.parent) && branchLinkValid(parents, file, note.parent)) parents.set(file, note.parent);
    }
    target.parents = parents;
    const rows = branchTreeRows(target.chats, parents, target.cur);
    const stories = new Map();
    let root;
    for (const row of rows) {
        if (row.depth === 0) {
            root = row.x.file;
            stories.set(root, []);
        }
        stories.get(root).push(row);
    }
    const anchor = target.rows?.[target.focus]?.x.file || target.cur;
    target.story = [...stories].find(([, list]) => list.some(row => row.x.file === anchor))?.[0] ?? stories.keys().next().value;
    target.stories = stories;
    target.rows = stories.get(target.story) || [];
}

function branchForkFloor(target, file) {
    const note = settings().branchNotes[branchNoteKey(target, file)];
    const estimate = target.estimates.get(file);
    return note?.floor ?? (estimate?.parent === target.parents.get(file) ? estimate?.floor : null) ?? target.floors.get(file) ?? branchAt(file) ??
        (/^Checkpoint #(\d+) - /.test(file) ? Number(file.match(/^Checkpoint #(\d+) - /)[1]) : null);
}

function branchGraphLayout(rows, parents) {
    const byFile = new Map(rows.map(row => [row.x.file, { ...row, children: [] }]));
    for (const node of byFile.values()) {
        const parent = byFile.get(parents.get(node.x.file));
        if (parent && parent.depth + 1 === node.depth) {
            parent.children.push(node);
            node.parent = parent;
        }
    }
    let lanes = 0;
    let levels = 0;
    const nodes = [...byFile.values()];
    for (const node of [...nodes].reverse()) {
        levels = Math.max(levels, node.depth + 1);
        node.lane = node.children.length ? (node.children[0].lane + node.children.at(-1).lane) / 2 : lanes++;
    }
    for (const node of nodes) node.lane = lanes - 1 - node.lane;
    return { nodes, lanes, levels };
}

async function branchMessages(target, file) {
    if (file === target.cur && currentChar()?.avatar === target.avatar && ctx().getCurrentChatId?.() === file) {
        return ctx().chat || [];
    }
    const data = await postJson('/api/chats/get', {
        ch_name: target.character.name, file_name: file, avatar_url: target.avatar,
    });
    if (!Array.isArray(data)) throw Error('Invalid chat');
    return data.filter(row => typeof row?.mes === 'string');
}

function branchSharedFloor(parent, child) {
    const count = Math.min(parent.length, child.length);
    let common = 0;
    for (; common < count; common++) {
        const a = parent[common];
        const b = child[common];
        if (!a.mes || a.mes !== b.mes || !!a.is_user !== !!b.is_user || (a.name && b.name && a.name !== b.name)) break;
    }
    if (!common || (common === parent.length && common === child.length)) return null;
    if (common === 1 && (!parent[0].send_date || parent[0].send_date !== child[0].send_date)) return null;
    return common - 1;
}

function branchFloorLabel(target, file) {
    const floor = branchForkFloor(target, file);
    const stored = settings().branchNotes[branchNoteKey(target, file)]?.floor;
    const estimate = target.estimates.get(file);
    const estimated = stored == null && estimate?.parent === target.parents.get(file) && estimate?.floor === floor;
    return floor === null ? '楼层待确认' : `第 ${floor} 楼${estimated ? '（推测）' : ''}`;
}

function branchBodySource(value) {
    const raw = String(value || '');
    const prose = raw.match(/<(content|ink)\b[^>]*>([\s\S]*?)(?:<\/\1\s*>|$)/i)?.[2] ?? raw;
    return prose.replace(/<(count|bbs_start|bbs_end|ring|mutter|think|thinking|script|style|iframe|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
}

function branchPlainBody(value) {
    const template = document.createElement('template');
    template.innerHTML = branchBodySource(value)
        .replace(/<br\b[^>]*>|<\/(?:p|div|section|article|li|blockquote|h[1-6]|pre|tr)\s*>/gi, '\n');
    return template.content.textContent
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function branchExcerpt(value, max = 110) {
    const prose = branchPlainBody(value).replace(/\s+/g, ' ');
    return prose.length > max ? prose.slice(0, max).trimEnd() + '…' : prose;
}

function branchReadout(details, content, status) {
    const prose = branchPlainBody(content);
    const excerpt = details.querySelector('.rs_tree_teaser');
    const body = details.querySelector('p');
    const teaser = prose.replace(/\s+/g, ' ');
    excerpt.textContent = teaser.length > 110 ? teaser.slice(0, 110).trimEnd() + '…' : teaser || (content ? '这条消息没有可显示的正文' : status);
    body.textContent = prose;
    details.querySelector('.rs_tree_credit').textContent = prose ? status : '';
    details.classList.toggle('rs_tree_has_text', !!prose);
}

async function branchPreviewRender(target, file, parent) {
    const preview = document.querySelector('#rs_panel .rs_tree_preview');
    const fork = document.querySelector('#rs_panel .rs_tree_fork');
    if (!preview) return;
    const read = name => branchMessages(target, name).catch(() => null);
    const child = await read(file);
    if (!preview.isConnected || state.target !== target) return;
    const last = child?.at(-1)?.mes;
    const chat = target.chats.find(x => x.file === file);
    if (last && chat) chat.last = last;
    const message = last || chat?.last;
    branchReadout(preview, message, child ? '暂无消息' : '读取消息失败');
    if (message) {
        const node = document.querySelector('#rs_panel .rs_tree_node[aria-pressed="true"]');
        const teaser = node?.querySelector('.rs_tree_node_excerpt');
        if (teaser && !teaser.textContent) teaser.textContent = branchExcerpt(message, 54);
    }
    if (!fork) return;
    let floor = branchForkFloor(target, file);
    let source;
    if (floor === null) {
        source = await read(parent);
        if (!fork.isConnected || state.target !== target) return;
        floor = child && source ? branchSharedFloor(source, child) : null;
        if (floor !== null) {
            target.estimates.set(file, { parent, floor });
            const badge = document.querySelector('#rs_panel .rs_tree_floor[data-index="' + target.focus + '"]');
            if (badge) badge.textContent = branchFloorLabel(target, file);
        }
    }
    fork.querySelector('summary strong').textContent = `${branchFloorLabel(target, file)} · 分叉处`;
    if (floor === null) {
        branchReadout(fork, null, '楼层未确认，可在编辑节点里补填。');
        return;
    }
    const manual = settings().branchNotes[branchNoteKey(target, file)];
    const snapshot = target.nativeParents.get(file) === parent && manual?.floor == null ? child?.[floor]?.mes : null;
    if (!snapshot && source === undefined) source = await read(parent);
    if (!fork.isConnected || state.target !== target) return;
    const content = snapshot || source?.[floor]?.mes;
    branchReadout(fork, content, content ? (snapshot ? '分支副本' : '来源聊天当前版本') : '找不到这一楼的正文');
}

function branchTreeRender(target) {
    const panel = $('#rs_panel .rs_tree');
    const previous = panel.find('.rs_tree_nodes')[0];
    const scroll = previous && [previous.scrollLeft, previous.scrollTop];
    const notes = settings().branchNotes || {};
    const storyOptions = [...target.stories].map(([file, entries]) =>
        `<option value="${escapeHtml(file)}"${file === target.story ? ' selected' : ''}>${escapeHtml(notes[branchNoteKey(target, file)]?.title || branchLabel(file))}${entries[0]?.unresolved ? '（来源待确认）' : ''}</option>`).join('');
    const layout = branchGraphLayout(target.rows, target.parents);
    const rows = layout.nodes.map(({ x, depth, unresolved, lane, parent }, i) => {
        const left = 12 + lane * 156;
        const top = 14 + depth * 148;
        const center = left + 68;
        const from = parent ? 80 + parent.lane * 156 : center;
        const edge = parent ? `<i class="rs_tree_edge" style="left:${from}px;top:${top - 52}px;width:1px;height:24px"></i>
            <i class="rs_tree_edge" style="left:${Math.min(from, center)}px;top:${top - 28}px;width:${Math.abs(from-center)}px;height:1px"></i>
            <i class="rs_tree_edge" style="left:${center}px;top:${top - 28}px;width:1px;height:28px"></i>
            <span class="rs_tree_floor" data-index="${i}" style="left:${center}px;top:${top - 24}px">${branchFloorLabel(target, x.file)}</span>` : '';
        const note = notes[branchNoteKey(target, x.file)];
        const at = x.file.match(/^(Branch|Checkpoint) #(\d+) - /);
        const checkpoint = at?.[1] === 'Checkpoint' || branchNumberedName(x.file)?.[2].toLowerCase() === 'checkpoint';
        const kind = checkpoint ? '存档点' : depth || at || branchNumberedName(x.file) ? '分支' : '聊天';
        const info = [x.file === target.cur ? '当前' : '', unresolved ? '来源待确认' : '',
            at ? `${kind} · 第 ${at[2]} 楼` : kind].filter(Boolean).join(' · ');
        return `${edge}<button type="button" class="rs_tree_node" style="left:${left}px;top:${top}px" data-index="${i}" aria-pressed="${target.focus === i}"><strong>${escapeHtml(note?.title || branchLabel(x.file))}</strong><small>${escapeHtml(info)}</small><span class="rs_tree_node_excerpt">${escapeHtml(branchExcerpt(note?.note || x.last, 54))}</span></button>`;
    }).join('');
    const row = target.rows[target.focus];
    const file = row?.x.file;
    const note = file ? notes[branchNoteKey(target, file)] : null;
    const parent = file && target.parents.get(file);
    const floor = file ? branchForkFloor(target, file) : null;
    const options = file ? target.chats.filter(x => branchLinkValid(target.parents, file, x.file)).map(x =>
        `<option value="${escapeHtml(x.file)}"${note?.parent === x.file ? ' selected' : ''}>${escapeHtml(notes[branchNoteKey(target, x.file)]?.title || branchLabel(x.file))}</option>`).join('') : '';
    const parentTitle = parent && parent !== file && (notes[branchNoteKey(target, parent)]?.title || branchLabel(parent));
    const readout = (kind, title) => `<details class="rs_tree_excerpt rs_tree_${kind}">
        <summary><strong>${escapeHtml(title)}</strong><span class="rs_tree_teaser">读取中…</span></summary>
        <div class="rs_tree_read"><small class="rs_tree_credit"></small><p></p></div>
    </details>`;
    panel.html(`<label class="rs_tree_story">故事<select class="text_pole rs_tree_story_select">${storyOptions}</select></label><div class="rs_tree_nodes">${rows ? `<div class="rs_tree_canvas" style="width:${layout.lanes * 156 + 4}px;height:${layout.levels * 148}px">${rows}</div>` : '<div class="rs_empty">没有聊天</div>'}</div>${file ? `
        <form class="rs_tree_detail">
            <div class="rs_tree_heading">
                <div><strong>${escapeHtml(note?.title || branchLabel(file))}</strong>${parentTitle ? `<small>源自 ${escapeHtml(parentTitle)}</small>` : ''}</div>
                ${file !== target.cur ? '<button type="button" class="rs_pz_card_btn rs_tree_open">打开聊天</button>' : ''}
            </div>
            ${note?.note ? `<p class="rs_tree_synopsis">${escapeHtml(note.note)}</p>` : ''}
            ${parentTitle ? readout('fork', `${branchFloorLabel(target, file)} · 分叉处`) : ''}
            ${readout('preview', parentTitle ? '分支近况 · 最后一条消息' : '聊天近况 · 最后一条消息')}
            <details class="rs_tree_edit"><summary>编辑节点</summary>
            <label>分支标题<input name="title" class="text_pole" maxlength="120" value="${escapeHtml(note?.title || '')}" placeholder="${escapeHtml(branchLabel(file))}"></label>
            <div class="rs_tree_origin">
                <label>来源聊天<select name="parent" class="text_pole"><option value="">自动识别</option>${options}</select></label>
                <label>分叉楼层<input type="number" min="0" step="1" name="floor" class="text_pole" value="${note?.floor ?? ''}" placeholder="${floor ?? ''}"></label>
            </div>
            <label>剧情备注<textarea name="note" class="text_pole" rows="3" maxlength="4000">${escapeHtml(note?.note || '')}</textarea></label>
            <div class="rs_tree_actions"><button type="submit" class="rs_pz_card_btn">保存节点</button></div>
            </details>
        </form>` : ''}`);
    const canvas = panel.find('.rs_tree_nodes')[0];
    const selected = canvas.querySelector('[aria-pressed="true"]');
    canvas.scrollLeft = scroll?.[0] ?? Math.max(0, (selected?.offsetLeft || 0) - 70);
    canvas.scrollTop = scroll?.[1] ?? 0;
    if (file) branchPreviewRender(target, file, parentTitle ? parent : null);
}

async function branchTreeLoad(target) {
    const panel = $('#rs_panel .rs_tree');
    panel.html('<div class="rs_empty">正在读取分支…</div>');
    try {
        const chats = await branchChats(target.character);
        if (!chats.some(x => x.file === target.cur)) chats.unshift({ file: target.cur, last: '' });
        const sources = new Map();
        const parents = await branchParents(target.character, chats, sources);
        if (state.target !== target) return;
        if (currentChar()?.avatar !== target.avatar || ctx().groupId || ctx().getCurrentChatId?.() !== target.cur) {
            panel.html('<div class="rs_empty">聊天已切换，请重新打开分支管理</div>');
            return;
        }
        const liveParent = branchParentName(target.cur, ctx().chatMetadata?.main_chat, target.avatar);
        if (liveParent) parents.set(target.cur, liveParent);
        const liveLinks = branchMessageLinks(ctx().chat || [], target.avatar);
        const savedLinks = new Map(sources.get(target.cur));
        for (const [file, floor] of liveLinks) savedLinks.set(file, floor);
        sources.set(target.cur, savedLinks);
        if (liveLinks.size) {
            const key = JSON.stringify([target.avatar, target.cur]);
            branchMainCache.set(key, { parent: parents.get(target.cur), links: [...savedLinks] });
            saveBranchCache();
        }
        const floors = branchApplyRecordedLinks(parents, sources);
        target.chats = chats;
        target.nativeParents = parents;
        target.floors = floors;
        target.estimates = new Map();
        refreshBranchTree(target);
        target.focus = Math.max(0, target.rows.findIndex(row => row.x.file === target.cur));
        branchTreeRender(target);
    } catch (error) {
        console.warn('[重生成拼接] 读取分支树失败', error);
        if (state.target === target) panel.html('<div class="rs_empty">读取聊天失败，请重新打开分支管理重试</div>');
    }
}

function branchLabel(file) {
    const m = String(file).match(/^(?:Branch|Checkpoint) #\d+ - (.+)$/);
    return m ? m[1].replace(/@(\d+)h(\d+)m.*$/, ' $1:$2') : file;
}

function openBranchMenu(id, anchor) {
    closeVersionMenu();
    const list = branchInfo?.groups.get(id) || [];
    const pv = t => previewText(t, VERSION_PREVIEW);
    const lastMes = ctx().chat[ctx().chat.length - 1];
    const rows = [
        `<div class="rs_vmenu_item rs_on"><div class="rs_vmenu_no">当前这条线　${escapeHtml(branchLabel(branchInfo.cur))}</div><div class="rs_vmenu_pv">${escapeHtml(pv(lastMes?.mes ?? ''))}</div></div>`,
        ...list.map(x => `<div class="rs_vmenu_item" data-file="${escapeHtml(x.file)}"><div class="rs_vmenu_no">${x.rel}　${escapeHtml(branchLabel(x.file))}</div><div class="rs_vmenu_pv">${escapeHtml(pv(x.last))}</div></div>`),
    ].join('');
    placeMenu($(`<div id="rs_vmenu" data-branch="${id}">${rows}</div>`).appendTo('body'), anchor);
}

async function chatOpener() {
    let open = ctx().openCharacterChat;
    if (typeof open !== 'function') {
        try {
            open = (await import('/script.js')).openCharacterChat;
        } catch { }
    }
    return typeof open === 'function' ? open : null;
}

async function openBranch(file) {
    closeVersionMenu();
    if (isDirty() && !(await askConfirm('面板里有没保存的修改，切换分支会关掉面板，继续吗？'))) return;
    if ($('#rs_overlay').length) await closePanel(true, true);
    const open = await chatOpener();
    if (!open) {
        toastr.error('这个版本的酒馆不支持直接切换，请到聊天记录里打开');
        return;
    }
    await open(file);
}

async function switchVersion(id, i) {
    const c = ctx();
    const m = c.chat[id];
    const n = versionCount(m);
    if (n < 2) return;
    i = ((i % n) + n) % n;
    const cur = Number.isInteger(m.swipe_id) ? m.swipe_id : 0;
    if (i === cur) return;
    m.swipes[cur] = m.mes;
    m.swipe_id = i;
    m.mes = m.swipes[i];
    const info = Array.isArray(m.swipe_info) ? m.swipe_info[i] : null;
    if (info?.extra) m.extra = structuredClone(info.extra);
    if (info?.send_date) m.send_date = info.send_date;
    c.updateMessageBlock(id, m);
    refreshSwipeUI(id, m);
    await c.saveChat();
}

function openVersionMenu(id, anchor) {
    closeVersionMenu();
    const m = ctx().chat[id];
    const cur = Number.isInteger(m.swipe_id) ? m.swipe_id : 0;
    const items = m.swipes.map((t, i) => {
        const pv = previewText(i === cur ? m.mes : t, VERSION_PREVIEW);
        return `<div class="rs_vmenu_item ${i === cur ? 'rs_on' : ''}" data-i="${i}"><div class="rs_vmenu_no">版本 ${i + 1}${i === cur ? '　当前' : ''}</div><div class="rs_vmenu_pv">${escapeHtml(pv)}</div></div>`;
    }).join('');
    placeMenu($(`<div id="rs_vmenu" data-id="${id}">${items}</div>`).appendTo('body'), anchor);
}

function placeMenu($m, anchor) {
    const r = anchor.getBoundingClientRect();
    const frame = androidFixedFrame();
    const vv = frame ? window.visualViewport : null;
    const x = vv?.offsetLeft ?? 0;
    const y = vv?.offsetTop ?? 0;
    const width = vv?.width ?? window.innerWidth;
    const bottom = y + (vv?.height ?? window.innerHeight);
    const w = Math.max(1, Math.min(320, width - 16));
    const left = Math.min(Math.max(x + 8, r.left), x + width - w - 8);
    const below = bottom - r.bottom;
    const above = r.top - y;
    const useBelow = below > 220 || below > above;
    const sx = frame?.sx ?? 1;
    const sy = frame?.sy ?? 1;
    const maxHeight = Math.max(1, ((useBelow ? below : above) - 16) / sy);
    $m.css({ left: (left - (frame?.x ?? 0)) / sx, width: w / sx, maxHeight });
    const height = Math.min(maxHeight, $m.outerHeight()) * sy;
    const top = useBelow ? r.bottom + 6 : r.top - height - 6;
    $m.css({ top: (Math.max(y + 8, top) - (frame?.y ?? 0)) / sy, bottom: 'auto' });
}

function closeVersionMenu() {
    $('#rs_vmenu').remove();
}

const TAP_SKIP = 'a, button, input, textarea, select, summary, img, video, audio, iframe, label, .rs_vchip, .rs_bchip, .mes_buttons, .mes_edit_buttons, .swipe_left, .swipe_right';
let tap = null;

function textPosAt(x, y) {
    if (document.caretPositionFromPoint) {
        const p = document.caretPositionFromPoint(x, y);
        return p ? { node: p.offsetNode, offset: p.offset } : null;
    }
    const r = document.caretRangeFromPoint?.(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

function countOf(hay, needle) {
    let n = 0;
    let i = hay.indexOf(needle);
    while (i >= 0) {
        n++;
        i = hay.indexOf(needle, i + needle.length);
    }
    return n;
}

const FLAT_BLOCK = /^(P|DIV|LI|BLOCKQUOTE|H[1-6]|PRE|TR|UL|OL|SECTION|DETAILS|SUMMARY)$/;

function flatText(root) {
    const parts = [];
    let text = '';
    const walk = n => {
        if (n.nodeType === Node.TEXT_NODE) {
            parts.push({ node: n, at: text.length });
            text += n.data;
            return;
        }
        if (n.nodeName === 'BR') {
            text += '\n';
            return;
        }
        const block = n !== root && n.nodeType === Node.ELEMENT_NODE && FLAT_BLOCK.test(n.nodeName);
        if (block) text += '\n';
        n.childNodes.forEach(walk);
        if (block) text += '\n';
    };
    walk(root);
    return { text, parts };
}

function flatPos(parts, off, end) {
    let hit = parts[0];
    for (const p of parts) {
        if (end ? p.at < off : p.at <= off) hit = p;
        else break;
    }
    return hit && { node: hit.node, offset: Math.max(0, Math.min(off - hit.at, hit.node.length)) };
}

const NEAR_TEXT_PX = 40;

function nearestText(textEl, x, y) {
    const w = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
    const r = document.createRange();
    let best = null;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.data.trim()) continue;
        r.selectNodeContents(n);
        for (const b of r.getClientRects()) {
            const dx = Math.max(b.left - x, 0, x - b.right);
            const dy = Math.max(b.top - y, 0, y - b.bottom);
            const d = Math.hypot(dx, dy);
            if (!best || d < best.d) best = { d, node: n, offset: x < b.left || y < b.top ? 0 : n.length };
        }
    }
    return best && best.d <= NEAR_TEXT_PX ? best : null;
}

function paragraphAtTap(e, textEl) {
    let pos = textPosAt(e.clientX, e.clientY);
    if (!pos || pos.node.nodeType !== Node.TEXT_NODE || !textEl.contains(pos.node) || !pos.node.data.trim()) pos = nearestText(textEl, e.clientX, e.clientY);
    if (!pos) return null;
    const { text, parts } = flatText(textEl);
    const part = parts.find(p => p.node === pos.node);
    if (!part) return null;
    const at = part.at + pos.offset;
    let a = text.lastIndexOf('\n', at - 1) + 1;
    let b = text.indexOf('\n', at);
    if (b < 0) b = text.length;
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (a >= b) return null;
    const s0 = flatPos(parts, a, false);
    const s1 = flatPos(parts, b, true);
    if (!s0 || !s1) return null;
    const range = document.createRange();
    range.setStart(s0.node, s0.offset);
    range.setEnd(s1.node, s1.offset);
    const sentence = text.slice(a, b);
    const before = document.createRange();
    before.setStart(textEl, 0);
    before.setEnd(s0.node, s0.offset);
    return { sentence, nth: countOf(before.toString(), range.toString()), range };
}

function locateInRaw(raw, sentence, nth) {
    const d = readerDisplay(raw, { hide: '', body: '', code: false, md: true });
    const squash = t => t.replace(/\s+/g, '');
    const target = squash(sentence);
    if (!target) return null;
    const keep = [];
    let plain = '';
    for (let i = 0; i < d.text.length; i++) {
        if (/\s/.test(d.text[i])) continue;
        plain += d.text[i];
        keep.push(d.map[i]);
    }
    const hits = [];
    let i = plain.indexOf(target);
    while (i >= 0) {
        hits.push(i);
        i = plain.indexOf(target, i + target.length);
    }
    if (!hits.length) return null;
    const k = hits[Math.min(nth, hits.length - 1)];
    return [keep[k], keep[k + target.length - 1] + 1];
}

const INLINE_UNDO_PAUSE = 600;

function endInlineEdit(restore) {
    if (!tap) return;
    clearTimeout(tap.timer);
    if (restore && tap.box?.isConnected) tap.box.replaceWith(tap.frag);
    else tap.box?.remove();
    tap = null;
}

const HOLD_TIMES = [60, 160, 320, 600, 1000];
const HOLD_PROBE = 14;
const HOLD_SKIP = /[\s*_~`#>|\[\]()<>]/;
const HOLD_SKIP_ALL = new RegExp(HOLD_SKIP.source, 'g');

function inlinePlace(probeText) {
    const chat = document.getElementById('chat');
    const box = tap?.box;
    const mes = box?.closest('.mes');
    if (!chat || !mes) return null;
    const ct = chat.getBoundingClientRect().top;
    const bt = box.getBoundingClientRect().top;
    const mt = mes.getBoundingClientRect().top;
    return { id: tap.id, box: bt - ct, mes: mt - ct, rel: bt - mt, probe: String(probeText || '').replace(HOLD_SKIP_ALL, '').slice(0, HOLD_PROBE) };
}

function textTopIn(el, probe, rel, mesTop) {
    if (!el || !probe) return null;
    const nodes = [];
    let flat = '';
    const map = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const v = n.nodeValue;
        for (let i = 0; i < v.length; i++) {
            if (HOLD_SKIP.test(v[i])) continue;
            flat += v[i];
            map.push([nodes.length, i]);
        }
        nodes.push(n);
    }
    let best = null;
    for (let i = flat.indexOf(probe); i >= 0; i = flat.indexOf(probe, i + 1)) {
        const [ni, off] = map[i];
        const r = document.createRange();
        r.setStart(nodes[ni], off);
        r.setEnd(nodes[ni], off + 1);
        const box = r.getBoundingClientRect();
        if (!box.height) continue;
        const top = box.top;
        if (best === null || Math.abs(top - mesTop - rel) < Math.abs(best - mesTop - rel)) best = top;
    }
    return best;
}

function holdPlace(place) {
    const chat = document.getElementById('chat');
    if (!place || !chat) return;
    let stop = false;
    const quit = () => { stop = true; };
    chat.addEventListener('touchstart', quit, { once: true, passive: true });
    chat.addEventListener('wheel', quit, { once: true, passive: true });
    const fix = () => {
        if (stop) return;
        const mes = chat.querySelector(`.mes[mesid="${place.id}"]`);
        if (!mes) return;
        const ct = chat.getBoundingClientRect().top;
        const mt = mes.getBoundingClientRect().top;
        const top = textTopIn(mes.querySelector('.mes_text'), place.probe, place.rel, mt);
        const d = top === null ? mt - ct - place.mes : top - ct - place.box;
        if (Math.abs(d) > 1) chat.scrollTop += d;
    };
    fix();
    requestAnimationFrame(fix);
    HOLD_TIMES.forEach(ms => setTimeout(fix, ms));
    setTimeout(() => {
        chat.removeEventListener('touchstart', quit);
        chat.removeEventListener('wheel', quit);
    }, HOLD_TIMES.at(-1) + 50);
}

function inlineCancel() {
    const place = inlinePlace(tap?.original);
    endInlineEdit(true);
    holdPlace(place);
}

function inlineSnap() {
    clearTimeout(tap.timer);
    const ta = tap.ta;
    const last = tap.undo[tap.undo.length - 1];
    if (last?.v === ta.value) return;
    tap.undo.push({ v: ta.value, s: ta.selectionStart, e: ta.selectionEnd });
    tap.redo = [];
    updateInlineButtons();
}

function updateInlineButtons() {
    if (!tap) return;
    const dirtyUndo = tap.undo.length > 1 || tap.ta.value !== tap.undo[0].v;
    $(tap.box).find('[data-act="undo"]').toggleClass('rs_off', !dirtyUndo);
    $(tap.box).find('[data-act="redo"]').toggleClass('rs_off', !tap.redo.length);
}

function inlineUndo() {
    if (tap.ta.value !== tap.undo[tap.undo.length - 1].v) inlineSnap();
    if (tap.undo.length < 2) return;
    tap.redo.push(tap.undo.pop());
    applyInline(tap.undo[tap.undo.length - 1]);
}

function inlineRedo() {
    const sn = tap.redo.pop();
    if (!sn) return;
    tap.undo.push(sn);
    applyInline(sn);
}

function applyInline(sn) {
    const ta = tap.ta;
    ta.value = sn.v;
    ta.focus();
    ta.setSelectionRange(sn.s, sn.e);
    fitInline();
    updateInlineButtons();
}

function fitInline() {
    const ta = tap?.ta;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 2 + 'px';
}

const DOUBLE_TAP_MS = 450;
const DOUBLE_TAP_DIST = 30;
const TAP_HOLD_MS = 500;
const TAP_MOVE_PX = 10;
let lastTap = null;
let tapDown = null;

function onMessageDown(e) {
    tapDown = e.isPrimary === false ? null : { t: Date.now(), x: e.clientX, y: e.clientY, el: e.currentTarget };
}

function onMessageUp(e) {
    const d = tapDown;
    tapDown = null;
    if (!settings().tapEdit) return;
    if (!d || d.el !== e.currentTarget || Date.now() - d.t > TAP_HOLD_MS || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_MOVE_PX) {
        lastTap = null;
        return;
    }
    if ($(e.target).closest('.rs_inline_box').length || $(e.target).closest(TAP_SKIP).length) return;
    const now = Date.now();
    const prev = lastTap;
    lastTap = { t: now, x: e.clientX, y: e.clientY, el: e.currentTarget };
    if (!prev || prev.el !== e.currentTarget || now - prev.t > DOUBLE_TAP_MS || Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > DOUBLE_TAP_DIST) return;
    lastTap = null;
    window.getSelection()?.removeAllRanges();
    onMessageTap(e);
}

function keepInView() {
    const box = tap?.box;
    const chat = document.getElementById('chat');
    if (!box?.isConnected || !chat) return;
    const vv = window.visualViewport;
    const viewTop = Math.max(chat.getBoundingClientRect().top, vv ? vv.offsetTop : 0);
    const viewBottom = Math.min(chat.getBoundingClientRect().bottom, vv ? vv.offsetTop + vv.height : window.innerHeight);
    const r = box.getBoundingClientRect();
    if (r.top < viewTop + 8) chat.scrollTop -= viewTop + 8 - r.top;
    else if (r.bottom > viewBottom - 8) chat.scrollTop += Math.min(r.bottom - viewBottom + 8, r.top - viewTop - 8);
}

function onMessageTap(e) {
    const textEl = e.currentTarget;
    if (textEl.querySelector('textarea:not(.rs_inline_ta)')) return toastr.info('这楼正在用酒馆的编辑框，先关掉它');
    if (tap) {
        if (tap.ta.value !== tap.original) {
            toastr.info('上一个编辑框改过还没确认，先确认或取消');
            tap.box?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            return;
        }
        endInlineEdit(true);
    }
    const mes = textEl.closest('.mes');
    const id = Number(mes?.getAttribute('mesid'));
    const m = ctx().chat[id];
    if (!Number.isInteger(id) || !m) return;
    const hit = paragraphAtTap(e, textEl);
    if (!hit) return toastr.info('没点到文字，双击段落里的字试试');
    const span = hit.range && locateInRaw(m.mes, hit.sentence, hit.nth);
    if (!span) {
        toastr.info('这段被正则改过显示，对不上原文，请用整楼编辑');
        return;
    }
    const [a, b] = span;
    const original = m.mes.slice(a, b);

    const $box = $(`
<div class="rs_inline_box">
  <div class="rs_inline_tools">
    <div class="rs_inline_btn fa-solid fa-object-group" data-act="all" title="全选"></div>
    <div class="rs_inline_btn fa-solid fa-copy" data-act="copy" title="复制"></div>
    <div class="rs_inline_btn fa-solid fa-rotate-left" data-act="undo" title="撤回"></div>
    <div class="rs_inline_btn fa-solid fa-rotate-right" data-act="redo" title="重做"></div>
    <div class="rs_inline_btn fa-solid fa-xmark" data-act="cancel" title="取消"></div>
    <div class="rs_inline_btn rs_inline_ok fa-solid fa-check" data-act="ok" title="确认"></div>
  </div>
  <textarea class="rs_inline_ta" spellcheck="false"></textarea>
</div>`);
    const chat = document.getElementById('chat');
    const keep = chat?.scrollTop;
    const frag = hit.range.extractContents();
    hit.range.insertNode($box[0]);
    const ta = $box.find('.rs_inline_ta')[0];
    ta.value = original;
    tap = { id, a, b, message: m, raw: m.mes, original, ta, box: $box[0], frag, undo: [{ v: original, s: original.length, e: original.length }], redo: [], timer: 0 };
    fitInline();
    updateInlineButtons();
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(original.length, original.length);
    if (chat) chat.scrollTop = keep;
    requestAnimationFrame(() => {
        if (chat) chat.scrollTop = keep;
        keepInView();
    });
    setTimeout(keepInView, 400);
}

async function confirmInlineEdit() {
    const t = tap;
    if (!t) return;
    const c = ctx();
    const m = c.chat[t.id];
    const piece = t.ta.value;
    if (m !== t.message || m?.mes !== t.raw) {
        endInlineEdit(true);
        toastr.warning('这一楼已经变了，没有保存');
        return;
    }
    const place = inlinePlace(piece.trim() ? piece : m.mes.slice(t.b));
    endInlineEdit(piece === t.original);
    if (piece === t.original) return holdPlace(place);
    let text = m.mes.slice(0, t.a) + piece + m.mes.slice(t.b);
    if (!piece.trim()) text = text.replace(/\n[ \t]*\n[ \t]*\n/g, '\n\n');
    const saved = writeInlineFloor(t.id, m, t.raw, text);
    holdPlace(place);
    if (!await saved) return;
    toastr.success('已保存，点这里撤回', '', {
        onclick: async () => {
            const mm = ctx().chat[t.id];
            if (mm !== m || !await writeInlineFloor(t.id, m, text, t.raw)) return;
            toastr.info('已撤回');
        },
    });
}

async function writeInlineFloor(id, message, before, after) {
    const c = ctx();
    if (c.chat[id] !== message || message.mes !== before) return false;
    setFloorText(id, after);
    try {
        if (await c.saveChat() === false) throw new Error('聊天保存失败');
        return true;
    } catch (error) {
        if (ctx().chat[id] === message && message.mes === after) setFloorText(id, before);
        console.error('[重生成拼接] 楼层编辑失败', error);
        toastr.error('楼层保存失败，原文已保留');
        return false;
    }
}

async function saveMessage(id, text, expected, raw, swipe) {
    const c = ctx();
    const msg = c.chat[id];
    if (msg !== expected || !msg || msg.mes !== raw || (msg.swipe_id ?? 0) !== swipe) {
        toastr.warning('原楼层或版本已改变，没有保存');
        return false;
    }
    const previous = { mes: msg.mes, swipe_id: msg.swipe_id, swipes: msg.swipes, swipe_info: msg.swipe_info };
    if (Array.isArray(msg.swipes)) msg.swipes = [...msg.swipes];
    if (Array.isArray(msg.swipe_info)) msg.swipe_info = [...msg.swipe_info];
    if (!Array.isArray(msg.swipes) || !msg.swipes.length) {
        msg.swipes = [msg.mes];
        msg.swipe_id = 0;
    }
    if (!Array.isArray(msg.swipe_info)) msg.swipe_info = [];
    while (msg.swipe_info.length < msg.swipes.length) msg.swipe_info.push({ send_date: msg.send_date, extra: {} });

    msg.swipes[msg.swipe_id ?? 0] = msg.mes;
    msg.swipes.push(text);
    msg.swipe_info.push({ send_date: msg.send_date, gen_started: null, gen_finished: null, extra: { regen_splice: true } });
    msg.swipe_id = msg.swipes.length - 1;
    msg.mes = text;
    const submitted = msg.swipes;

    c.updateMessageBlock(id, msg);
    refreshSwipeUI(id, msg);
    try {
        if (await c.saveChat() === false) throw new Error('聊天保存失败');
    } catch (error) {
        if (msg.swipes === submitted && msg.mes === text) Object.assign(msg, previous);
        const live = ctx();
        if (live.chat[id] === msg) {
            live.updateMessageBlock(id, msg);
            refreshSwipeUI(id, msg);
        }
        throw error;
    }
    toastr.success('已保存，原版本可左右翻找回');
    return true;
}

function currentChar() {
    const c = ctx();
    if (c.characterId === undefined || c.characterId === null || c.characterId === '') return null;
    return c.characters[c.characterId] || null;
}

const ALT_PREVIEW = 14;

async function postCharUpdate(body) {
    const res = await apiPost('/api/characters/merge-attributes', body);
    if (!res?.ok) toastr.error('保存角色卡失败');
    return !!res?.ok;
}
const lf = v => String(v ?? '').replace(/\r\n?/g, '\n');

async function savedTarget(key, initial, rest) {
    const refs = await buildRefs(key, initial);
    const original = refs.find(ref => ref.originalVersion);
    return { refs, original: original?.text ?? initial, originalSaved: !!original, key, ref: 0, initial, saveLabel: '保存', closeAfterSave: false, ...rest };
}

function nameLabels(list, curMark) {
    const count = new Map();
    list.forEach(x => count.set(x.name, (count.get(x.name) || 0) + 1));
    const number = new Map();
    return new Map(list.map(x => {
        const index = (number.get(x.name) || 0) + 1;
        number.set(x.name, index);
        const dup = count.get(x.name) > 1 ? index : '';
        return [x.id, x.name + dup + (x.id === curMark ? ' · 当前' : '')];
    }));
}

function nameOpts(list, cur, curMark) {
    const labels = nameLabels(list, curMark);
    return list.map(x => `<option value="${escapeHtml(x.id)}" ${x.id === cur ? 'selected' : ''}>${escapeHtml(labels.get(x.id))}</option>`).join('');
}

const charList = () => (ctx().characters || []).filter(c => c?.avatar).map(c => ({ id: c.avatar, name: String(c.name ?? c.avatar) }))
    .sort((a, b) => compareFileNames(a.name, b.name));

async function fullChar(ch) {
    if (!ch?.shallow) return ch;
    const c = ctx();
    const chid = c.characters.indexOf(ch);
    try {
        if (typeof c.unshallowCharacter === 'function') await c.unshallowCharacter(chid);
        else {
            const res = await apiPost('/api/characters/get', { avatar_url: ch.avatar });
            if (res?.ok) {
                Object.assign(ch, await res.json());
                delete ch.shallow;
            }
        }
    } catch (e) {
        console.warn('[重生成拼接] 读取角色失败', e);
    }
    const now = c.characters[chid] || ch;
    if (now.shallow) toastr.warning('没读到这个角色的完整内容');
    return now;
}

async function charTarget(field = 'description', avatar = null) {
    const cur = currentChar();
    const ch = await fullChar(avatar ? ctx().characters.find(c => c.avatar === avatar) : cur || ctx().characters.find(c => c?.avatar));
    if (!ch || ch.shallow) {
        toastr.warning('没有读到完整的角色卡');
        return null;
    }
    const isCur = ch === cur;
    const alts = Array.isArray(ch.data?.alternate_greetings) ? ch.data.alternate_greetings : [];
    const altMatch = String(field).match(/^alt:(\d+|new)$/);
    const altIndex = altMatch ? (altMatch[1] === 'new' ? alts.length : Number(altMatch[1])) : -1;
    const isAlt = altIndex >= 0 && altIndex <= alts.length;
    const def = isAlt ? null : CHAR_FIELDS.find(f => f[0] === field) || CHAR_FIELDS[0];
    if (!isAlt) field = def[0];
    else field = altIndex === alts.length ? 'alt:new' : `alt:${altIndex}`;

    const initial = lf(isAlt ? alts[altIndex] : (def[3] ? ch.data?.[def[0]] : ch[def[0]] ?? ch.data?.[def[0]]));
    const key = isAlt ? (field === 'alt:new' ? null : `char:${ch.avatar}:alt:${altIndex}`) : `char:${ch.avatar}:${def[0]}`;

    const preview = t => previewText(t, ALT_PREVIEW);
    const opts = [
        ...CHAR_FIELDS.map(([k, label]) => `<option value="${k}" ${k === field ? 'selected' : ''}>${label}</option>`),
        `<optgroup label="备选开场白（${alts.length}）">`,
        ...alts.map((t, i) => `<option value="alt:${i}" ${field === `alt:${i}` ? 'selected' : ''}>备选 ${i + 1}：${escapeHtml(preview(t))}</option>`),
        `<option value="alt:new" ${field === 'alt:new' ? 'selected' : ''}>＋ 新建备选开场白</option>`,
        '</optgroup>',
    ].join('');

    return savedTarget(key, initial, {
        kind: 'char',
        field,
        avatar: ch.avatar,
        subtitle: escapeHtml(ch.name),
        pickers: `<span class="rs_icon rs_shelf_open fa-solid fa-table-cells-large" data-kind="char" title="角色书架"></span><select class="rs_pick text_pole" data-pick="charwho">${nameOpts(charList(), ch.avatar, cur?.avatar)}</select>
<select class="rs_pick text_pole" data-pick="char">${opts}</select>${isCur ? '' : '<span class="rs_pz_card_btn rs_go_use" data-kind="char">去聊天</span>'}`,
        saveLabel: field === 'alt:new' ? '新建' : '保存',
        save: async function (text) {
            if (isAlt) {
                const list = [...(Array.isArray(ch.data?.alternate_greetings) ? ch.data.alternate_greetings : [])];
                list[altIndex] = text;
                if (!(await postCharUpdate({ avatar: ch.avatar, data: { alternate_greetings: list } }))) return false;
                ch.data = ch.data || {};
                ch.data.alternate_greetings = list;
                if (field === 'alt:new') {
                    this.field = `alt:${altIndex}`;
                    toastr.success(`已新建备选开场白 ${altIndex + 1}`);
                    return true;
                }
                await addSnaps(key, initial, text);
                toastr.success(`备选开场白 ${altIndex + 1} 已保存`);
                return true;
            }
            const [f, , selector, dataOnly] = def;
            const body = { avatar: ch.avatar, data: { [f]: text } };
            if (!dataOnly) body[f] = text;
            if (!(await postCharUpdate(body))) return false;
            ch.data = ch.data || {};
            ch.data[f] = text;
            if (!dataOnly) ch[f] = text;
            if (selector && isCur) $(selector).val(text);
            await addSnaps(key, initial, text);
            toastr.success('角色卡已保存');
            return true;
        },
    });
}

const CARD_TXT = [['name', '名字'], ...CHAR_FIELDS.map(([k, label]) => [k, label]), ['alternate_greetings', '备选开场白'], ['creator_notes', '作者备注'], ['tags', '标签']];
const TXT_HEAD = /^【([^】\n]{1,12})】[ \t]*$/;

function txtWrite(pairs) {
    return pairs.filter(([, v]) => String(v ?? '').trim()).map(([label, v]) => `【${label}】\n${String(v).trim()}`).join('\n\n') + '\n';
}

function txtRead(text) {
    const out = [];
    let cur = null;
    for (const line of String(text).replace(/\r\n?/g, '\n').split('\n')) {
        const m = line.match(TXT_HEAD);
        if (m) {
            cur = { label: m[1].trim(), lines: [] };
            out.push(cur);
        } else if (cur) cur.lines.push(line);
    }
    return out.map(x => [x.label, x.lines.join('\n').trim()]);
}

function cardFromTxt(text, fallbackName) {
    const parts = txtRead(text);
    const byLabel = Object.fromEntries(CARD_TXT.map(([k, label]) => [label, k]));
    const d = { name: fallbackName, description: '', personality: '', scenario: '', first_mes: '', mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [], extensions: {} };
    if (!parts.length) d.description = String(text).trim();
    for (const [label, v] of parts) {
        const k = byLabel[label];
        if (!k) continue;
        if (k === 'alternate_greetings') d.alternate_greetings.push(v);
        else if (k === 'tags') d.tags = v.split(/[,，、\n]/).map(x => x.trim()).filter(Boolean);
        else d[k] = v;
    }
    d.name = d.name.trim() || fallbackName;
    return { spec: 'chara_card_v2', spec_version: '2.0', name: d.name, description: d.description, personality: d.personality, scenario: d.scenario, first_mes: d.first_mes, mes_example: d.mes_example, data: d };
}

async function cardTxt(ch) {
    ch = await fullChar(ch);
    const d = ch?.data || {};
    const get = k => d[k] ?? ch[k] ?? '';
    const pairs = [];
    for (const [k, label] of CARD_TXT) {
        if (k === 'alternate_greetings') (Array.isArray(d.alternate_greetings) ? d.alternate_greetings : []).forEach(g => pairs.push([label, g]));
        else if (k === 'tags') pairs.push([label, (Array.isArray(d.tags) ? d.tags : []).join('、')]);
        else pairs.push([label, get(k)]);
    }
    return txtWrite(pairs);
}

function ioMore(kind) {
    const t = state.target;
    if (kind === 'char') {
        const ch = ctx().characters.find(x => x.avatar === t?.avatar);
        if (!ch) return;
        rsMenu(`角色「${ch.name}」`, [
            { t: '新建角色', fn: cardCreate },
            { t: '导出 PNG 卡（酒馆通用）', fn: () => cardExport(ch, 'png') },
            { t: '导出 JSON', fn: () => cardExport(ch, 'json') },
            { t: '导出 TXT', fn: () => cardExport(ch, 'txt') },
            { t: '导入角色卡（png / json / txt，可多选）', fn: () => cardImport(ioPick('.png,.json,.txt,image/png,application/json,text/plain', true)) },
            { t: '删除这个角色', danger: true, fn: () => ioDelete('char', ch.avatar) },
        ]);
        return;
    }
    const id = t?.avatar;
    const name = ctx().powerUserSettings?.personas?.[id];
    if (!id || name === undefined) return;
    rsMenu(`人设「${name}」`, [
        { t: '新建人设', fn: personaCreate },
        { t: '导出 JSON（带头像）', fn: () => personaExport(id, 'json') },
        { t: '导出 TXT', fn: () => personaExport(id, 'txt') },
        { t: '导入人设（json / txt，可多选）', fn: () => personaImport(ioPick('.json,.txt,application/json,text/plain', true)) },
        { t: '删除这个人设', danger: true, fn: () => ioDelete('persona', id) },
    ]);
}

async function ioSaveMany(files) {
    if (files.length === 1) return ioSave(files[0].name, files[0]);
    const touch = navigator.maxTouchPoints > 1 || /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
    if (touch && navigator.canShare?.({ files })) {
        try {
            await navigator.share({ files });
            return true;
        } catch (e) {
            if (e?.name === 'AbortError') return false;
        }
    }
    for (const f of files) {
        await ioSave(f.name, f);
        await wait(300);
    }
    return true;
}

async function ioFileOf(kind, id, fmt) {
    if (kind === 'char') {
        const ch = ctx().characters.find(x => x.avatar === id);
        if (!ch) return null;
        if (fmt === 'txt') return new File([await cardTxt(ch)], `${ioName(ch.name)}.txt`, { type: 'text/plain' });
        const res = await apiPost('/api/characters/export', { format: fmt, avatar_url: id });
        if (!res?.ok) return null;
        return new File([await res.blob()], `${ioName(ch.name)}.${fmt}`, { type: fmt === 'png' ? 'image/png' : 'application/json' });
    }
    const out = await personaPack(id, fmt);
    return out && new File([out.data], `${ioName(out.name)}.${fmt}`, { type: fmt === 'txt' ? 'text/plain' : 'application/json' });
}

async function ioExportMany(kind, ids, fmt) {
    const files = [];
    for (const id of ids) {
        const f = await ioFileOf(kind, id, fmt);
        if (f) files.push(f);
    }
    if (!files.length) return toastr.error('导出失败');
    if (await ioSaveMany(files)) toastr.success(`导出了 ${files.length} 个`);
    if (shelf.kind === kind) {
        shelf.selMode = false;
        shelf.sel.clear();
        shelfRender();
    }
}

function shelfIo() {
    const kind = shelf.kind;
    const ch = kind === 'char';
    const ids = [...shelf.sel];
    const n = ids.length;
    const what = ch ? '角色卡' : '人设';
    const exp = fmt => () => ioExportMany(kind, ids, fmt);
    rsMenu(`${what} · 新建、导入、导出`, [
        { t: ch ? '新建角色' : '新建人设', fn: () => (ch ? cardCreate() : personaCreate()).then(() => shelfRender()) },
        { t: ch ? '导入角色卡（png / json / txt，可多选）' : '导入人设（json / txt，可多选）', fn: () => (ch ? cardImport(ioPick('.png,.json,.txt,image/png,application/json,text/plain', true)) : personaImport(ioPick('.json,.txt,application/json,text/plain', true))).then(() => shelfRender()) },
        n && ch && { t: `导出选中的 ${n} 个（PNG 卡）`, fn: exp('png') },
        n && { t: `导出选中的 ${n} 个（JSON）`, fn: exp('json') },
        n && { t: `导出选中的 ${n} 个（TXT）`, fn: exp('txt') },
        !n && { t: '导出：先选要导出的', fn: () => {
            shelf.selMode = true;
            shelfRender();
            toastr.info('点要导出的几个，再点右上的导入导出键');
        } },
    ]);
}

async function goUse() {
    const t = state.target;
    if (!t?.avatar) return;
    if (isDirty()) {
        if (!(await askConfirm('还有没保存的改动，先保存再切换吗？选「取消」就不切换'))) return;
        await onSave();
        if (isDirty()) return;
    }
    if (t.kind === 'persona') {
        try {
            await (await import('/scripts/personas.js')).setUserAvatar?.(t.avatar);
        } catch (e) {
            console.error('[重生成拼接] 切换人设失败', e);
            return toastr.error('没切过去');
        }
        toastr.success(`现在用的是「${ctx().powerUserSettings?.personas?.[t.avatar] ?? ''}」`);
        return showTarget(await personaTarget(t.avatar));
    }
    const chid = ctx().characters.findIndex(x => x.avatar === t.avatar);
    if (chid < 0) return;
    await closePanel(true);
    await ctx().selectCharacterById(chid);
}

async function cardOpen(avatar) {
    if (!avatar || !ctx().characters.some(x => x.avatar === avatar)) return;
    if (shelf.kind) shelfClose();
    showTarget(await charTarget('description', avatar));
}

async function cardCreate() {
    if (isDirty()) return toastr.warning('还有没保存的改动，先保存或撤回');
    const name = (await askInput('新角色的名字：', ''))?.trim();
    if (!name) return;
    const card = cardFromTxt('', name);
    card.data.description = '';
    const avatar = await cardPost(new File([JSON.stringify(card)], `${ioName(name)}.json`, { type: 'application/json' }), 'json');
    if (!avatar) return toastr.error('没建成');
    await ctx().getCharacters?.();
    toastr.success(`建好了「${name}」，接着写描述就行`);
    await cardOpen(avatar);
}

async function cardPost(file, type) {
    const form = new FormData();
    form.append('avatar', file, file.name);
    form.append('file_type', type);
    const res = await formPost('/api/characters/import', form);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (!data || data.error) return null;
    const fn = String(data.file_name || '');
    return fn ? (/\.png$/i.test(fn) ? fn : `${fn}.png`) : 'ok';
}

async function personaCreate() {
    if (isDirty()) return toastr.warning('还有没保存的改动，先保存或撤回');
    const name = (await askInput('新人设的名字：', ''))?.trim();
    if (!name) return;
    const id = await personaMake({ name, description: '' });
    if (!id) return toastr.error('没建成');
    await personaRefresh();
    toastr.success(`建好了「${name}」，接着写设定就行`);
    if (shelf.kind) shelfClose();
    showTarget(await personaTarget(id));
}

async function personaMake(p) {
    try {
        let blob = null;
        if (typeof p.avatar === 'string' && /^data:image\/[\w+.-]+;base64,/.test(p.avatar)) {
            const [head, b64] = p.avatar.split(',');
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            blob = new Blob([bytes], { type: head.slice(5, head.indexOf(';')) });
        }
        if (!blob) blob = await (await fetch('/img/user-default.png')).blob();
        const form = new FormData();
        form.append('avatar', blob, 'avatar.png');
        const res = await formPost('/api/avatars/upload', form);
        const data = res?.ok ? await res.json() : null;
        if (!data?.path) throw new Error('upload');
        const { pu } = await personaInfo();
        pu.personas = pu.personas || {};
        pu.persona_descriptions = pu.persona_descriptions || {};
        pu.personas[data.path] = p.name;
        pu.persona_descriptions[data.path] = { description: String(p.description || ''), position: Number(p.position) || 0, depth: Number.isFinite(Number(p.depth)) ? Number(p.depth) : 2, role: Number(p.role) || 0, lorebook: String(p.lorebook || '') };
        return data.path;
    } catch (e) {
        console.error('[重生成拼接] 建人设失败', e);
        return null;
    }
}

async function wiCreate() {
    if (isDirty()) return toastr.warning('还有没保存的改动，先保存或撤回');
    const name = await ioFreeName((await askInput('新世界书的名字：', ''))?.trim(), x => worldNames().includes(x), '世界书');
    if (!name) return;
    try {
        if (await ctx().saveWorldInfo(name, { entries: {} }, true) === false) throw new Error('refused');
    } catch {
        return toastr.error('没建成');
    }
    await syncLists(true);
    toastr.success(`建好了「${name}」，点 ＋ 加第一个条目`);
    showTarget(await worldTarget(name));
}

async function ioDelete(kind, id) {
    if (isDirty()) return toastr.warning('还有没保存的改动，先保存或撤回');
    const keep = shelf.kind;
    shelf.kind = kind;
    try { await shelfDelete([id]); } finally { shelf.kind = keep; }
    const still = kind === 'char' ? ctx().characters.some(x => x.avatar === id) : Object.hasOwn(ctx().powerUserSettings?.personas || {}, id);
    if (!still && state.target?.kind === kind) showTarget(await (kind === 'char' ? charTarget() : personaTarget()));
}

async function cardExport(ch, fmt) {
    if (fmt === 'txt') {
        if (await ioSave(`${ch.name}.txt`, await cardTxt(ch), 'text/plain')) toastr.success(`导出了「${ch.name}」`);
        return;
    }
    const res = await apiPost('/api/characters/export', { format: fmt, avatar_url: ch.avatar });
    if (!res?.ok) return toastr.error('导出失败');
    const blob = await res.blob();
    if (await ioSave(`${ch.name}.${fmt}`, blob, fmt === 'png' ? 'image/png' : 'application/json')) toastr.success(`导出了「${ch.name}」`);
}

async function cardImport(picking) {
    const files = await picking;
    if (!files.length) return;
    let n = 0;
    let last = '';
    for (const f of files) {
        let file = f;
        let type = (f.name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
        if (type === 'txt' || (!type && f.type.startsWith('text/'))) {
            const card = cardFromTxt(await f.text(), ioBase(f));
            file = new File([JSON.stringify(card)], `${ioName(card.name)}.json`, { type: 'application/json' });
            type = 'json';
        }
        if (!['png', 'json'].includes(type)) {
            toastr.warning(`「${f.name}」不是 png、json 或 txt`);
            continue;
        }
        const avatar = await cardPost(file, type);
        if (!avatar) {
            toastr.error(`「${f.name}」没导进去`);
            continue;
        }
        n++;
        last = avatar;
    }
    if (!n) return;
    await ctx().getCharacters?.();
    toastr.success(n === 1 ? '导入好了，已经打开它' : `导入了 ${n} 个角色`);
    if (isDirty()) return;
    if (n === 1) await cardOpen(last);
    else if (state.target?.kind === 'char') showTarget(await charTarget(state.target.field, state.target.avatar));
}

async function personaExport(id, fmt) {
    const out = await personaPack(id, fmt);
    if (!out) return toastr.error('读不到这个人设');
    if (await ioSave(`${out.name}.${fmt}`, out.data, fmt === 'txt' ? 'text/plain' : 'application/json')) toastr.success(`导出了「${out.name}」`);
}

async function personaPack(id, fmt) {
    const { pu } = await personaInfo();
    if (!Object.hasOwn(pu.personas || {}, id)) return null;
    const name = String(pu.personas?.[id] ?? id);
    const d = pu.persona_descriptions?.[id] || {};
    const desc = d.description ?? '';
    if (fmt === 'txt') return { name, data: txtWrite([['名字', name], ['描述', desc]]) };
    let avatar = '';
    try {
        const blob = await (await fetch(`/User Avatars/${encodeURIComponent(id)}`)).blob();
        avatar = await new Promise(res => {
            const r = new FileReader();
            r.onload = () => res(String(r.result || ''));
            r.onerror = () => res('');
            r.readAsDataURL(blob);
        });
    } catch { }
    const out = { type: 'sillytavern_persona', name, description: desc, position: d.position ?? 0, depth: d.depth ?? 2, role: d.role ?? 0, lorebook: d.lorebook ?? '', avatar };
    return { name, data: JSON.stringify(out, null, 4) };
}

async function personaImport(picking) {
    const files = await picking;
    if (!files.length) return;
    let n = 0;
    let last = '';
    for (const f of files) {
        let p = null;
        if (/\.txt$/i.test(f.name) || f.type.startsWith('text/plain')) {
            const text = await f.text();
            const parts = Object.fromEntries(txtRead(text));
            p = { name: parts['名字'] || ioBase(f), description: '描述' in parts ? parts['描述'] : text.trim() };
        } else {
            const j = await ioJson(f);
            if (j && typeof j === 'object' && !Array.isArray(j) && (typeof j.name === 'string' || typeof j.description === 'string')) p = { ...j, name: String(j.name || ioBase(f)) };
        }
        if (!p) {
            toastr.warning(`「${f.name}」读不出人设`);
            continue;
        }
        const id = await personaMake(p);
        if (!id) {
            toastr.error(`「${f.name}」没导进去`);
            continue;
        }
        n++;
        last = id;
    }
    if (!n) return;
    await personaRefresh();
    toastr.success(n === 1 ? '导入好了，已经打开它' : `导入了 ${n} 个人设`);
    if (isDirty()) return;
    if (n === 1) {
        if (shelf.kind) shelfClose();
        showTarget(await personaTarget(last));
    } else if (state.target?.kind === 'persona') showTarget(await personaTarget(state.target.avatar));
}

async function personaInfo() {
    let cur = null;
    try { cur = (await import('/script.js')).user_avatar || null; } catch { }
    const pu = ctx().powerUserSettings || {};
    const list = Object.entries(pu.personas || {}).map(([id, name]) => ({ id, name: String(name ?? id) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    return { pu, cur, list };
}

async function personaTarget(avatar = null) {
    const { pu, cur, list } = await personaInfo();
    const id = avatar || cur;
    if (!id || !Object.hasOwn(pu.personas || {}, id)) {
        toastr.warning('无法确认用户人设，请从书架选择');
        return null;
    }
    const name = pu.personas[id];
    const initial = lf(pu.persona_descriptions?.[id]?.description ?? (id === cur ? pu.persona_description : ''));
    const key = `persona:${id}`;
    if (id && !list.some(x => x.id !== id && x.name === name)) await adoptSnaps(`persona:${name}`, key);
    return savedTarget(key, initial, {
        kind: 'persona',
        avatar: id,
        subtitle: escapeHtml(name),
        pickers: `<span class="rs_icon rs_shelf_open fa-solid fa-table-cells-large" data-kind="persona" title="人设书架"></span>${list.length > 1 ? `<select class="rs_pick text_pole" data-pick="persona">${nameOpts(list, id, cur)}</select>` : `<span class="rs_pick_name">${escapeHtml(name)}${id === cur ? ' · 当前' : ''}</span>`}${id !== cur ? '<span class="rs_pz_card_btn rs_go_use" data-kind="persona">设为当前</span>' : ''}`,
        save: async function (text) {
            if (!text.trim() && this.initial.trim() && !await askConfirm(`清空「${name}」的人设正文？`)) return false;
            const live = await personaInfo();
            if (!live.cur || !Object.hasOwn(live.pu.personas || {}, id)) {
                toastr.warning('无法确认当前人设或目标人设，没有写入');
                return false;
            }
            const stored = lf(live.pu.persona_descriptions?.[id]?.description ?? (live.cur === id ? live.pu.persona_description : ''));
            if (stored !== this.initial) {
                toastr.warning('这份人设已在别处改动，请重新打开后再保存');
                return false;
            }
            live.pu.persona_descriptions ??= {};
            live.pu.persona_descriptions[id] = { ...live.pu.persona_descriptions[id], description: text };
            if (live.cur === id) {
                live.pu.persona_description = text;
                $('#persona_description').val(text);
            }
            ctx().saveSettingsDebounced();
            await addSnaps(key, stored, text);
            toastr.success('用户人设已保存');
            return true;
        },
    });
}

async function adoptSnaps(from, to) {
    for (const k of [from, 'ver:' + from]) {
        const old = await idbGet(k);
        if (!old?.length) continue;
        const nk = k === from ? to : 'ver:' + to;
        const mine = (await idbGet(nk)) || [];
        await idbPut(nk, k === from ? [...old, ...mine].sort((x, y) => x.time - y.time) : [...old, ...mine]);
        await idbPut(k, []);
    }
}

const pinyinNames = new Intl.Collator('zh-Hans-u-co-pinyin', { numeric: true, sensitivity: 'base' });
const pinyinInitials = Array.from('ABCDEFGHJKLMNOPQRSTWXYZ');
const pinyinBoundaries = Array.from('阿芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝');
function fileInitial(name) {
    const first = String(name).match(/[\p{L}\p{N}]/u)?.[0] || '';
    if (/^[a-z]$/i.test(first)) return first.toUpperCase();
    if (/^\p{Script=Han}$/u.test(first)) {
        for (let i = pinyinBoundaries.length - 1; i >= 0; i--) {
            if (pinyinNames.compare(first, pinyinBoundaries[i]) >= 0) return pinyinInitials[i];
        }
        return 'A';
    }
    return /^\p{N}$/u.test(first) ? '0–9' : '#';
}

function compareFileNames(a, b) {
    const order = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const rank = name => {
        const letter = fileInitial(name);
        const i = order.indexOf(letter);
        return i >= 0 ? i : letter === '0–9' ? 26 : 27;
    };
    return rank(a) - rank(b) || pinyinNames.compare(a, b);
}

function worldNames() {
    return $('#world_editor_select option').map(function () {
        return $(this).val() === '' ? null : $(this).text();
    }).get().filter(Boolean).sort(compareFileNames);
}

async function worldOwners() {
    const c = ctx();
    const wi = await pzWorldApi();
    const owners = new Map();
    const attach = (name, books) => {
        for (const title of books.filter(Boolean)) {
            if (!owners.has(title)) owners.set(title, new Set());
            owners.get(title).add(name);
        }
    };
    for (const ch of c.characters || []) attach(ch.name, [ch.data?.extensions?.world]);
    for (const link of wi?.world_info?.charLore || []) {
        const ch = c.characters?.find(x => x.avatar?.replace(/\\.[^.]+$/, '') === link.name);
        attach(ch?.name || link.name, link.extraBooks || []);
    }
    return owners;
}

function worldSearchLabel(book, owners) {
    const names = [...(owners.get(book) || [])].filter(Boolean);
    return names.length ? `【${names.join('、')}】${book}` : book;
}

async function worldTarget(book, uid) {
    const c = ctx();
    const names = worldNames();
    if (!names.length) {
        toastr.warning('还没有世界书');
        return null;
    }
    if (!book || !names.includes(book)) {
        const bound = currentChar()?.data?.extensions?.world;
        const globalOn = $('#world_info option:selected').first().text();
        book = names.includes(bound) ? bound : names.includes(globalOn) ? globalOn : names[0];
    }

    const data = await c.loadWorldInfo(book);
    const entries = pzWorldList(data || {});

    const owners = await worldOwners();
    const groups = names.reduce((out, name) => {
        const letter = fileInitial(name);
        if (!out.has(letter)) out.set(letter, []);
        out.get(letter).push(name);
        return out;
    }, new Map());
    const bookOpts = Array.from(groups, ([letter, books]) => `<optgroup label="${letter}">${books.map(n => {
        return `<option value="${escapeHtml(n)}" ${n === book ? 'selected' : ''}>${escapeHtml(worldSearchLabel(n, owners))}</option>`;
    }).join('')}</optgroup>`).join('');
    const linked = [...(owners.get(book) || [])];
    const roleLine = `<div class="rs_wi_owner">${linked.length ? `<b>关联角色</b><span class="rs_wi_names">${escapeHtml(linked.join('、'))}</span>` : ''}<span class="rs_wi_tok"></span></div>`;
    if (!entries.length) {
        return {
            kind: 'world',
            pickers: `<div class="rs_wi_toolbar">${wiBookPick(bookOpts, worldSearchLabel(book, owners))}${wiGlobalBtn(book)}<span class="rs_icon rs_wi_find fa-solid fa-magnifying-glass" title="搜索条目"></span><button type="button" class="rs_plain_action rs_wi_depth_toggle" aria-expanded="false" title="深度总览">深度</button>${WI_MORE}</div>${roleLine}<span class="rs_wi_none">还没有条目</span>${WI_ADD}`,
            book,
            refs: [{ label: '打开时', text: '' }], ref: 0, initial: '', empty: '这本世界书还没有条目',
            saveLabel: '保存', closeAfterSave: false, save: async () => false,
        };
    }

    const entry = entries.find(e => String(e.uid) === String(uid)) || entries[0];
    const ordered = settings().wiByDepth ? [...entries].sort((a, b) => (Number(a.position) === 4 ? a.depth ?? 4 : Infinity) - (Number(b.position) === 4 ? b.depth ?? 4 : Infinity) || 0) : entries;
    const entryOpts = ordered.map(e =>
        `<option data-depth="${Number(e.position) === 4 ? Number(e.depth ?? 4) : ''}" data-order="${entries.indexOf(e)}" value="${e.uid}" ${e === entry ? 'selected' : ''}>${escapeHtml(wiName(e))}${e.disable ? '（已禁用）' : ''}</option>`).join('');
    const initial = lf(entry.content);
    const key = `wi:${book}:${entry.uid}`;

    return savedTarget(key, initial, {
        kind: 'world',
        pickers: `<div class="rs_wi_toolbar">${wiBookPick(bookOpts, worldSearchLabel(book, owners))}${wiGlobalBtn(book)}<span class="rs_icon rs_wi_find fa-solid fa-magnifying-glass" title="搜索条目"></span><button type="button" class="rs_plain_action rs_wi_depth_toggle" aria-expanded="false" title="深度总览">深度</button><button class="rs_plain_action rs_wi_scheme_toggle" type="button">方案</button>${WI_MORE}</div>${roleLine}
<div class="rs_wi_toolbar"><select class="rs_pick text_pole" data-pick="entry" aria-label="条目">${entryOpts}</select>
${wiToggleHtml(!entry.disable)}${WI_REN}${WI_ADD}${WI_EDEL}<span class="rs_icon rs_wi_sort fa-solid fa-arrow-down-1-9${settings().wiByDepth ? ' rs_on' : ''}" title="${settings().wiByDepth ? '现在按深度排，点一下回到原顺序' : '条目按深度排序'}"></span></div>${wiFields(entry)}`,
        book,
        uid: entry.uid,
        save: async function (text) {
            const meta = this.metaDirty ? wiMetaRead() : null;
            if (this.metaDirty && !meta) return false;
            const fresh = await ctx().loadWorldInfo(book);
            if (!fresh?.entries?.[entry.uid]) {
                toastr.error('这个条目已经不存在了');
                return false;
            }
            Object.assign(fresh.entries[entry.uid], meta, { content: text });
            await ctx().saveWorldInfo(book, fresh, true);
            try { ctx().reloadWorldInfoEditor?.(book, false); } catch { }
            if (meta) {
                this.metaDirty = false;
                $('#rs_panel .rs_wi_fields').find('input, textarea').each(function () { this.defaultValue = this.value; }).end()
                    .find('option').each(function () { this.defaultSelected = this.selected; });
                wiMetaShow(fresh.entries[entry.uid]);
            }
            await addSnaps(key, initial, text);
            toastr.success('世界书条目已保存');
            wiTokFill(book);
            return true;
        },
    });
}

function wiMetaRead() {
    const fields = $('#rs_panel .rs_wi_fields');
    const raw = fields.find('.rs_wi_depth').val();
    const depth = Number(raw);
    if (!raw || !Number.isInteger(depth) || depth < 0) {
        toastr.warning('深度须为非负整数');
        return null;
    }
    const position = Number(fields.find('.rs_wi_position').val());
    const keys = selector => (String(fields.find(selector).val()).match(/(?:^|[,，\n])\s*(\/(?:\\.|[^/\n])+\/[dgimsuvy]*|[^,，\n]+)\s*/g) || [])
        .map(value => value.replace(/^[,，\n]/, '').trim()).filter(Boolean);
    return { position, depth, key: keys('.rs_wi_keys'), keysecondary: keys('.rs_wi_secondary') };
}

function wiMetaShow(entry) {
    const position = Number(entry.position ?? 0);
    const depth = Number(entry.depth ?? 4);
    $('#rs_panel .rs_wi_pos').text(`嵌入 · ${GEN_WI_POS[position] || '未知位置'} · 深度 ${depth}`);
    $('#rs_panel [data-pick="entry"] option:selected').attr('data-depth', position === 4 ? depth : '')
        .text(wiName(entry) + (entry.disable ? '（已禁用）' : ''));
}

function wiFields(entry) {
    const position = Number(entry.position ?? 0);
    const depth = Number(entry.depth ?? 4);
    const options = GEN_WI_POS.map((name, i) => `<option value="${i}" ${position === i ? 'selected' : ''}>${name}</option>`).join('');
    const label = GEN_WI_POS[position] || '未知位置';
    return `<details class="rs_wi_fields" >
      <summary><span class="rs_wi_pos">嵌入 · ${label} · 深度 ${depth}</span><span class="rs_wi_etok"></span>${wiLightHtml(entry)}</summary>
      <div class="rs_wi_meta_row"><label>位置 <select class="text_pole rs_wi_position">${options}</select></label>
      <label>深度 <input class="text_pole rs_wi_depth" type="number" min="0" value="${depth}"></label></div>
      <label>关键词<textarea class="text_pole rs_wi_keys" rows="2">${escapeHtml((entry.key || []).join('，'))}</textarea></label>
      <label>辅助关键词<textarea class="text_pole rs_wi_secondary" rows="2">${escapeHtml((entry.keysecondary || []).join('，'))}</textarea></label>
    </details>`;
}



function wiHasSettingsEdits() {
    return $('#rs_panel .rs_wi_fields input, #rs_panel .rs_wi_fields select, #rs_panel .rs_wi_fields textarea').filter(function () {
        return this.matches('select') ? [...this.options].some(o => o.selected !== o.defaultSelected) : this.value !== this.defaultValue;
    }).length > 0;
}

const WI_MORE = '<span class="rs_icon rs_wi_more fa-solid fa-ellipsis" title="全局开关、导入导出"></span>';
const WI_REN = '<span class="rs_icon rs_wi_act fa-solid fa-pen" data-a="ren" title="改条目名字"></span>';
const WI_ADD = '<span class="rs_icon rs_wi_act fa-solid fa-plus" data-a="add" title="新建条目"></span>';
const WI_EDEL = '<span class="rs_icon rs_wi_act fa-solid fa-trash-can" data-a="del" title="删除这个条目"></span>';

async function wiEntryAct(a) {
    const t = state.target;
    if (t?.kind !== 'world') return;
    const c = ctx();
    if (a !== 'ren' && isDirty() && !(await askConfirm('这个条目还有没保存的改动，继续会丢掉，继续吗？'))) return;
    const data = structuredClone(await c.loadWorldInfo(t.book));
    if (!data?.entries) return toastr.error('读不到这本世界书');
    const e = t.uid === undefined ? null : data.entries[t.uid];
    if (a !== 'add' && !e) return toastr.error('这个条目已经不存在了');
    const base = JSON.stringify(data);
    const save = async () => {
        if (state.target !== t || JSON.stringify(await c.loadWorldInfo(t.book)) !== base) {
            toastr.warning('世界书已在别处改动，请重新打开');
            return false;
        }
        return pzWriteWorld(t.book, data);
    };
    if (a === 'ren') {
        const name = await askInput('条目名字', e.comment || '');
        if (name === null || name.trim() === String(e.comment || '')) return;
        e.comment = name.trim();
        if (!await save()) return;
        $(`#rs_panel .rs_pick[data-pick="entry"] option[value="${t.uid}"]`).text(wiName(e) + (e.disable ? '（已禁用）' : ''));
        return toastr.success('名字改好了');
    }
    if (a === 'add') {
        const name = await askInput('新条目的名字', '');
        if (name === null) return;
        const made = await pzNewWorldEntry(data);
        made.comment = name.trim();
        made.displayIndex = Math.max(-1, ...pzWorldList(data).filter(w => w !== made).map(w => Number(w.displayIndex ?? w.uid) || 0)) + 1;
        if (!await save()) return;
        clearDraft();
        showTarget(await worldTarget(t.book, made.uid));
        return toastr.success('新条目建好了，写内容后点保存');
    }
    if (!(await askConfirm(`删除条目「${wiName(e)}」？会放进回收站，${BIN_DAYS} 天内能恢复。`))) return;
    const list = pzWorldList(data);
    const i = list.indexOf(e);
    if (!(await binAdd({ type: 'wi', label: wiName(e), sub: `世界书「${t.book}」`, data: { name: t.book, item: structuredClone(e), after: list[i - 1]?.uid ?? null } }))) return toastr.error('没放进回收站，没删');
    delete data.entries[t.uid];
    if (!await save()) return;
    clearDraft();
    showTarget(await worldTarget(t.book, (list[i + 1] || list[i - 1])?.uid));
    toastr.success('删了，回收站里能找回');
}

const wfind = { seq: 0, timer: 0 };

async function wiRemoveBook(book, data) {
    data = data || await ctx().loadWorldInfo(book);
    if (!data?.entries) return false;
    if (!(await binAdd({ type: 'book', label: book, sub: `${Object.keys(data.entries).length} 个条目`, data: { name: book, data: structuredClone(data) } }))) {
        toastr.error(`「${book}」没能放进回收站，为了安全没有删`);
        return false;
    }
    const wi = await pzWorldApi();
    try {
        return wi?.deleteWorldInfo ? !!(await wi.deleteWorldInfo(book)) : !!(await apiPost('/api/worldinfo/delete', { name: book }))?.ok;
    } catch (e) {
        console.error('[重生成拼接] 删除世界书失败', e);
        return false;
    }
}

async function wiOrphanBooks(gone) {
    const c = ctx();
    const wi = await pzWorldApi();
    const lore = wi?.world_info?.charLore || [];
    const goneNames = new Set(gone.map(x => x.avatar.replace(/\.[^.]+$/, '')));
    const books = new Set(gone.map(x => x.world).filter(Boolean));
    for (const l of lore) if (goneNames.has(l.name)) (l.extraBooks || []).forEach(b => books.add(b));
    if ((c.characters || []).some(x => x?.avatar && !('world' in (x.data?.extensions || {})))) return [];
    const { pu } = await personaInfo();
    const used = new Set([
        ...(c.characters || []).map(x => x?.data?.extensions?.world).filter(Boolean),
        ...lore.filter(l => !goneNames.has(l.name)).flatMap(l => l.extraBooks || []),
        ...(wi?.selected_world_info || []),
        pu.persona_description_lorebook,
        ...Object.values(pu.persona_descriptions || {}).map(d => d?.lorebook),
    ].filter(Boolean));
    const names = worldNames();
    return [...books].filter(b => names.includes(b) && !used.has(b));
}

function wiGlobalNames() {
    return $('#world_info option:selected').map((_, o) => o.textContent.trim()).get();
}

function wiSetGlobalNames(names) {
    const $s = $('#world_info');
    if (!$s.length) return false;
    const want = new Set(names);
    const vals = $s.find('option').filter((_, o) => want.has(o.textContent.trim())).map((_, o) => o.value).get();
    const now = $s.val() || [];
    if (vals.length === now.length && vals.every(v => now.includes(v))) return true;
    $s.val(vals).trigger('change');
    return true;
}

function bindScope(scope) {
    const c = ctx();
    if (scope === 'chat') {
        const id = c.getCurrentChatId?.();
        return id ? { id: String(id), label: '这个聊天' } : null;
    }
    const ch = currentChar();
    return ch?.avatar ? { id: ch.avatar, label: `角色「${ch.name}」` } : null;
}

function bindGet(scope, id) {
    const b = settings().binds?.[scope]?.[id];
    return { books: Array.isArray(b?.books) ? b.books : [], theme: String(b?.theme || ''), combo: String(b?.combo || ''), sch: b?.sch?.preset && b.sch.name ? b.sch : null };
}

function bindSet(scope, id, patch) {
    const s = settings();
    s.binds = s.binds && typeof s.binds === 'object' ? s.binds : { chat: {}, char: {} };
    s.binds[scope] = s.binds[scope] || {};
    const next = { ...bindGet(scope, id), ...patch };
    if (!next.books.length && !next.theme && !next.sch && !next.combo) delete s.binds[scope][id];
    else s.binds[scope][id] = next;
    ctx().saveSettingsDebounced();
}

function bindAll() {
    const b = settings().binds || {};
    return ['chat', 'char'].flatMap(scope => Object.entries(b[scope] || {}).map(([id, v]) => ({ scope, id, books: v?.books || [], theme: v?.theme || '' })));
}

function bindHere() {
    const chat = bindScope('chat');
    const ch = bindScope('char');
    const a = chat ? bindGet('chat', chat.id) : { books: [], theme: '' };
    const b = ch ? bindGet('char', ch.id) : { books: [], theme: '' };
    return { books: [...new Set([...a.books, ...b.books])], theme: a.theme || b.theme };
}

let bindTimer = 0;

function bindApplySoon() {
    clearTimeout(bindTimer);
    bindTimer = setTimeout(bindApply, 400);
}

let bindChain = Promise.resolve();

function bindApply() {
    bindChain = bindChain.then(bindRun).catch(e => console.warn('[重生成拼接] 应用绑定失败', e));
    return bindChain;
}

async function bindRun() {
    const s = settings();
    const comboName = wiComboBound();
    const combo = comboName ? (await idbGet(WI_COMBO_KEY)).find(x => x.name === comboName) : null;
    const managed = new Set(bindAll().flatMap(x => x.books));
    const here = bindHere();
    const names = worldNames();
    if (names.length && (managed.size || combo || s.comboHome)) {
        let keep = wiGlobalNames().filter(n => !managed.has(n));
        if (combo) {
            s.comboHome = s.comboHome || keep;
            keep = combo.books;
            ctx().saveSettingsDebounced();
        } else if (s.comboHome) {
            keep = s.comboHome;
            s.comboHome = null;
            ctx().saveSettingsDebounced();
        }
        wiSetGlobalNames([...new Set([...keep, ...here.books])].filter(n => names.includes(n)));
    }
    await bindTheme(here.theme);
    await bindSch(pzSchBound('chat') || pzSchBound('char'));
    await bindWi(combo);
}

const WI_BIND_FIELDS = ['disable', 'constant', 'vectorized'];
const WI_TEXT_FIELDS = ['content', 'comment'];
const WI_COMBO_KEY = 'wiCombos';

const WI_SNAP_FIELDS = [...WI_BIND_FIELDS, ...WI_TEXT_FIELDS];

const wiSnapValue = (k, v) => WI_TEXT_FIELDS.includes(k) ? String(v ?? '') : !!v;
const wiSnap = e => Object.fromEntries(WI_SNAP_FIELDS.map(k => [k, wiSnapValue(k, e[k])]));
const wiSnapAll = data => Object.entries(data.entries).map(([id, e]) => [id, wiSnap(e)]);

function wiHomeRead(home) {
    if (!Array.isArray(home)) return home || null;
    return { name: '', e: Object.fromEntries(home.map(([id, v]) => [id, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, [x]]))])) };
}

async function wiHomeSync(book, home, data) {
    const edits = {};
    const all = Object.entries(home.e).flatMap(([id, fields]) => data.entries[id]
        ? Object.entries(fields).map(([k, pair]) => ({ id, k, pair, now: wiSnapValue(k, data.entries[id][k]) })) : []);
    const swapped = all.filter(x => x.pair.length > 1);
    const landed = !swapped.length || swapped.some(x => x.now === x.pair[1]);
    for (const { id, k, pair, now } of all) {
        const edited = now !== pair[pair.length - 1] && (WI_TEXT_FIELDS.includes(k) ? now !== pair[0] : landed);
        if (edited) (edits[id] ||= {})[k] = now;
    }
    if (!Object.keys(edits).length) return edits;
    let kept = false;
    await idbUpdate(WI_COMBO_KEY, list => list.map(x => {
        if (x.name !== home.name || !x.entries[book]) return x;
        kept = true;
        return { ...x, entries: { ...x.entries, [book]: x.entries[book].map(([id, v]) => [id, edits[id] ? { ...v, ...edits[id] } : v]) } };
    }));
    if (!kept) {
        toastr.warning(`「${book}」里改过的内容没能存回方案「${home.name}」，先保留在条目里`);
        return null;
    }
    for (const [id, fields] of Object.entries(edits)) {
        for (const [k, v] of Object.entries(fields)) home.e[id][k] = [home.e[id][k][0], v];
    }
    return edits;
}

async function wiHomeRestore(book, home, data) {
    const edits = await wiHomeSync(book, home, data);
    for (const [id, fields] of Object.entries(home.e)) {
        const e = data.entries[id];
        if (!e) continue;
        for (const [k, pair] of Object.entries(fields)) {
            if (!edits && wiSnapValue(k, e[k]) !== pair[pair.length - 1]) continue;
            e[k] = pair[0];
        }
    }
}

async function saveSettingsNow() {
    try { await (await import('/script.js')).saveSettings(); } catch { ctx().saveSettingsDebounced(); }
}

async function bindWi(combo) {
    const s = settings();
    const snaps = combo?.entries || {};
    const books = new Set([...Object.keys(snaps), ...Object.keys(s.wiHome || {})]);
    for (const book of books) {
        const home = wiHomeRead(s.wiHome?.[book]);
        if ((!snaps[book] && !home) || !worldNames().includes(book)) continue;
        const t = state.target?.kind === 'world' && state.target.book === book ? state.target : null;
        if (t && (isDirty() || wiHasSettingsEdits())) {
            toastr.warning(`「${book}」还有没保存的改动，方案先没换`);
            continue;
        }
        const data = structuredClone(await ctx().loadWorldInfo(book));
        if (!data?.entries) continue;
        const before = JSON.stringify(data);
        if (home) await wiHomeRestore(book, home, data);
        const use = snaps[book] ? (await idbGet(WI_COMBO_KEY)).find(x => x.name === combo.name)?.entries[book] : null;
        const next = { name: combo?.name || '', e: {} };
        for (const [id, snap] of use || []) {
            const e = data.entries[id];
            if (!e) continue;
            next.e[id] = {};
            for (const k of WI_SNAP_FIELDS) {
                if (!(k in snap)) continue;
                const orig = wiSnapValue(k, e[k]);
                const value = wiSnapValue(k, snap[k]);
                next.e[id][k] = orig === value ? [orig] : [orig, value];
                e[k] = value;
            }
        }
        const changed = JSON.stringify(data) !== before;
        const old = s.wiHome?.[book];
        s.wiHome = { ...s.wiHome };
        if (use) {
            s.wiHome[book] = next;
            if (changed) await saveSettingsNow();
        }
        if (changed && !await pzWriteWorld(book, data)) {
            if (old) s.wiHome[book] = old;
            else delete s.wiHome[book];
            ctx().saveSettingsDebounced();
            continue;
        }
        if (!use) delete s.wiHome[book];
        ctx().saveSettingsDebounced();
        if (!changed || !t || state.target !== t) continue;
        const fresh = await worldTarget(book, t.uid);
        if (!fresh || state.target !== t) continue;
        showTarget(fresh);
    }
}

function wiComboBoundAt(scope) {
    const here = bindScope(scope);
    return here ? bindGet(scope, here.id).combo : '';
}

function wiComboBound() {
    return wiComboBoundAt('chat') || wiComboBoundAt('char');
}

async function wiCharBooks() {
    const ch = currentChar();
    if (!ch) return [];
    const owners = await worldOwners();
    return worldNames().filter(n => owners.get(n)?.has(ch.name));
}

async function wiComboSave(name) {
    const books = wiGlobalNames();
    const char = await wiCharBooks();
    const entries = {};
    for (const book of new Set([...books, ...char])) {
        const data = await ctx().loadWorldInfo(book);
        if (!data?.entries) return toastr.error(`读不到「${book}」，没有保存`);
        entries[book] = wiSnapAll(data);
    }
    if (!Object.keys(entries).length) return toastr.info('没有全局开着的书，这个角色也没有世界书');
    const combo = { name, books, char, entries };
    const next = await idbUpdate(WI_COMBO_KEY, list => list.some(x => x.name === name) ? list.map(x => x.name === name ? combo : x) : [...list, combo]);
    if (!next) return toastr.error('未能保存方案');
    if (wiComboBound() === name) await bindApply();
    toastr.success(`已保存「${name}」：${Object.keys(entries).length} 本`);
}

async function wiComboApply(combo) {
    if (state.target?.kind === 'world' && (isDirty() || wiHasSettingsEdits())) return toastr.info('请先保存当前条目');
    const bound = wiComboBound();
    if (bound) {
        const scope = wiComboBoundAt('chat') ? 'chat' : 'char';
        const here = bindScope(scope);
        bindSet(scope, here.id, { combo: combo.name });
        await bindApply();
        return toastr.success(bound === combo.name ? `换回了「${combo.name}」` : `${here.label}改绑「${combo.name}」了`);
    }
    if (!(await askConfirm(`应用「${combo.name}」会把里面这些书的条目开关、正文和名字换成方案里的。继续吗？`))) return;
    const names = worldNames();
    let lost = 0;
    for (const [book, list] of Object.entries(combo.entries)) {
        if (!names.includes(book)) { lost++; continue; }
        const data = structuredClone(await ctx().loadWorldInfo(book));
        if (!data?.entries) return toastr.error(`读不到「${book}」`);
        const before = JSON.stringify(data);
        for (const [id, snap] of list) {
            if (data.entries[id]) Object.assign(data.entries[id], snap);
        }
        if (JSON.stringify(data) !== before && !(await pzWriteWorld(book, data))) return;
        delete settings().wiHome?.[book];
    }
    settings().comboHome = null;
    ctx().saveSettingsDebounced();
    wiSetGlobalNames([...new Set([...combo.books, ...bindHere().books])].filter(n => names.includes(n)));
    if (state.target?.kind === 'world') {
        const next = await worldTarget(state.target.book, state.target.uid);
        if (next) showTarget(next);
    }
    toastr.success(`换成了「${combo.name}」${lost ? `，有 ${lost} 本已经不在了` : ''}`);
}

async function wiComboBind(scope, name) {
    const here = bindScope(scope);
    if (!here) return toastr.warning(scope === 'chat' ? '先打开一个聊天' : '先选一个角色');
    if (state.target?.kind === 'world' && (isDirty() || wiHasSettingsEdits())) return toastr.info('请先保存当前条目');
    const off = bindGet(scope, here.id).combo === name;
    bindSet(scope, here.id, { combo: off ? '' : name });
    await bindApply();
    toastr.success(off ? `「${name}」不再绑${here.label}` : `「${name}」绑到了${here.label}：进来自动换上，离开换回`);
}

async function wiComboDelete(name) {
    if (!(await askConfirm(`删除方案「${name}」？`))) return;
    if (!(await idbUpdate(WI_COMBO_KEY, list => list.filter(x => x.name !== name)))) return toastr.error('未能删除方案');
    for (const scope of ['chat', 'char']) {
        for (const [id, b] of Object.entries(settings().binds?.[scope] || {})) {
            if (b.combo === name) bindSet(scope, id, { combo: '' });
        }
    }
    await bindApply();
    toastr.success('已删除方案');
}

async function wiComboPatch(name, book, id, patch) {
    const next = await idbUpdate(WI_COMBO_KEY, list => list.map(x => x.name !== name ? x
        : { ...x, entries: { ...x.entries, [book]: x.entries[book].map(([i, v]) => [i, i === id ? { ...v, ...patch } : v]) } }));
    if (!next) return toastr.error('没能存进方案');
    if (wiComboBound() === name) await bindApply();
    return true;
}

async function wiComboMembers(name, change) {
    const next = await idbUpdate(WI_COMBO_KEY, list => list.map(x => x.name === name ? change(x) : x));
    if (!next) return toastr.error('没能存进方案');
    if (wiComboBound() === name) await bindApply();
    return true;
}

async function wiComboAddBook(name, book) {
    const data = await ctx().loadWorldInfo(book);
    if (!data?.entries) return toastr.error(`读不到「${book}」`);
    const list = wiSnapAll(data);
    const isChar = (await wiCharBooks()).includes(book);
    return wiComboMembers(name, x => ({
        ...x,
        books: isChar ? x.books : [...new Set([...x.books, book])],
        char: isChar ? [...new Set([...x.char, book])] : x.char,
        entries: { ...x.entries, [book]: list },
    }));
}

function wiComboDropBook(name, book) {
    return wiComboMembers(name, x => {
        const entries = { ...x.entries };
        delete entries[book];
        return { ...x, books: x.books.filter(b => b !== book), char: x.char.filter(b => b !== book), entries };
    });
}

async function wiComboEditBook(book, edit) {
    const t = state.target?.kind === 'world' && state.target.book === book ? state.target : null;
    if (t && (isDirty() || wiHasSettingsEdits())) {
        toastr.info('请先保存当前条目');
        return null;
    }
    const data = structuredClone(await ctx().loadWorldInfo(book));
    if (!data?.entries) {
        toastr.error('读不到这本世界书');
        return null;
    }
    const done = await edit(data);
    if (done === null || !(await pzWriteWorld(book, data))) return null;
    if (t && state.target === t) {
        const fresh = await worldTarget(book, t.uid);
        if (fresh && state.target === t) showTarget(fresh);
    }
    return done;
}

async function wiComboNewEntry(name, book) {
    const title = await askInput('新条目的名字', '');
    if (title === null) return null;
    const made = await wiComboEditBook(book, async data => {
        const e = await pzNewWorldEntry(data);
        e.comment = title.trim();
        e.displayIndex = Math.max(-1, ...pzWorldList(data).filter(w => w !== e).map(w => Number(w.displayIndex ?? w.uid) || 0)) + 1;
        return e;
    });
    if (!made) return null;
    const id = String(made.uid);
    const snap = wiSnap(made);
    if (!(await wiComboMembers(name, x => ({ ...x, entries: { ...x.entries, [book]: [...x.entries[book], [id, snap]] } })))) return null;
    return id;
}

async function wiComboDelEntry(book, id, title) {
    if (!(await askConfirm(`从「${book}」里删除条目「${title}」？会放进回收站，${BIN_DAYS} 天内能恢复。`))) return null;
    const done = await wiComboEditBook(book, async data => {
        const e = data.entries[id];
        if (!e) return true;
        const list = pzWorldList(data);
        const i = list.indexOf(e);
        if (!(await binAdd({ type: 'wi', label: wiName(e), sub: `世界书「${book}」`, data: { name: book, item: structuredClone(e), after: list[i - 1]?.uid ?? null } }))) {
            toastr.error('没放进回收站，没删');
            return null;
        }
        delete data.entries[id];
        return true;
    });
    if (!done) return null;
    delete settings().wiHome?.[book]?.e?.[id];
    ctx().saveSettingsDebounced();
    await idbUpdate(WI_COMBO_KEY, list => list.map(x => x.entries[book]
        ? { ...x, entries: { ...x.entries, [book]: x.entries[book].filter(([i]) => i !== id) } } : x));
    return true;
}

async function wiSchemeSheet(view = { combo: -1, book: '', entry: null, top: 0 }) {
    const curBook = state.target?.kind === 'world' ? state.target.book : null;
    if (!curBook) return;
    for (const [book, raw] of Object.entries(settings().wiHome || {})) {
        const home = wiHomeRead(raw);
        const data = worldNames().includes(book) ? await ctx().loadWorldInfo(book) : null;
        if (data?.entries && await wiHomeSync(book, home, data)) settings().wiHome[book] = home;
    }
    let list = await idbGet(WI_COMBO_KEY);
    if (state.target?.kind !== 'world') return;
    const scopes = [['chat', '这个聊天'], ['char', '这个角色']].map(([scope, word]) => ({ scope, word, here: bindScope(scope) })).filter(x => x.here);
    const chip = (a, on, text) => `<span class="rs_pz_card_btn${on ? ' rs_on' : ''}" data-a="${a}">${text}</span>`;
    const caret = open => `<i class="fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}"></i>`;
    $('#rs_menu').remove();
    const $m = $('<div id="rs_menu"><div class="rs_shelf_sheet_in rs_sch_sheet"><div class="rs_shelf_sheet_top"><div><b>世界书方案</b><div class="rs_pz_pv">记下全局开着的书和角色世界书，连条目开关和内容</div></div></div><div class="rs_wi_glist"></div><div class="rs_shelf_act rs_shelf_cancel">完成</div></div></div>');
    const entryHtml = ([id, v]) => {
        const open = view.entry === id;
        return `<div class="rs_sch_entry" data-id="${escapeHtml(id)}"><div class="rs_sch_line"><span class="rs_sch_name">${caret(open)}${escapeHtml(v.comment || `条目 ${id}`)}</span><span class="rs_sch_lamp${v.constant ? ' rs_blue' : ''}">${v.constant ? '蓝灯' : v.vectorized ? '向量' : '绿灯'}</span><span class="rs_sch_sw fa-solid ${v.disable ? 'fa-toggle-off' : 'fa-toggle-on rs_on'}"></span></div>${open ? `<textarea class="text_pole rs_sch_text" rows="10">${escapeHtml(v.content)}</textarea><div class="rs_sch_btns"><span class="rs_pz_card_btn" data-b="keep">保存内容</span><span class="rs_pz_card_btn" data-b="del">删除条目</span></div>` : ''}</div>`;
    };
    const bookHtml = (combo, book) => {
        const open = view.book === book;
        const tags = [combo.books.includes(book) && '全局', combo.char.includes(book) && '角色'].filter(Boolean).join(' · ');
        const on = combo.entries[book].filter(([, v]) => !v.disable).length;
        return `<div class="rs_sch_book" data-book="${escapeHtml(book)}"><div class="rs_sch_line"><span class="rs_sch_name">${caret(open)}${escapeHtml(book)}</span><span class="rs_sch_light">${tags ? tags + ' · ' : ''}${on}/${combo.entries[book].length}</span></div>${open ? `${combo.entries[book].map(entryHtml).join('')}<div class="rs_sch_btns"><span class="rs_pz_card_btn" data-b="add">＋ 新条目</span><span class="rs_pz_card_btn" data-b="drop">移出方案</span></div>` : ''}</div>`;
    };
    const draw = () => {
        const bindRow = scopes.length ? `<div class="rs_sch_head">把「${escapeHtml(curBook)}」整本绑到（进来自动全局启用）</div><div class="rs_sch_btns">${scopes.map(x => chip(`book-${x.scope}`, bindGet(x.scope, x.here.id).books.includes(curBook), x.word)).join('')}</div>` : '';
        const rows = list.map((x, i) => {
            const open = view.combo === i;
            const bound = scopes.filter(sc => wiComboBoundAt(sc.scope) === x.name);
            const books = Object.keys(x.entries);
            return `<div class="rs_sch_row" data-i="${i}"><div class="rs_sch_line rs_sch_top"><span class="rs_sch_name">${caret(open)}${escapeHtml(x.name)}</span><span class="rs_sch_light">${bound.length ? `绑着${bound.map(sc => sc.word).join('、')} · ` : ''}${books.length} 本</span></div>${open ? `<div class="rs_sch_btns">${chip('apply', false, '应用')}${scopes.map(sc => chip(sc.scope, wiComboBoundAt(sc.scope) === x.name, sc.scope === 'chat' ? '绑聊天' : '绑角色')).join('')}${chip('save', false, '覆盖')}${chip('delete', false, '删除')}</div>${books.map(b => bookHtml(x, b)).join('')}<div class="rs_sch_btns"><span class="rs_pz_card_btn" data-b="pick">＋ 增选世界书</span></div>` : ''}</div>`;
        }).join('');
        $m.find('.rs_wi_glist').html(`<div class="rs_shelf_act rs_sch_new">＋ 把现在的存成方案</div>${rows || '<div class="rs_empty">还没有方案</div>'}${bindRow}`);
    };
    draw();
    const reopen = () => { if (state.target?.kind === 'world') wiSchemeSheet({ ...view, top: $m.find('.rs_shelf_sheet_in').scrollTop() }); };
    const comboOf = el => list[Number(el.closest('.rs_sch_row').dataset.i)];
    $m.on('click', '.rs_sch_new', async () => {
        if (!(await leave())) return;
        const name = await pzAskText('世界书方案名', `方案 ${list.length + 1}`);
        if (!name) return;
        if (list.some(x => x.name === name) && !(await askConfirm(`覆盖「${name}」？`))) return;
        await wiComboSave(name);
        reopen();
    });
    $m.on('click', '.rs_sch_top', async function () {
        if (!(await leave())) return;
        const i = Number(this.closest('.rs_sch_row').dataset.i);
        view = { ...view, combo: view.combo === i ? -1 : i, book: '', entry: null };
        draw();
    });
    $m.on('click', '.rs_sch_book > .rs_sch_line', async function () {
        if (!(await leave())) return;
        const book = this.parentElement.dataset.book;
        view = { ...view, book: view.book === book ? '' : book, entry: null };
        draw();
    });
    $m.on('click', '.rs_sch_entry .rs_sch_name', async function () {
        if (!(await leave())) return;
        const id = this.closest('.rs_sch_entry').dataset.id;
        view.entry = view.entry === id ? null : id;
        draw();
    });
    const draft = () => {
        const ta = $m.find('.rs_sch_text')[0];
        return ta && ta.value !== ta.defaultValue ? ta.value : null;
    };
    const leave = async () => draft() === null || await askConfirm('条目正文改了还没保存，要丢掉吗？');
    const patch = async (el, make) => {
        const text = el.dataset.b === 'keep' ? null : draft();
        const combo = comboOf(el);
        const book = el.closest('.rs_sch_book').dataset.book;
        const id = el.closest('.rs_sch_entry').dataset.id;
        const entry = combo.entries[book].find(([i]) => i === id)[1];
        if (!(await wiComboPatch(combo.name, book, id, make(entry)))) return false;
        list = await idbGet(WI_COMBO_KEY);
        draw();
        if (text !== null) $m.find('.rs_sch_text').val(text);
        return true;
    };
    $m.on('click', '.rs_sch_sw', function () { patch(this, v => ({ disable: !v.disable })); });
    $m.on('click', '.rs_sch_lamp', function () { patch(this, v => ({ constant: !v.constant, vectorized: false })); });
    const pick = async combo => {
        const top = $m.find('.rs_shelf_sheet_in').scrollTop();
        const rest = worldNames().filter(n => !combo.entries[n]);
        const owners = await worldOwners();
        const chosen = new Set();
        let hits = new Map(rest.map(n => [n, '']));
        let seq = 0;
        $m.find('.rs_wi_glist').html('<div class="rs_pz_filter"><input type="text" class="rs_wi_gq rs_sch_q" placeholder="搜书名、角色、条目、内容"></div><div class="rs_sch_found"></div><div class="rs_sch_btns"><span class="rs_pz_card_btn" data-b="ok">加进方案</span><span class="rs_pz_card_btn" data-b="back">返回</span></div>');
        const list$ = () => $m.find('.rs_sch_found').html(rest.filter(n => hits.has(n)).map(n => `<div class="rs_pz_row rs_wi_grow rs_sch_cand" data-n="${escapeHtml(n)}"><span class="rs_wi_gck ${chosen.has(n) ? 'fa-solid fa-square-check' : 'rs_wi_box'}"></span><div class="rs_pz_main"><div class="rs_pz_nm">${escapeHtml(worldSearchLabel(n, owners))}</div>${hits.get(n) ? `<div class="rs_pz_pv">${escapeHtml(hits.get(n))}</div>` : ''}</div></div>`).join('') || '<div class="rs_empty">没找到</div>');
        list$();
        $m.find('.rs_shelf_sheet_in').scrollTop(0);
        $m.off('.pick');
        $m.on('input.pick', '.rs_sch_q', async function () {
            const mine = ++seq;
            const found = await wiSearch(this.value.trim().toLowerCase(), rest);
            if (mine !== seq) return;
            hits = found;
            list$();
        });
        $m.on('click.pick', '.rs_sch_cand', function () {
            const n = this.dataset.n;
            if (chosen.has(n)) chosen.delete(n);
            else chosen.add(n);
            list$();
        });
        $m.on('click.pick', '[data-b="ok"], [data-b="back"]', async function () {
            const ok = this.dataset.b === 'ok';
            $m.off('.pick');
            if (ok) for (const n of chosen) await wiComboAddBook(combo.name, n);
            list = await idbGet(WI_COMBO_KEY);
            draw();
            $m.find('.rs_shelf_sheet_in').scrollTop(top);
        });
    };
    $m.on('click', '[data-b="keep"], [data-b="del"], [data-b="add"], [data-b="drop"], [data-b="pick"]', async function () {
        const act = this.dataset.b;
        if (act === 'keep') {
            const content = this.closest('.rs_sch_entry').querySelector('.rs_sch_text').value;
            if (await patch(this, () => ({ content }))) toastr.success('内容存进方案了');
            return;
        }
        if (act !== 'del' && !(await leave())) return;
        const combo = comboOf(this);
        if (act === 'pick') return pick(combo);
        const book = this.closest('.rs_sch_book').dataset.book;
        const keep = { ...view, top: $m.find('.rs_shelf_sheet_in').scrollTop() };
        if (act === 'drop') {
            if (await askConfirm(`把「${book}」移出「${combo.name}」？书本身不删。`)) await wiComboDropBook(combo.name, book);
        } else if (act === 'add') {
            const id = await wiComboNewEntry(combo.name, book);
            if (id) keep.entry = id;
        } else {
            const id = this.closest('.rs_sch_entry').dataset.id;
            const entry = combo.entries[book].find(([i]) => i === id)[1];
            if (await wiComboDelEntry(book, id, entry.comment || `条目 ${id}`)) keep.entry = null;
        }
        if (state.target?.kind === 'world') wiSchemeSheet(keep);
    });
    $m.on('click', '[data-a]', async function () {
        const a = this.dataset.a;
        if (!(await leave())) return;
        if (a.startsWith('book-')) {
            wiBind(a.slice(5), curBook);
            return draw();
        }
        const combo = comboOf(this);
        if (a === 'apply') await wiComboApply(combo);
        else if (a === 'save') { if (await askConfirm(`用现在的状态覆盖「${combo.name}」？`)) await wiComboSave(combo.name); }
        else if (a === 'delete') { await wiComboDelete(combo.name); view = { ...view, combo: -1 }; }
        else await wiComboBind(a, combo.name);
        reopen();
    });
    const close = async () => { if (await leave()) $m.remove(); };
    $m.on('click', '.rs_shelf_cancel', close);
    $m.on('click', e => { if (e.target === $m[0]) close(); });
    $('#rs_panel').append($m);
    $m.find('.rs_shelf_sheet_in').scrollTop(view.top);
}

async function schTextRevert(pm) {
    const s = settings();
    const h = s.schHome?.text;
    if (!h) return true;
    if (pm.getSelectedPresetName() === h.preset) {
        const live = await pzLive(pm);
        if (!live?.prompts) return false;
        const key = `pzsch:${h.preset}:${h.name}`;
        const texts = await idbGet(key);
        const file = structuredClone(pzStored(pm, h.preset)?.preset || null);
        let edited = false;
        let stale = false;
        for (const [id, [orig, applied = orig]] of Object.entries(h.e)) {
            const p = live.prompts.find(x => x.identifier === id);
            if (!p) continue;
            const now = p.content ?? '';
            if (now !== applied.content && now !== orig.content) {
                const t = texts.find(x => x.id === id);
                if (!t) continue;
                Object.assign(t, { content: now, name: p.name, role: p.role });
                edited = true;
            }
            const q = file?.prompts?.find(x => x.identifier === id);
            if (q && applied !== orig && (q.content ?? '') === applied.content) {
                q.content = orig.content;
                if (orig.name) q.name = orig.name;
                if (orig.role) q.role = orig.role;
                stale = true;
            }
            p.content = orig.content;
            if (orig.name) p.name = orig.name;
            if (orig.role) p.role = orig.role;
        }
        if (edited && !await idbPut(key, texts)) return false;
        if (stale) await presetSave(pm, h.preset, file);
    }
    s.schHome.text = null;
    ctx().saveSettingsDebounced();
    return true;
}

async function schTextApply(live, want) {
    const e = {};
    for (const t of await idbGet(`pzsch:${want.preset}:${want.name}`)) {
        const p = live.prompts?.find(x => x.identifier === t.id);
        if (!p || p.marker) continue;
        const orig = { content: p.content ?? '', name: p.name, role: p.role };
        e[t.id] = orig.content === t.content ? [orig] : [orig, { content: t.content }];
        p.content = t.content;
        if (t.name) p.name = t.name;
        if (t.role) p.role = t.role;
    }
    settings().schHome.text = { preset: want.preset, name: want.name, e };
}

async function bindSch(want) {
    const s = settings();
    if (!want && !s.schHome) return;
    const pm = await pzPM();
    if (!pm) return;
    const x = want ? s.pzSchemes?.[want.preset]?.find(y => y.name === want.name) : null;
    if (want && !x) return;
    if (state.target?.kind === 'preset' && pz.tgt?.dirty) return toastr.warning('预设缝合里还有没保存的改动，开关方案先没换');
    if (!(await schTextRevert(pm))) return toastr.error('方案里改过的内容没能存回去，先没换');
    if (want && !s.schHome) {
        const name = pm.getSelectedPresetName();
        const live = await pzLive(pm);
        if (!Array.isArray(live?.prompt_order)) return;
        s.schHome = { preset: name, on: pzOrder(live, false)?.order.filter(o => o.enabled).map(o => o.identifier) || [] };
    }
    const preset = want ? want.preset : s.schHome.preset;
    const on = want ? x.on : s.schHome.on;
    if (!(await presetSwitch(preset))) return;
    const live = await pzLive(pm);
    const order = live && pzOrder(live, false)?.order;
    if (!order) return;
    const set = new Set(on);
    order.forEach(o => { o.enabled = set.has(o.identifier); });
    if (x?.withText) await schTextApply(live, want);
    if (!want) s.schHome = null;
    ctx().saveSettingsDebounced();
    try { (await import('/scripts/openai.js')).promptManager?.render?.(false); } catch { }
    if (state.target?.kind === 'preset' && pz.tgt?.name === preset && await pzSetTarget(preset)) pzRender();
}

function themeNow() {
    return String($('#themes').val() || '');
}

async function bindTheme(want) {
    const s = settings();
    const now = themeNow();
    if (!$('#themes').length || !now) return;
    let target = '';
    if (want) {
        if (!thOpt(want)) return;
        if (!s.themeAuto) s.themeHome = now;
        target = want;
    } else if (s.themeAuto) {
        target = s.themeHome && thOpt(s.themeHome) ? s.themeHome : '';
    }
    if (!target) {
        if (s.themeAuto) {
            s.themeAuto = '';
            ctx().saveSettingsDebounced();
        }
        return;
    }
    if (target !== now) {
        if (state.target?.kind === 'css' && bzDirty()) return toastr.warning(`这里绑了主题「${target}」，但美化页还有没保存的改动，先没换`);
        $('#themes').val(target).trigger('change');
        await wait(200);
        if (state.target?.kind === 'css') {
            bzLoad();
            thRender(true);
        }
    }
    s.themeAuto = want ? target : '';
    if (!want) s.themeHome = '';
    ctx().saveSettingsDebounced();
}

function bindTagText(scope, kind, value) {
    const here = bindScope(scope);
    const hits = bindAll().filter(x => x.scope === scope && (kind === 'theme' ? x.theme === value : x.books.includes(value)));
    if (!hits.length) return '';
    const mine = here && hits.some(x => x.id === here.id);
    const others = hits.length - (mine ? 1 : 0);
    const what = scope === 'chat' ? '聊天' : '角色';
    return [mine ? `绑了${here.label}` : '', others ? `另有 ${others} 个${what}` : ''].filter(Boolean).join('，');
}

function wiMore() {
    const book = state.target?.kind === 'world' ? state.target.book : null;
    if (!book) return;
    const on = wiGlobalNames().includes(book);
    rsMenu(`世界书「${book}」`, [
        { t: '新建世界书', fn: wiCreate },
        { t: on ? '关掉全局启用' : '全局启用这本', fn: () => wiToggleGlobal(book) },
        { t: '导出这本（json）', fn: () => wiExport(book) },
        { t: '导入世界书（json，可多选）', fn: () => wiImport(ioPick('.json,application/json', true)) },
        { t: '删除这整本世界书', danger: true, fn: wiDeleteBook },
    ]);
}

function wiGlobalBtn(book) {
    const on = wiGlobalNames().includes(book);
    return `<button type="button" class="rs_pz_card_btn rs_wi_gbtn${on ? ' rs_on' : ''}" title="${on ? '这本现在全局启用，点一下关掉' : '点一下全局启用这本'}">全局</button>`;
}

function wiToggleGlobal(book) {
    const cur = wiGlobalNames();
    const on = cur.includes(book);
    if (!wiSetGlobalNames(on ? cur.filter(n => n !== book) : [...cur, book])) return toastr.error('这个版本的酒馆找不到全局世界书开关');
    const bound = bindAll().some(x => x.books.includes(book));
    if (state.target?.kind === 'world' && state.target.book === book) $('#rs_panel .rs_wi_gbtn').replaceWith(wiGlobalBtn(book));
    toastr.success(`${on ? '关掉了' : '打开了'}「${book}」的全局启用${bound ? '。它绑了聊天或角色，切聊天时会按绑定重新开关' : ''}`);
}

async function wiTokFill(book) {
    const data = await ctx().loadWorldInfo(book);
    const entries = Object.values(data?.entries || {});
    const count = ctx().getTokenCountAsync || (t => Promise.resolve(Math.ceil(t.length / 2)));
    const ns = await Promise.all(entries.map(e => Promise.resolve(count(String(e.content || ''))).catch(() => 0)));
    if (state.target?.kind !== 'world' || state.target.book !== book) return;
    const sum = keep => entries.reduce((a, e, i) => a + (keep(e) ? Number(ns[i]) || 0 : 0), 0);
    const green = sum(e => !e.disable && !e.constant && !e.vectorized);
    $('#rs_panel .rs_wi_tok').text(entries.length ? `${sum(() => true).toLocaleString()} token（启用 ${sum(e => !e.disable).toLocaleString()}，绿灯 ${green.toLocaleString()}）` : '');
}

function wiLightHtml(entry) {
    const [cls, name] = entry.constant ? ['rs_blue', '蓝灯'] : entry.vectorized ? ['rs_vec', '向量'] : ['rs_green', '绿灯'];
    return `<button type="button" class="rs_wi_light ${cls}" title="点一下切换蓝灯和绿灯"><i></i>${name}</button>`;
}

async function toggleWorldLight() {
    const t = state.target;
    if (t?.kind !== 'world' || t.uid === undefined) return;
    const c = ctx();
    const fresh = await c.loadWorldInfo(t.book);
    const entry = fresh?.entries?.[t.uid];
    if (!entry) return toastr.error('这个条目已经不存在了');
    entry.constant = !entry.constant;
    entry.vectorized = false;
    if (await c.saveWorldInfo(t.book, fresh, true) === false) return toastr.error('保存世界书失败');
    try { c.reloadWorldInfoEditor?.(t.book, false); } catch { }
    $('#rs_panel .rs_wi_light').replaceWith(wiLightHtml(entry));
    if (!entry.constant && !(entry.key || []).length) toastr.info('改成绿灯了。这个条目还没有关键词，填了才会触发');
    wiTokFill(t.book);
}

let bodyTokTimer = 0;
function bodyTok() {
    clearTimeout(bodyTokTimer);
    bodyTokTimer = setTimeout(async () => {
        const kind = state.target?.kind;
        const $el = $(kind === 'world' ? '#rs_panel .rs_wi_etok' : '#rs_panel .rs_body_tok');
        $('#rs_panel .rs_body_tok').toggle(kind === 'char' || kind === 'persona');
        if (!['char', 'persona', 'world'].includes(kind) || !$el.length) return;
        const text = bodyEl()?.value ?? '';
        const count = ctx().getTokenCountAsync || (t => Promise.resolve(Math.ceil(t.length / 2)));
        const n = await Promise.resolve(count(text)).catch(() => null);
        if (n === null || bodyEl()?.value !== text) return;
        $el.text(`${Number(n).toLocaleString()} token`);
    }, 250);
}

function quickFlat() {
    const flat = ['char', 'persona', 'world'].includes(state.target?.kind);
    const tools = $('#rs_panel .rs_editor_tools[data-field=".rs_body_text"]')[0];
    if (!tools) return;
    if (tools.classList.contains('rs_in_bar') === flat) return;
    if (expandedEditor) shrinkEditor();
    tools.classList.toggle('rs_in_bar', flat);
    tools.querySelector('.rs_quick_tools').open = flat;
    if (flat) $('#rs_panel .rs_save').parent().find('.rs_bar_spacer').before(tools);
    else $('#rs_panel .rs_body_wrap').before(tools);
}

function wiBookPick(options, label) {
    return `<button type="button" class="rs_wi_book text_pole" aria-label="世界书"><span>${escapeHtml(label)}</span><i class="fa-solid fa-chevron-down"></i></button><select class="rs_pick" data-pick="book" hidden>${options}</select>`;
}

async function wiSearch(q, names) {
    const owners = await worldOwners();
    const hits = new Map();
    for (const book of names) {
        if (!q || worldSearchLabel(book, owners).toLowerCase().includes(q)) {
            hits.set(book, '');
            continue;
        }
        const data = await ctx().loadWorldInfo(book);
        for (const e of pzWorldList(data || {})) {
            const name = wiName(e);
            const keys = [...(e.key || []), ...(e.keysecondary || [])].join(' ');
            const content = String(e.content || '');
            if (![name, keys, content].some(x => x.toLowerCase().includes(q))) continue;
            hits.set(book, `条目「${name}」${content.toLowerCase().includes(q) ? ' · ' + wfindSnip(content, q) : ''}`);
            break;
        }
    }
    return hits;
}

function wiBookSheet() {
    const select = document.querySelector('#rs_panel select[data-pick="book"]');
    if (!select) return;
    const books = [...select.options].map(o => [o.value, o.textContent]);
    $('#rs_menu').remove();
    const $m = $('<div id="rs_menu"><div class="rs_shelf_sheet_in"><div class="rs_shelf_sheet_top"><div><b>世界书</b><div class="rs_pz_pv">点方框开关全局，点名字打开这本</div></div></div><div class="rs_pz_filter"><input type="text" class="rs_wi_gq" placeholder="搜书名、角色、条目、内容"><span class="rs_chip rs_wi_gonly"></span></div><div class="rs_wi_glist"></div><div class="rs_shelf_act rs_wi_goff">关掉所有全局世界书</div><div class="rs_shelf_act rs_shelf_cancel">完成</div></div></div>');
    let q = '';
    let only = false;
    let hits = new Map(books.map(([n]) => [n, '']));
    let seq = 0;
    const draw = () => {
        const on = new Set(wiGlobalNames());
        const shown = books.filter(([n]) => hits.has(n) && (!only || on.has(n)));
        $m.find('.rs_wi_gonly').toggleClass('rs_on', only).text(`只看开着的（${on.size}）`);
        $m.find('.rs_wi_glist').html(shown.map(([n, label]) => {
            const tag = [hits.get(n), bindTagText('chat', 'book', n), bindTagText('char', 'book', n)].filter(Boolean).join('；');
            return `<div class="rs_pz_row rs_wi_grow${n === select.value ? ' rs_on' : ''}" data-n="${escapeHtml(n)}"><span class="rs_wi_gck ${on.has(n) ? 'fa-solid fa-square-check' : 'rs_wi_box'}"></span><div class="rs_pz_main"><div class="rs_pz_nm">${escapeHtml(label)}</div>${tag ? `<div class="rs_pz_pv">${escapeHtml(tag)}</div>` : ''}</div></div>`;
        }).join('') || '<div class="rs_empty">没找到</div>');
    };
    draw();
    $m.on('input', '.rs_wi_gq', async function () {
        q = this.value.trim().toLowerCase();
        const mine = ++seq;
        const found = await wiSearch(q, books.map(([n]) => n));
        if (mine !== seq) return;
        hits = found;
        draw();
    });
    $m.on('click', '.rs_wi_gonly', () => {
        only = !only;
        draw();
    });
    $m.on('click', '.rs_wi_goff', () => {
        const cur = wiGlobalNames();
        if (!cur.length) return toastr.info('没有全局开着的世界书');
        if (!wiSetGlobalNames([])) return toastr.error('这个版本的酒馆找不到全局世界书开关');
        toastr.success(`关掉了 ${cur.length} 本${bindAll().some(x => x.books.some(n => cur.includes(n))) || wiComboBound() ? '。有绑定的书下次切聊天还会自动开' : ''}`);
        if (state.target?.kind === 'world') $('#rs_panel .rs_wi_gbtn').replaceWith(wiGlobalBtn(state.target.book));
        draw();
    });
    $m.on('click', '.rs_wi_gck', function (e) {
        e.stopPropagation();
        const n = this.closest('.rs_wi_grow').dataset.n;
        const cur = wiGlobalNames();
        if (!wiSetGlobalNames(cur.includes(n) ? cur.filter(x => x !== n) : [...cur, n])) return toastr.error('这个版本的酒馆找不到全局世界书开关');
        if (bindAll().some(x => x.books.includes(n))) toastr.info(`「${n}」绑了聊天或角色，下次切聊天会按绑定重新开关`);
        if (state.target?.kind === 'world' && state.target.book === n) $('#rs_panel .rs_wi_gbtn').replaceWith(wiGlobalBtn(n));
        draw();
    });
    $m.on('click', '.rs_wi_grow', function () {
        const n = this.dataset.n;
        $m.remove();
        if (n !== select.value) $(select).val(n).trigger('change');
    });
    $m.on('click', '.rs_shelf_cancel', () => $m.remove());
    $m.on('click', e => { if (e.target === $m[0]) $m.remove(); });
    $('#rs_panel').append($m);
    $m.find('.rs_wi_grow.rs_on')[0]?.scrollIntoView({ block: 'center' });
}

function wiBind(scope, book) {
    const here = bindScope(scope);
    if (!here) return toastr.warning(scope === 'chat' ? '先打开一个聊天' : '先选一个角色');
    const books = bindGet(scope, here.id).books;
    const on = books.includes(book);
    bindSet(scope, here.id, { books: on ? books.filter(b => b !== book) : [...books, book] });
    bindApply();
    toastr.success(on ? `「${book}」不再绑${here.label}` : `「${book}」绑到了${here.label}：进来时自动全局启用，切到别处自动关掉`);
}

async function wiExport(book) {
    const data = await ctx().loadWorldInfo(book);
    if (!data?.entries) return toastr.error('读不到这本世界书');
    if (await ioSave(`${book}.json`, JSON.stringify(data, null, 4))) toastr.success(`导出了「${book}」`);
}

async function wiImport(picking) {
    const files = await picking;
    if (!files.length) return;
    const c = ctx();
    const wi = await pzWorldApi();
    let n = 0;
    let last = '';
    for (const f of files) {
        let data = await ioJson(f);
        if (Array.isArray(data?.entries) && wi?.convertCharacterBook) data = wi.convertCharacterBook(data);
        else if (data?.data?.character_book && wi?.convertCharacterBook) data = wi.convertCharacterBook(data.data.character_book);
        if (!data || typeof data.entries !== 'object' || Array.isArray(data.entries)) {
            toastr.warning(`「${f.name}」不像酒馆的世界书`);
            continue;
        }
        const name = await ioFreeName(ioBase(f), x => worldNames().includes(x), '世界书');
        if (!name) continue;
        try {
            if (await c.saveWorldInfo(name, data, true) === false) throw new Error('refused');
        } catch {
            toastr.error(`「${name}」没导进去`);
            continue;
        }
        n++;
        last = name;
    }
    if (!n) return;
    await syncLists(true);
    toastr.success(`导入了 ${n} 本世界书`);
    if (state.target?.kind === 'world' && !isDirty()) showTarget(await worldTarget(last));
}

async function wiDeleteBook() {
    const book = state.target?.kind === 'world' ? state.target.book : null;
    if (!book) return;
    const c = ctx();
    const data = await c.loadWorldInfo(book);
    const n = Object.keys(data?.entries || {}).length;
    const users = (c.characters || []).filter(x => x?.data?.extensions?.world === book).map(x => x.name);
    const tip = users.length ? `\n还绑在 ${users.slice(0, 3).join('、')}${users.length > 3 ? ` 等 ${users.length} 张卡` : ''} 上，删了这些卡就用不到它了。` : '';
    if (!(await askConfirm(`删除世界书「${book}」（${n} 个条目）？会放进回收站，${BIN_DAYS} 天内能恢复。${tip}${isDirty() ? '\n当前条目没保存的改动也会丢掉。' : ''}`))) return;
    if (!data?.entries) return toastr.error('读不到这本世界书，没有删');
    if (!(await wiRemoveBook(book, data))) return toastr.error('没能删除');
    await syncLists(true);
    clearDraft();
    toastr.success(`已删除「${book}」，可在回收站恢复`);
    const next = await worldTarget();
    if (next) showTarget(next);
    else closePanel(true);
}

function wiDepthGroups(entries) {
    const groups = new Map();
    for (const entry of entries) {
        const pos = Number(entry.position ?? 0);
        const configured = Number(entry.depth ?? 4);
        const depth = pos === 4 && Number.isFinite(configured) ? configured : null;
        const key = `${pos}:${depth}`;
        if (!groups.has(key)) groups.set(key, { pos, depth, items: [], off: 0 });
        const group = groups.get(key);
        group.items.push(entry);
        if (entry.disable) group.off++;
    }
    return [...groups.values()].sort((a, b) => a.pos - b.pos || (a.depth ?? Infinity) - (b.depth ?? Infinity));
}

async function wiDepthToggle(button) {
    const target = state.target;
    if (target?.kind !== 'world') return;
    const existing = $('#rs_panel .rs_wi_depth');
    if (existing.length) {
        existing.remove();
        button.setAttribute('aria-expanded', 'false');
        return;
    }
    $('#rs_panel .rs_wfind').remove();
    button.setAttribute('aria-expanded', 'true');
    const view = $('<section class="rs_wi_depth" aria-label="世界书深度总览">正在读取条目…</section>').insertAfter('#rs_panel .rs_pickers')[0];
    try {
        const data = await ctx().loadWorldInfo(target.book);
        if (!view.isConnected || state.target !== target) return;
        if (!data?.entries) throw Error('World info entries unavailable');
        const groups = wiDepthGroups(pzWorldList(data));
        const max = groups.reduce((n, group) => Math.max(n, group.items.length), 1);
        view.innerHTML = groups.length ? groups.map(({ pos, depth, items, off }) => {
            const label = pos === 4 ? (depth === null ? '深度未知' : `深度 ${depth}`) : (GEN_WI_POS[pos] || '位置未知');
            const on = items.length - off;
            return `<details class="rs_wi_depth_group">
                <summary><span>${escapeHtml(label)}</span><span class="rs_wi_depth_bar" aria-hidden="true"><i style="width:${on / max * 100}%"></i><i style="width:${off / max * 100}%"></i></span>
                <small>${on} 启用${off ? ` · ${off} 禁用` : ''}</small></summary>
                ${items.map(entry => `<button type="button" class="rs_wi_depth_entry" data-uid="${escapeHtml(entry.uid)}">${escapeHtml(wiName(entry))}${entry.disable ? '（禁用）' : ''}</button>`).join('')}
            </details>`;
        }).join('') : '这本世界书没有条目';
    } catch {
        if (view.isConnected) view.textContent = '读取世界书失败，关掉总览后可以重试';
    }
}

function wfindToggle() {
    $('#rs_panel .rs_wi_depth').remove();
    $('#rs_panel .rs_wi_depth_toggle').attr('aria-expanded', 'false');
    if ($('#rs_panel .rs_wfind').length) return $('#rs_panel .rs_wfind').remove();
    $('#rs_panel .rs_pickers').after(`<div class="rs_wfind">
  <div class="rs_pz_filter"><input type="text" class="rs_wfind_q" placeholder="搜书名、角色、条目、内容"></div>
  <div class="rs_wfind_list"></div>
</div>`);
    wfindRender();
    $('#rs_panel .rs_wfind_q').trigger('focus');
}

function wfindSnip(text, q) {
    const t = String(text || '').replace(/\s+/g, ' ');
    const i = q ? t.toLowerCase().indexOf(q) : -1;
    return i < 0 ? t.slice(0, 60) : (i > 15 ? '…' : '') + t.slice(Math.max(0, i - 15), i + 45);
}

async function wfindRender() {
    const seq = ++wfind.seq;
    const q = String($('#rs_panel .rs_wfind_q').val() || '').trim().toLowerCase();
    const cur = state.target?.book;
    const books = q ? [...new Set([cur, ...worldNames()].filter(Boolean))] : cur ? [cur] : [];
    const rows = [];
    const owners = await worldOwners();
    if (seq !== wfind.seq) return;
    for (const b of books) {
        const label = worldSearchLabel(b, owners);
        if (q && label.toLowerCase().includes(q)) rows.push({ book: b, name: label, pv: '', isBook: true });
        const data = await ctx().loadWorldInfo(b);
        if (seq !== wfind.seq) return;
        for (const e of pzWorldList(data || {})) {
            const name = wiName(e);
            const keys = [...(e.key || []), ...(e.keysecondary || [])].join(' ');
            if (q && ![name, keys, e.content].some(x => String(x || '').toLowerCase().includes(q))) continue;
            const hitContent = q && !name.toLowerCase().includes(q) && !keys.toLowerCase().includes(q);
            rows.push({ book: b, uid: e.uid, name, off: e.disable, pv: (label + ' · ') + wfindSnip(e.content, hitContent ? q : '') });
        }
    }
    const shown = rows.slice(0, 200);
    const here = state.target?.uid;
    $('#rs_panel .rs_wfind_list').html(shown.length ? shown.map(r => `<div class="rs_pz_row rs_wfind_row ${!r.isBook && r.book === cur && String(r.uid) === String(here) ? 'rs_pz_sel' : ''}" data-book="${escapeHtml(r.book)}" ${r.isBook ? '' : `data-uid="${r.uid}"`}>
  <div class="rs_wfind_main"><div class="rs_pz_nm">${r.isBook ? '<i class="fa-solid fa-book"></i> ' : ''}${escapeHtml(r.name)}${r.off ? '<span class="rs_pz_tag">禁用</span>' : ''}</div><div class="rs_pz_pv">${escapeHtml(r.pv)}</div></div>
</div>`).join('') + (rows.length > shown.length ? `<div class="rs_wfind_more">还有 ${rows.length - shown.length} 条，再多打几个字</div>` : '') : '<div class="rs_wfind_more">没找到</div>');
}

async function wfindGo(el) {
    const book = el.dataset.book;
    const uid = el.dataset.uid;
    if (await switchTarget(() => worldTarget(book, uid))) $('#rs_panel .rs_wfind').remove();
}

function wiToggleHtml(on) {
    return `<div class="rs_wi_toggle ${on ? 'rs_on' : ''}" title="启用或禁用这个条目">
<i class="fa-solid ${on ? 'fa-toggle-on' : 'fa-toggle-off'}"></i></div>`;
}

async function toggleWorldEntry() {
    const t = state.target;
    if (t?.kind !== 'world' || t.uid === undefined) return;
    const c = ctx();
    const fresh = await c.loadWorldInfo(t.book);
    const entry = fresh?.entries?.[t.uid];
    if (!entry) {
        toastr.error('这个条目已经不存在了');
        return;
    }
    entry.disable = !entry.disable;
    if (await c.saveWorldInfo(t.book, fresh, true) === false) return toastr.error('保存世界书失败');
    try { c.reloadWorldInfoEditor?.(t.book, false); } catch { }

    const on = !entry.disable;
    $('#rs_panel .rs_wi_toggle').replaceWith(wiToggleHtml(on));
    const $opt = $(`#rs_panel .rs_pick[data-pick="entry"] option[value="${t.uid}"]`);
    $opt.text($opt.text().replace(/（已禁用）$/, '') + (on ? '' : '（已禁用）'));
    toastr.success(on ? '条目已启用' : '条目已禁用');
    wiTokFill(t.book);
}

const escapeRe = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function renderBack() {
    const ta = bodyEl();
    const $back = $('#rs_panel .rs_body_back');

    if (!ta || !$back.length) return;
    const text = ta.value;
    const isMsg = state.target?.kind === 'msg';



    $('#rs_panel .rs_bodyonly').toggle(isMsg && (state.target.bodyOnly || !settings().editBodyOnly))
        .text(settings().editBodyOnly ? '仅正文' : '全文')
        .toggleClass('rs_on', !!settings().editBodyOnly);
    const find = boxOpen('find') ? findRanges(text) : null;
    if (find) updateFindInfo(find.length);

    const kind = state.target?.kind;
    $('#rs_panel .rs_io_more').toggle(kind === 'char' || kind === 'persona');
    quickFlat();
    bodyTok();
    const original = state.target?.original ?? state.target?.initial ?? text;
    const changed = original !== text;
    $('#rs_panel .rs_body_changes').toggle(changed).attr('aria-pressed', String(state.showChanges && changed))
        .text('改动').toggleClass('rs_on', !!state.showChanges).attr('title', state.showChanges ? '正在标出改动，点一下不标' : '点一下标出改了哪里');
    const notes = changed && state.showChanges && !find?.length ? changeNotes(original, text) : { ranges: [], dels: [] };
    const dels = notes.dels;
    const ranges = find?.length ? find : notes.ranges;
    const cls = find?.length ? 'rs_find' : 'rs_changed';
    const caret = state.caret ? Math.min(state.caret.s, text.length) : text.length;
    $back.html(backHtml(text, ranges, cls, caret, dels) + (text.endsWith('\n') ? '\u200b' : ''));
    markCache.set($back[0], { text });
    syncBackScroll();
}

const markCache = new WeakMap();
const MARKS_LONG = 12000;
const MARKS_GAP = 90;

function marksQuick(box, text) {
    const c = box && markCache.get(box);
    if (!c || c.text === text) return;
    const now = performance.now();
    if (text.length > MARKS_LONG && now - (c.at || 0) < MARKS_GAP) {
        c.next = text;
        if (!c.timer) c.timer = setTimeout(() => {
            c.timer = 0;
            if (markCache.get(box) === c && box.isConnected) marksQuick(box, c.next);
        }, MARKS_GAP);
        return;
    }
    c.at = now;
    const old = c.text;
    let p = 0;
    const min = Math.min(old.length, text.length);
    while (p < min && old.charCodeAt(p) === text.charCodeAt(p)) p++;
    let q = 0;
    while (q < min - p && old.charCodeAt(old.length - 1 - q) === text.charCodeAt(text.length - 1 - q)) q++;
    const nodes = [];
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push(n);
    let pos = 0;
    let cut = old.length - q - p;
    let put = text.slice(p, text.length - q);
    for (const n of nodes) {
        const len = n.nodeValue.length;
        if (pos + len < p) {
            pos += len;
            continue;
        }
        const off = Math.max(0, p - pos);
        const take = Math.min(cut, len - off);
        if (take > 0 || put) {
            n.nodeValue = n.nodeValue.slice(0, off) + put + n.nodeValue.slice(off + take);
            cut -= take;
            put = '';
        }
        pos += len;
        if (!cut && !put) break;
        p = pos;
    }
    if (put) box.append(put);
    c.text = text;
}

const CARET_HTML = '<span class="rs_caret"></span>';
function backHtml(text, ranges, cls, caret, dels = []) {
    let html = '';
    const pts = dels.map(d => d.html ? d : ({ at: d.at, html: `<span class="rs_delpt" data-h="${d.h}" data-a="${d.at}" data-b="${d.end ?? d.at}" data-o="${escapeHtml(d.text)}"></span>` }));
    if (caret >= 0) pts.push({ at: caret, html: CARET_HTML, caret: true });
    pts.sort((x, y) => x.at - y.at || (x.caret ? 1 : 0) - (y.caret ? 1 : 0));
    let pi = 0;
    const piece = (a, b) => {
        let out = '';
        let pos = a;
        while (pi < pts.length && pts[pi].at <= b) {
            const p = pts[pi++];
            const at = Math.max(p.at, pos);
            out += escapeHtml(text.slice(pos, at)) + p.html;
            pos = at;
        }
        return out + escapeHtml(text.slice(pos, b));
    };
    let last = 0;
    ranges.forEach(([a, b, h, o, from = a, to = b]) => {
        html += piece(last, a) + `<mark class="${cls}"${h === undefined ? '' : ` data-h="${h}" data-a="${from}" data-b="${to}" data-o="${escapeHtml(o)}"`}>${piece(a, b)}</mark>`;
        last = b;
    });
    html += piece(last, text.length);
    return html;
}

const findQuery = () => String($('#rs_panel .rs_find_q').val() ?? '');
const findReplacement = () => String($('#rs_panel .rs_find_r').val() ?? '');


function excludedSpans(text) {
    const spans = [];
    tagNames(settings().findExclude).forEach(name => eachMatch(tagBlockRe(name), text, m => spans.push([m.index, m.index + m[0].length])));
    return spans;
}

function findRanges(text) {
    const q = findQuery();
    const out = [];
    if (!q) return out;
    const skip = excludedSpans(text);
    let i = text.indexOf(q);
    while (i >= 0) {
        const end = i + q.length;
        if (!skip.some(([a, b]) => i < b && end > a)) out.push([i, end]);
        i = text.indexOf(q, end);
    }
    return out;
}

function updateFindInfo(count) {
    $('#rs_panel .rs_find_box .rs_find_info').text(findQuery() ? `${count} 处` : '');
}

function selectHit(hits, i) {
    const ta = bodyEl();
    const [a, b] = hits[i];
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(a, b);
    state.caret = { s: a, e: b };
    const scrollToHit = () => {
        const mark = $('#rs_panel .rs_body_back mark')[i];
        if (mark) ta.scrollTop = Math.max(0, mark.offsetTop - ta.clientHeight / 3);
        syncBackScroll();
    };
    scrollToHit();
    setTimeout(scrollToHit, 400);
}

function nextIndex(hits) {
    const from = state.caret ? state.caret.e : 0;
    const i = hits.findIndex(h => h[0] >= from);
    return i < 0 ? 0 : i;
}

function findNext() {
    const hits = findRanges(bodyEl().value);
    if (!hits.length) {
        toastr.info('没有找到');
        return;
    }
    selectHit(hits, nextIndex(hits));
}

function setBody(value, caretPos) {
    const ta = bodyEl();
    state.typing = false;
    pushUndo();
    ta.value = value;
    const pos = Math.min(caretPos, value.length);
    try { ta.setSelectionRange(pos, pos); } catch { }
    state.caret = { s: pos, e: pos };
    state.last = snap();
    updateUndoButtons();
    afterEdit();
}

function replaceOne() {
    const ta = bodyEl();
    if (ta.readOnly) return;
    const hits = findRanges(ta.value);
    const sel = state.caret || { s: -1, e: -1 };
    const hit = hits.find(([a, b]) => a === sel.s && b === sel.e);
    if (!hit) {
        findNext();
        return;
    }
    const piece = findReplacement();
    setBody(ta.value.slice(0, hit[0]) + piece + ta.value.slice(hit[1]), hit[0] + piece.length);
    findNext();
}

function replaceAll() {
    const ta = bodyEl();
    if (ta.readOnly) return;
    const hits = findRanges(ta.value);
    if (!hits.length) {
        toastr.info('没有找到');
        return;
    }
    const rep = findReplacement();
    let out = '';
    let last = 0;
    hits.forEach(([a, b]) => {
        out += ta.value.slice(last, a) + rep;
        last = b;
    });
    setBody(out + ta.value.slice(last), 0);
    toastr.success(`已替换 ${hits.length} 处，可以撤回`);
}

const BOXES = {
    find: ['.rs_find_box', '.rs_find_btn'],

};
const boxOpen = which => $(`#rs_panel ${BOXES[which][0]}`).is(':visible');

function toggleBox(which) {
    const willOpen = !boxOpen(which);
    for (const [k, [box, btn]] of Object.entries(BOXES)) {
        const on = k === which && willOpen;
        $(`#rs_panel ${box}`).toggle(on);
        $(`#rs_panel ${btn}`).toggleClass('rs_on', on);
    }
    if (which === 'find' && willOpen) $('#rs_panel .rs_find_q').trigger('focus');
    renderBack();
}

function sourceLabel(where) {
    const t = state.target;
    if (!t) return '';
    const kind = { msg: '楼层', char: '角色卡', persona: '人设', world: '世界书' }[t.kind] || '';
    return [kind, t.subtitle?.replace(/<[^>]+>/g, ''), where ?? t.refs?.[state.ref]?.label].filter(Boolean).join(' ');
}

async function collect(text, from, entry = null, extra = {}) {
    text = String(text);
    if (!entry) text = text.trim();
    if (!text.trim()) {
        toastr.warning('没有可收藏的文字');
        return;
    }
    const item = { id: pzUid(), text, from, time: Date.now(), ...extra, ...(entry ? { entry } : {}) };
    const max = Math.max(10, parseInt(settings().libMax) || DEFAULTS.libMax);
    let alreadySaved = false;
    const saved = await idbUpdate('library', list => {
        alreadySaved = list.some(x => x.text === text && (entry
            ? x.entry?.name === entry.name && x.entry?.role === entry.role && x.from === from
            : !x.entry));
        return alreadySaved ? list : [item, ...list].slice(0, max);
    });
    if (!saved) return toastr.error(entry ? '条目未能收录' : '句子未能收录');
    if (alreadySaved) return toastr.info(entry ? '句子库里已经有这条了' : '句子库里已经有这句了');
    toastr.success(entry ? '整条已收进句子库' : '已收进句子库');
}

let sel = null;

function selSpans() {
    if (!sel) return $();
    return $(sel.box).find(`.rs_s[data-g="${sel.g}"]`).filter(function () {
        const i = Number(this.dataset.i);
        return i >= sel.a && i <= sel.b;
    });
}

function clearSel() {
    if (!sel) return;
    $(sel.box).find('.rs_s.rs_sel').removeClass('rs_sel');
    $(sel.box).find('.rs_tb').remove();
    sel = null;
}

function onSentenceTap(el) {
    const box = el.closest('.rs_ref_pane');
    const g = el.dataset.g;
    const i = Number(el.dataset.i);
    if (!sel || sel.box !== box || sel.g !== g || i < sel.a - 1 || i > sel.b + 1) {
        clearSel();
        sel = { box, g, a: i, b: i };
    } else if (i === sel.a - 1) {
        sel.a = i;
    } else if (i === sel.b + 1) {
        sel.b = i;
    } else if (sel.a === sel.b) {
        clearSel();
        return;
    } else if (i === sel.a) {
        sel.a++;
    } else if (i === sel.b) {
        sel.b--;
    } else {
        sel.a = sel.b = i;
    }
    $(box).find('.rs_s.rs_sel').removeClass('rs_sel');
    selSpans().addClass('rs_sel');
    placeToolbar();
}

function placeToolbar() {
    const $box = $(sel.box);
    $box.find('.rs_tb').remove();
    const btns = [['ins', '插入'], ['fav', '收藏'], ['copy', '复制']];
    $box.append(`<div class="rs_tb">${btns.map(([k, t]) => `<div class="rs_tb_btn" data-act="${k}">${t}</div>`).join('')}</div>`);
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
    }
    toastr.success('已复制');
}

function onToolbarAct(act) {
    const spans = selSpans();
    const text = spans.map((_, e) => e.textContent).get().join('');
    if (act === 'ins') {
        spans.each((_, e) => state.used.add(e.dataset.k));
        clearSel();
        insertSentence(text);
        return;
    }
    if (act === 'fav') collect(text, sourceLabel());
    if (act === 'copy') copyText(text);
    clearSel();
}

const tagNames = str => String(str || '').split(/[\s,，、]+/).map(x => x.replace(/[<>/]/g, '').trim()).filter(x => /^[\w-]+$/.test(x));

function readerDisplay(raw, opt = {}) {
    raw = String(raw ?? '');
    const o = {
        hide: 'think thinking',
        body: settings().readerBody,
        code: true,
        md: true,
        ...opt,
    };
    const gone = new Uint8Array(raw.length);
    const cut = re => eachMatch(re, raw, m => gone.fill(1, m.index, m.index + m[0].length));
    tagNames(o.hide).forEach(n => cut(tagBlockRe(n)));
    const body = tagNames(o.body)[0];
    if (body) {
        const keep = [];
        eachMatch(tagBlockRe(body, 'gid'), raw, m => keep.push(m.indices[1]));
        if (keep.length) {
            const outside = new Uint8Array(raw.length).fill(1);
            keep.forEach(([a, b]) => outside.fill(0, a, b));
            outside.forEach((v, j) => { if (v) gone[j] = 1; });
        }
    }
    if (o.code) cut(/```[\s\S]*?(?:```|$)/g);
    cut(/<\/?[A-Za-z_][\w-]*(?:\s[^>]*)?\/?>/g);

    let text = '';
    const map = [];
    const fmt = [];
    const shown = new Uint8Array(raw.length);
    const md = o.md;
    let f = 0;
    for (let j = 0; j < raw.length; j++) {
        if (gone[j]) continue;
        if (md) {
            if (raw.startsWith('**', j)) {
                f ^= 2;
                j++;
                continue;
            }
            if (raw.startsWith('~~', j)) {
                f ^= 4;
                j++;
                continue;
            }
            if (raw[j] === '*') {
                f ^= 1;
                continue;
            }
        }
        if (raw[j] === '\n') f = 0;
        text += raw[j];
        map.push(j);
        fmt.push(f);
        shown[j] = 1;
    }
    return { text, map, fmt, shown };
}

function setFloorText(id, text) {
    const c = ctx();
    const m = c.chat[id];
    m.mes = text;
    if (Array.isArray(m.swipes) && m.swipes.length) m.swipes[m.swipe_id ?? 0] = text;
    c.updateMessageBlock(id, m);
}

const DRAFT_DELAY = 600;
let draftTimer = 0;

function draftStoreKey() {
    const id = state.target?.key || state.target?.draftKey;
    return id ? `regenSplice:draft:${id}` : null;
}

function saveDraftNow() {
    clearTimeout(draftTimer);
    const k = draftStoreKey();
    if (!k || !bodyEl()) return;
    try {
        if (isDirty()) localStorage.setItem(k, JSON.stringify({ text: bodyEl().value, base: state.target.initial, time: Date.now() }));
        else localStorage.removeItem(k);
    } catch { }
}

function saveDraftSoon() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftNow, DRAFT_DELAY);
}

function clearDraft() {
    clearTimeout(draftTimer);
    const k = draftStoreKey();
    if (k) {
        try { localStorage.removeItem(k); } catch { }
    }
}

async function offerDraft() {
    const k = draftStoreKey();
    if (!k) return;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(k) || 'null'); } catch { }
    if (!d || typeof d.text !== 'string' || d.text === state.target.initial) return;
    const note = d.base !== state.target.initial ? '（原文之后在别处改过）' : '';
    if (await askConfirm(`有一份 ${fmtTime(d.time)} 没保存的修改${note}，要恢复吗？`)) {
        setBody(d.text, 0);
        toastr.info('已恢复草稿，点保存才会生效');
    } else {
        clearDraft();
    }
}

function afterEdit() {
    clearTimeout(backTimer);
    renderBack();
    saveDraftSoon();
}

function syncBackScroll() {
    const ta = bodyEl();
    const back = $('#rs_panel .rs_body_back')[0];
    if (ta && back) back.scrollTop = ta.scrollTop;
}

const BODY_DIFF_WAIT = 280;
const composingFields = new WeakSet();
let backTimer = 0;

function scheduleBack() {
    clearTimeout(backTimer);
    const target = state.target;
    backTimer = setTimeout(() => {
        if (state.target === target) renderBack();
    }, BODY_DIFF_WAIT);
}

const state = {
    target: null,
    ref: 0,
    used: new Set(),
    showChanges: true,

    caret: null,
    undo: [],
    redo: [],
    last: null,
    typing: false,
    typingTimer: null,

};

let gripDrag = null;

const bodyEl = () => $('#rs_panel .rs_body_text')[0];
const snap = () => {
    const ta = bodyEl();
    return { v: ta.value, s: ta.selectionStart, e: ta.selectionEnd };
};
const isDirty = () => {
    const t = state.target;
    if (!t) return false;
    if (t.kind === 'preset') return !!pz.tgt?.dirty;
    if (t.kind === 'regex') return rx.dirty;
    if (t.kind === 'css') return bzDirty();
    if (t.kind === 'tree') return !!t.dirty;
    if (t.kind === 'set' || t.kind === 'bin' || t.kind === 'fav' || t.kind === 'gen' || t.kind === 'api' || t.kind === 'ext' || t.kind === 'toc' || t.kind === 'home' || t.kind === 'cut') return false;
    return !!t.metaDirty || (!!bodyEl() && bodyEl().value !== t.initial);
};

const PANEL_LABELS = {
    "home": "首页",
    "msg": "楼层",
    "cut": "删楼层",
    "char": "角色卡",
    "persona": "用户人设",
    "world": "世界书",
    "preset": "预设缝合",
    "regex": "正则",
    "css": "美化",
    "fav": "收藏",
    "toc": "目录",
    "gen": "生成记录",
    "tree": "分支管理",
    "api": "API",
    "ext": "插件管理",
    "bin": "回收站",
    "set": "设置"
};

function ensureShell() {
    if ($('#rs_overlay').length) return;
    document.body.classList.add('rs_open');
    $('body').append(`
<div id="rs_overlay">
  <div id="rs_panel">
    <div class="rs_bar rs_top">
      <select class="rs_kind text_pole">
        ${Object.entries(PANEL_LABELS).map(([kind, label]) => `<option value="${kind}">${label}</option>`).join('')}
      </select>
      <div class="rs_bar_title rs_title"></div>
      <div class="rs_ball_toggle" title="显示或隐藏悬浮球"><span>悬浮球</span><i></i></div>
      <button type="button" class="rs_icon rs_editor_full rs_active_full fa-solid fa-expand" hidden aria-pressed="false" title="放大" aria-label="放大"></button><button type="button" class="rs_icon rs_close fa-solid fa-xmark" aria-label="关闭" title="关闭"></button>
    </div>
    <div class="rs_pickers"></div>
    <div class="rs_bar rs_ref_controls">
      <div class="rs_bar_title">参考</div>

      <div class="rs_icon rs_use fa-solid fa-repeat" title="整篇换成这一版"></div>
      <button type="button" class="rs_plain_action rs_ver_del" title="删除所选存档">删存档</button>
      <div class="rs_icon rs_snap_clear fa-solid fa-broom" title="清空全部存档"></div>
      <button type="button" class="rs_ref_open_list text_pole"><span></span><i class="fa-solid fa-chevron-down"></i></button><select class="rs_ref" hidden></select>
    </div>
    <div class="rs_ref_pane"></div>
    <div class="rs_grip rs_ref_grip"><span></span></div>
    <div class="rs_bar">
      <div class="rs_bodyonly" title="只编辑正文 / 编辑全文"></div>

      <div class="rs_bar_spacer"></div>
      <span class="rs_body_tok" style="display:none"></span><div class="rs_icon rs_io_more fa-solid fa-file-export" title="新建、导入、导出" style="display:none"></div><button type="button" class="rs_pz_card_btn rs_plain_action rs_body_changes" aria-pressed="false" style="display:none">改动</button><button type="button" class="rs_pz_card_btn rs_ref_fold" aria-expanded="false">参考</button><div class="rs_icon rs_find_btn fa-solid fa-magnifying-glass" title="查找替换"></div>
      <div class="rs_icon rs_undo fa-solid fa-rotate-left" title="撤回"></div>
      <div class="rs_icon rs_redo fa-solid fa-rotate-right" title="重做"></div>
      <div class="rs_icon rs_ver_add fa-solid fa-bookmark" title="存为版本"></div>
      <div class="menu_button rs_save">保存</div>
    </div>
    <div class="rs_find_box" style="display:none">
      <div class="rs_find_row">
        <input type="text" class="rs_find_q" placeholder="查找">
        <span class="rs_find_info"></span>
        <div class="menu_button rs_find_next">下一个</div>
      </div>
      <div class="rs_find_row">
        <input type="text" class="rs_find_r" placeholder="替换成（留空就是删除）">
        <div class="menu_button rs_find_one">替换</div>
        <div class="menu_button rs_find_all">全部</div>
      </div>
      <div class="rs_find_row">
        <input type="text" class="rs_find_ex" placeholder="跳过这些标签里的内容，比如 count think">
      </div>
    </div>

    <div class="rs_pz">
      <div class="rs_pz_sec">
        <div class="rs_bar rs_pz_head rs_pz_source_head">
          <span class="rs_pz_label">来源</span>
          <select class="rs_pz_kind text_pole" aria-label="预设来源"><option value="cur">当前预设</option><option value="p">其他预设</option><option value="w">世界书</option><option value="l">句子库</option><option value="f">导入的文件</option></select>
          <select class="rs_pz_src text_pole"></select>
          <label class="rs_icon rs_pz_import fa-solid fa-file-import" title="导入 txt / Word / json"><input type="file" class="rs_pz_file" accept=".txt,.md,.json,.docx,.doc,text/plain,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden></label>
          <span class="rs_icon rs_pz_libnew fa-solid fa-plus" title="在句子库里新建" style="display:none"></span>
          <input type="text" class="rs_pz_q" data-side="src" aria-label="搜索条目" placeholder="搜索">
          <details class="rs_pz_rules" data-side="src"><summary>分类</summary><div class="rs_pz_rulebox"><label>一级分类<textarea class="text_pole rs_pz_rule" data-lv="1" rows="2" placeholder="例：『*』或 ━*━"></textarea></label><label>二级分类<textarea class="text_pole rs_pz_rule" data-lv="2" rows="2" placeholder="例：【*】"></textarea></label><small>一行一种标题样式，* 代表任意字。二级分类要在一级分类里面才算。</small></div></details>
          <button type="button" class="rs_plain_action rs_pz_all">全选</button>
        </div>
        <div class="rs_pz_cats" data-side="src"></div>
        <div class="rs_pz_list rs_pz_src_list"></div>
      </div>
      <div class="rs_grip"><span></span></div>
      <div class="rs_bar rs_pz_act" style="display:none">
        <span class="rs_pz_count"></span>
        <div class="rs_pz_pos">插到最后</div>
        <button type="button" class="menu_button rs_pz_replace" style="display:none" title="用选中的条目覆盖目标里同名的条目">替换同名</button>
        <button type="button" class="menu_button rs_pz_insert" title="作为新条目插进去，不动原来的">插入</button>
      </div>
      <div class="rs_pz_sec">
        <div class="rs_bar rs_pz_head rs_pz_target_head">
          <span class="rs_pz_label">目标</span>
          <select class="rs_pz_tgt text_pole" aria-label="目标预设"></select>
          <input type="text" class="rs_pz_q" data-side="tgt" aria-label="搜索目标条目" placeholder="搜索">
          <details class="rs_pz_rules" data-side="tgt"><summary>分类</summary><div class="rs_pz_rulebox"><label>一级分类<textarea class="text_pole rs_pz_rule" data-lv="1" rows="2" placeholder="例：『*』或 ━*━"></textarea></label><label>二级分类<textarea class="text_pole rs_pz_rule" data-lv="2" rows="2" placeholder="例：【*】"></textarea></label><small>一行一种标题样式，* 代表任意字。二级分类要在一级分类里面才算。</small></div></details>

          <button type="button" class="rs_plain_action rs_pz_undo" title="撤回" aria-label="撤回"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i></button>
          <button type="button" class="rs_plain_action rs_pz_redo" title="重做" aria-label="重做"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>

          <button type="button" class="rs_plain_action rs_pz_schbtn" title="方案" aria-label="方案"><i class="fa-solid fa-sliders" aria-hidden="true"></i></button>
          <button type="button" class="rs_pz_card_btn rs_pz_use" title="把酒馆现在用的预设换成这个">切换到它</button>
          <button type="button" class="rs_plain_action rs_pz_more" title="导入、导出、删除" aria-label="更多"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></button>
          <button type="button" class="rs_pz_save" aria-live="polite" disabled>已保存</button>
        </div>

        <div class="rs_pz_tokbar"></div>
        <div class="rs_pz_cats" data-side="tgt"></div>
        <div class="rs_pz_list rs_pz_tgt_list" data-drop="pz"></div>
      </div>
      <div class="rs_pz_sch">
        <div class="rs_bar"><div class="rs_bar_title rs_pz_sch_title"></div><div class="rs_icon rs_pz_sch_close fa-solid fa-xmark" title="关闭"></div></div>
        <div class="rs_pz_sch_new menu_button">把现在的开关存成新方案</div>
        <div class="rs_pz_list rs_pz_sch_list"></div>
      </div>
      <div class="rs_pz_pick">
        <div class="rs_bar"><div class="rs_bar_title">插在哪条后面</div><div class="rs_icon rs_pz_pick_close fa-solid fa-xmark" title="关闭"></div></div>
        <div class="rs_pz_filter"><input type="text" class="rs_pz_q" data-side="pick" placeholder="搜索条目"></div>
        <div class="rs_pz_list rs_pz_pick_list"></div>
      </div>
    </div>
    <div class="rs_set"></div>
    <div class="rs_shelf">
      <div class="rs_bar"><span class="rs_icon rs_shelf_back fa-solid fa-chevron-left" title="返回"></span><div class="rs_bar_title rs_shelf_title"></div><div class="rs_bar_spacer"></div><span class="rs_icon rs_shelf_io fa-solid fa-file-export" title="导入导出"></span><span class="rs_icon rs_shelf_view fa-solid fa-list" title="切换网格/列表"></span><span class="rs_pz_card_btn rs_shelf_selbtn">选择</span></div>
      <div class="rs_shelf_tabs rs_rx_tabs"></div>
      <div class="rs_pz_filter"><input type="text" class="rs_shelf_q" placeholder="搜索名字"></div>
      <div class="rs_shelf_head"></div>
      <div class="rs_shelf_grid"></div>
      <div class="rs_bar rs_shelf_bulk"><span class="rs_pz_card_btn" data-b="all">全选</span><span class="rs_shelf_bcount"></span><div class="rs_bar_spacer"></div><span class="rs_pz_card_btn" data-b="move">移动</span><span class="rs_pz_card_btn rs_pz_card_del" data-b="del">删除</span><span class="rs_pz_card_btn" data-b="more">更多</span></div>
      <div class="rs_shelf_sheet"></div>
      <input type="file" class="rs_shelf_file" accept="image/*" hidden>
    </div>
    <div class="rs_bin"></div>
    <div class="rs_fav"></div>
    <div class="rs_gen"></div>
    <div class="rs_api"></div>
    <div class="rs_ext"></div>
    <div class="rs_toc"></div>
    <div class="rs_cut"></div>
    <div class="rs_home"></div>
    <div class="rs_tree"></div>
    <div class="rs_bz"></div>
    <div class="rs_rx">
      <div class="rs_bar rs_pz_head">
        <div class="rs_rx_tabs"><span data-t="g">全局</span><span data-t="p">预设</span><span data-t="c">角色</span></div>
        <div class="rs_bar_spacer"></div>
        <div class="rs_icon rs_rx_undo fa-solid fa-rotate-left" title="撤回"></div>
        <div class="rs_icon rs_rx_redo fa-solid fa-rotate-right" title="重做"></div>
        <div class="menu_button rs_rx_save">保存</div>
      </div>
      <div class="rs_bar rs_rx_namebar"><div class="rs_pickbtn rs_rx_scope"></div></div>
      <div class="rs_pz_filter"><input type="text" class="rs_rx_q" placeholder="搜索名称或表达式"><div class="rs_icon rs_rx_all fa-solid fa-check-double" title="全选列表里的"></div><label class="rs_icon rs_pz_import fa-solid fa-file-import" title="导入正则 json"><input type="file" class="rs_rx_file" accept=".json,application/json" multiple hidden></label><div class="rs_icon rs_rx_fix fa-solid fa-wand-magic-sparkles" title="把聊天里格式差一点的楼层修到能被已启用的正则匹配"></div><div class="rs_icon rs_rx_add fa-solid fa-plus" title="新建"></div></div>
      <div class="rs_bar rs_pz_act rs_rx_act">
        <span class="rs_pz_count rs_rx_count"></span>
        <div class="rs_pickbtn rs_rx_bmove">移到…</div>
        <div class="menu_button rs_rx_bdel">删除</div>
        <div class="rs_icon rs_rx_bclear fa-solid fa-xmark" title="取消选择"></div>
      </div>
      <div class="rs_pz_list rs_rx_list" data-drop="rx"></div>
      <div class="rs_rx_ed"></div>
      <div class="rs_rx_pick">
        <div class="rs_bar"><div class="rs_bar_title rs_rx_pick_title"></div><div class="rs_icon rs_rx_pick_close fa-solid fa-xmark" title="关闭"></div></div>
        <div class="rs_pz_filter"><input type="text" class="rs_rx_pick_q" placeholder="搜索预设或角色"></div>
        <div class="rs_pz_list rs_rx_pick_list"></div>
      </div>
    </div>
    ${quickInsert('.rs_body_text', [...QUICK_FORMATS, ...QUICK_MACROS, '「」', '【】', '——'])}
    <div class="rs_body_wrap">
      <div class="rs_body_back" aria-hidden="true"></div>
      <textarea class="rs_body_text" spellcheck="false"></textarea>
    </div>
  </div>
</div>`);
    bodyEl().addEventListener('scroll', syncBackScroll, { passive: true });
    applyLook();
    updateBallToggle();
    window.addEventListener('resize', fitToViewport);
    window.visualViewport?.addEventListener('resize', fitToViewport);
    window.visualViewport?.addEventListener('scroll', fitToViewport);
    fitToViewport();
}

const KEYBOARD_MIN = 120;
const KEYBOARD_REF_RATIO = 0.2;

function androidFixedFrame() {
    if (!/Android/i.test(navigator.userAgent)) return null;
    const probe = document.createElement('div');
    probe.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:100px;height:100px;visibility:hidden;pointer-events:none';
    document.body.append(probe);
    const rect = probe.getBoundingClientRect();
    probe.remove();
    const sx = rect.width / 100;
    const sy = rect.height / 100;
    if (sx <= 0 || sy <= 0) return null;
    return { x: rect.left, y: rect.top, sx, sy };
}

function fitToViewport() {
    const ov = document.getElementById('rs_overlay');
    if (!ov) return;
    const vv = window.visualViewport;
    if (vv) {
        const kb = window.innerHeight - vv.height > KEYBOARD_MIN;
        if (kb && window.scrollY > 0 && ov.contains(document.activeElement)) window.scrollTo(0, 0);
        ov.style.top = vv.offsetTop + 'px';
        ov.style.height = vv.height + 'px';
        ov.classList.toggle('rs_kb', kb);
    }
    const frame = androidFixedFrame();
    if (frame) {
        const x = vv?.offsetLeft ?? 0;
        const y = vv?.offsetTop ?? 0;
        Object.assign(ov.style, {
            left: (x - frame.x) / frame.sx + 'px',
            top: (y - frame.y) / frame.sy + 'px',
            width: (vv?.width ?? window.innerWidth) / frame.sx + 'px',
            height: (vv?.height ?? window.innerHeight) / frame.sy + 'px',
            right: 'auto',
        });
        ov.querySelector('#rs_panel').style.maxWidth = '100%';
    }
    applySplitRatio();
}

function applySplitRatio() {
    if (gripDrag) return;
    const panel = document.getElementById('rs_panel');
    const wide = (window.visualViewport?.width ?? window.innerWidth) >= 960;
    const changedAxis = panel?.classList.contains('rs_pz_wide') !== wide;
    panel?.classList.toggle('rs_pz_wide', wide);
    const stitch = panel?.querySelector('.rs_pz');
    const source = stitch?.firstElementChild;
    if (source && stitch.clientHeight > 0) {
        const pr = Math.min(0.8, Math.max(0.15, Number(settings().pzRatio) || DEFAULTS.pzRatio));
        source.style.height = wide ? '' : Math.round(Math.max(155, stitch.clientHeight * pr)) + 'px';
        const wr = Math.min(0.65, Math.max(0.35, Number(settings().pzWideRatio) || DEFAULTS.pzWideRatio));
        stitch.style.setProperty('--rs-pz-source', wr * 100 + '%');
        if (changedAxis) pzFitCards();
    }
    if (changedAxis && state.target?.kind === 'gen') genRender();
    const ratio = Math.min(0.8, Math.max(0.15, Number(settings().splitRatio) || DEFAULTS.splitRatio));
    const r = $('#rs_overlay').hasClass('rs_kb') ? Math.min(ratio, KEYBOARD_REF_RATIO) : ratio;
    $('#rs_panel .rs_ref_pane').css('height', Math.round($('#rs_panel').height() * r) + 'px');
}

function showTarget(t) {
    shrinkEditor();
    focusedEditor = null;
    $('#rs_panel .rs_active_full').prop('hidden', true);
    shelfClose();
    if (!t) return;
    ensureShell();
    clearTimeout(backTimer);
    state.showChanges = true;
    $('#rs_panel .rs_wi_depth').remove();
    $('#rs_panel').removeClass('rs_ref_open');
    $('#rs_panel .rs_ref_fold').attr('aria-expanded', 'false');
    $('#rs_panel .rs_find_box').hide();
    $('#rs_panel .rs_find_btn').removeClass('rs_on');
    clearSel();
    if (state.target?.kind === 'preset' && t.kind !== 'preset') pzReset();
    if (state.target?.kind === 'regex' && t.kind !== 'regex') rxReset();
    if (state.target?.kind === 'css' && t.kind !== 'css') bzReset();
    $('#rs_panel').toggleClass('rs_mode_preset', t.kind === 'preset').toggleClass('rs_mode_regex', t.kind === 'regex')
        .toggleClass('rs_mode_tree', t.kind === 'tree').toggleClass('rs_mode_set', t.kind === 'set').toggleClass('rs_mode_bin', t.kind === 'bin').toggleClass('rs_mode_fav', t.kind === 'fav').toggleClass('rs_mode_gen', t.kind === 'gen').toggleClass('rs_mode_api', t.kind === 'api').toggleClass('rs_mode_ext', t.kind === 'ext').toggleClass('rs_mode_toc', t.kind === 'toc').toggleClass('rs_mode_home', t.kind === 'home').toggleClass('rs_mode_cut', t.kind === 'cut').toggleClass('rs_mode_css', t.kind === 'css');
    if (t.kind === 'set' || t.kind === 'bin' || t.kind === 'fav' || t.kind === 'gen' || t.kind === 'api' || t.kind === 'ext' || t.kind === 'toc' || t.kind === 'home' || t.kind === 'cut' || t.kind === 'tree') {
        state.target = t;
        $('#rs_panel .rs_kind').val(t.kind);
        $('#rs_panel .rs_title').text(t.subtitle);
        if (t.kind === 'tree') branchTreeLoad(t);
        else if (t.kind === 'set') renderSettings();
        else if (t.kind === 'fav') {
            fav.open = null;
            favRender();
        } else if (t.kind === 'gen') {
            gen.open = null;
            genRender();
        } else if (t.kind === 'api') {
            api.ed = null;
            api.draft = null;
            apiRender();
        } else if (t.kind === 'ext') extLoad();
        else if (t.kind === 'toc') tocRender();
        else if (t.kind === 'home') homeRender();
        else if (t.kind === 'cut') cutOpen();
        else binRender();
        return;
    }
    if (t.kind === 'preset' || t.kind === 'regex' || t.kind === 'css') {
        state.target = t;
        $('#rs_panel .rs_kind').val(t.kind);
        $('#rs_panel .rs_title').text(t.subtitle);
        if (settings().lastKind !== t.kind) {
            settings().lastKind = t.kind;
            ctx().saveSettingsDebounced();
        }
        if (t.kind === 'preset') openStitch();
        else if (t.kind === 'css') openBeauty();
        else openRegex();
        return;
    }
    Object.assign(state, { target: t, ref: t.ref, used: new Set(), caret: null, undo: [], redo: [], typing: false });

    $('#rs_panel .rs_title').html(t.subtitle || '');
    $('#rs_panel .rs_kind').val(t.kind);
    if (settings().lastKind !== t.kind) {
        settings().lastKind = t.kind;
        ctx().saveSettingsDebounced();
    }
    $('#rs_panel .rs_wfind').remove();
    $('#rs_panel .rs_pickers').html(t.pickers).toggle(!!t.pickers);
    if (t.kind === 'world') wiTokFill(t.book);
    fillRefSelect(t.ref);
    $('#rs_panel .rs_save').text(t.saveLabel);
    const hasRef = !!t.refs[state.ref]?.text?.trim();
    $('#rs_panel .rs_use').toggle(hasRef);
    $('#rs_panel .rs_ver_add').toggle(!!t.key && !t.empty);
    updateRefButtons();

    const ta = bodyEl();
    ta.value = t.initial;
    ta.placeholder = t.empty || '';
    ta.readOnly = !!t.empty;
    state.last = snap();
    renderRef();
    updateUndoButtons();
    $('#rs_panel .rs_ref_pane').scrollTop(0);
    ta.scrollTop = 0;
    renderBack();
    offerDraft();
}

async function switchTarget(loader) {
    const previous = state.target;
    const discard = isDirty();
    if (discard && !(await askConfirm('有改动还没保存，切换会丢掉，继续吗？'))) return false;
    const t = await loader();
    if (!t || state.target !== previous) return false;
    if (discard) clearDraft();
    showTarget(t);
    return true;
}

function fillRefSelect(idx) {
    let html = '';
    let group = null;
    state.target.refs.forEach((r, i) => {
        if ((r.group || null) !== group) {
            if (group) html += '</optgroup>';
            group = r.group || null;
            if (group) html += `<optgroup label="${escapeHtml(group)}">`;
        }
        html += `<option value="${i}">${escapeHtml(r.label)}</option>`;
    });
    if (group) html += '</optgroup>';
    $('#rs_panel .rs_ref').html(html).val(String(idx));
}

function refSheet() {
    const t = state.target;
    if (!t?.refs.length) return;
    $('#rs_menu').remove();
    const $m = $('<div id="rs_menu"><div class="rs_shelf_sheet_in"><div class="rs_shelf_sheet_top"><div><b>参考</b></div></div><div class="rs_wi_glist"></div><div class="rs_shelf_act rs_shelf_cancel">取消</div></div></div>');
    $m.find('.rs_wi_glist').html(t.refs.map((r, i) => {
        const del = r.verId || r.snapIdx !== undefined || r.swipe !== undefined;
        return `<div class="rs_pz_row rs_wi_grow rs_ref_row${i === state.ref ? ' rs_on' : ''}" data-i="${i}"><div class="rs_pz_main"><div class="rs_pz_nm">${escapeHtml(r.group ? `${r.group} · ${r.label}` : r.label)}</div></div>${del ? '<button type="button" class="rs_icon rs_ref_del fa-solid fa-trash-can" title="删除" aria-label="删除"></button>' : ''}</div>`;
    }).join(''));
    const pick = i => $('#rs_panel .rs_ref').val(String(i)).trigger('change');
    $m.on('click', '.rs_ref_row', async function (e) {
        const i = Number(this.dataset.i);
        const del = $(e.target).closest('.rs_ref_del').length;
        const top = $m.find('.rs_wi_glist').scrollTop();
        $m.remove();
        if (state.target !== t) return;
        pick(i);
        if (!del) return;
        await deleteVersion();
        if (state.target !== t) return;
        refSheet();
        $('#rs_menu .rs_wi_glist').scrollTop(top);
    });
    $m.on('click', '.rs_shelf_cancel', () => $m.remove());
    $m.on('click', e => { if (e.target === $m[0]) $m.remove(); });
    $('#rs_panel').append($m);
}

function updateRefButtons() {
    const t = state.target;
    const r = t?.refs[state.ref];
    const label = r?.snapIdx !== undefined ? '删存档' : '删版本';
    $('#rs_panel .rs_ref_open_list span').text(r?.label ?? '');
    $('#rs_panel .rs_ver_del').toggle(!!r && (!!r.verId || r.snapIdx !== undefined || r.swipe !== undefined)).text(label);
    $('#rs_panel .rs_snap_clear').toggle(!!t?.refs.some(x => x.snapIdx !== undefined));
}

async function refreshRefs(selectVerId) {
    const t = state.target;
    const selected = t.refs[state.ref];
    const refs = await buildRefs(t.key, t.refs[0]?.text ?? t.initial);
    if (state.target !== t) return;
    t.refs = refs;
    let idx = selectVerId ? refs.findIndex(r => r.verId === selectVerId) : refs.findIndex(r =>
        selected?.verId ? r.verId === selected.verId : selected?.originalVersion ? r.originalVersion :
            selected?.snapIdx !== undefined && r.snapIdx !== undefined && r.time === selected.time && r.text === selected.text);
    if (idx < 0) idx = 0;
    state.ref = idx;
    state.used = new Set();
    fillRefSelect(idx);
    updateRefButtons();
    renderRef();
    renderBack();
}

async function saveAsVersion() {
    const t = state.target;
    if (!t?.key || saving) return;
    const text = String(bodyEl().value);
    if (!text.trim()) {
        toastr.warning('正文是空的');
        return;
    }
    const name = await askInput('给这个版本起个名字', '');
    if (name === null) return;
    const id = pzUid();
    const time = Date.now();
    const saved = await idbUpdate('ver:' + t.key, list => [...list, { id, name: name.trim() || fmtTime(time), time, text }]);
    if (!saved) return toastr.error('版本未能保存');
    if (state.target === t) await refreshRefs(id);
    toastr.success('已存为版本，在参考下拉框里能找到');
}

async function deleteVersion() {
    const t = state.target;
    const r = t?.refs[state.ref];
    if (!r) return;
    if (r.verId) {
        if (!(await askConfirm(`删除版本「${r.label.replace(/^★ /, '')}」？可以在回收站找回`))) return;
        const vers = await getVers(t.key);
        if (!await binAdd(vers.filter(v => v.id === r.verId).map(v => ({ type: 'ver', label: r.label.replace(/^★ /, ''), sub: unHtml(t.subtitle), data: { key: t.key, item: v } })))) return toastr.error('回收站备份失败，版本已保留');
        if (!await idbUpdate('ver:' + t.key, list => list.filter(v => v.id !== r.verId))) return toastr.error('版本未能删除');
        toastr.success('版本已删除');
    } else if (r.snapIdx !== undefined) {
        if (!(await askConfirm(`删除「${r.label}」？可以在回收站找回`))) return;
        const arr = await getSnaps(t.key);
        const item = arr.find(snap => snap.time === r.time && snap.text === r.text);
        if (item) {
            if (!await binAdd({ type: 'snap', label: r.label, sub: unHtml(t.subtitle), data: { key: t.key, items: [item] } })) return toastr.error('回收站备份失败，存档已保留');
            if (!await idbUpdate(t.key, list => list.filter(x => x.time !== item.time || x.text !== item.text))) return toastr.error('存档未能删除');
        } else return toastr.info('这条存档已改变');
        toastr.success('存档已删除');
    } else if (r.swipe !== undefined) {
        if (!(await askConfirm(`从聊天里删掉这一楼的「${r.label}」？可以在回收站找回`))) return;
        if (state.target !== t || !(await deleteSwipe(t.id, r.swipe, r.message, r.rawSwipe))) return;
        const fresh = msgTarget(t.id);
        t.refs = fresh.refs;
        state.ref = Math.min(state.ref, t.refs.length - 1);
        state.used = new Set();
        fillRefSelect(state.ref);
        updateRefButtons();
        renderRef();
        renderBack();
        toastr.success('已删除');
        return;
    } else return;
    if (state.target === t) {
        state.ref = 0;
        await refreshRefs();
    }
}

async function clearSnaps() {
    const t = state.target;
    const n = t?.refs.filter(x => x.snapIdx !== undefined).length;
    if (!n || !(await askConfirm(`清空这一项的全部存档？收藏的★版本会保留，清掉的可以在回收站找回`))) return;
    const items = await getSnaps(t.key);
    if (!await binAdd({ type: 'snap', label: `全部存档（${items.length} 个）`, sub: unHtml(t.subtitle), data: { key: t.key, items } })) return toastr.error('回收站备份失败，存档已保留');
    const backedUp = new Set(items.map(x => JSON.stringify([x.time, x.text])));
    if (!await idbUpdate(t.key, list => list.filter(x => !backedUp.has(JSON.stringify([x.time, x.text]))))) return toastr.error('存档未能清空');
    state.ref = 0;
    await refreshRefs();
    toastr.success('存档已清空');
}

async function deleteSwipe(id, i, expected, raw) {
    const c = ctx();
    const msg = c.chat[id];
    const valid = () => ctx().chat[id] === expected && msg === expected && Array.isArray(msg?.swipes)
        && msg.swipes.length > 1 && i !== msg.swipe_id && typeof raw === 'string' && msg.swipes[i] === raw;
    if (!valid()) { toastr.warning('原版本已改变，没有删除'); return false; }
    if (!await binAdd({
        type: 'swipe',
        label: raw.replace(/\s+/g, ' ').slice(0, BIN_PREVIEW),
        sub: `${msg.name || ''} · 第 ${id} 楼`,
        data: { chat: c.getCurrentChatId?.(), mes: id, text: raw, info: msg.swipe_info?.[i] ?? null },
    })) { toastr.error('回收站备份失败，版本已保留'); return false; }
    if (!valid()) return false;
    const previous = { swipes: msg.swipes, swipe_info: msg.swipe_info, swipe_id: msg.swipe_id };
    msg.swipes = msg.swipes.filter((_, n) => n !== i);
    if (Array.isArray(msg.swipe_info)) msg.swipe_info = msg.swipe_info.filter((_, n) => n !== i);
    if (i < msg.swipe_id) msg.swipe_id--;
    const submitted = msg.swipes;
    try {
        if (await c.saveChat() === false) throw new Error('聊天保存失败');
    } catch (error) {
        if (msg.swipes === submitted) Object.assign(msg, previous);
        if (ctx().chat[id] === msg) refreshSwipeUI(id, msg);
        console.error('[重生成拼接] 删除版本失败', error);
        toastr.error('聊天保存失败，版本未删除');
        return false;
    }
    if (ctx().chat[id] === msg) refreshSwipeUI(id, msg);
    return true;
}

function useRefWhole() {
    const ta = bodyEl();
    if (ta.readOnly) return;
    const text = state.target?.refs[state.ref]?.text ?? '';
    if (ta.value === text) {
        toastr.info('正文已经是这一版了');
        return;
    }
    state.typing = false;
    pushUndo();
    ta.value = text;
    state.caret = null;
    state.last = snap();
    updateUndoButtons();
    afterEdit();
    toastr.info('已放进正文，点保存才会生效');
}

function renderRef() {
    const t = state.target;
    const refText = t.refs[state.ref]?.text ?? '';
    if (!refText.trim()) {
        const tip = t.kind === 'msg' ? '' : '还没有存档。保存后会自动留存改前和改后的内容，之后可以在这里对比。';
        $('#rs_panel .rs_ref_pane').html(`<div class="rs_empty">${tip}</div>`);
        return;
    }
    const html = String(refText).split('\n').map((line, li) => {
        if (!line.trim()) return '';
        const spans = splitSentences(line).map((s, si) => {
            const k = `${state.ref}-${li}-${si}`;
            const cls = state.used.has(k) ? 'rs_used' : '';
            const inner = escapeHtml(s);
            return `<span class="rs_s ${cls}" data-k="${k}" data-g="${li}" data-i="${si}">${inner}</span>`;
        }).join('');
        return `<p>${spans}</p>`;
    }).join('');
    sel = null;
    $('#rs_panel .rs_ref_pane').html(html);
}

function pushUndo() {
    state.undo.push(state.last);
    if (state.undo.length > UNDO_LIMIT) state.undo.shift();
    state.redo = [];
}

function applySnap(sn) {
    const ta = bodyEl();
    ta.value = sn.v;
    state.caret = { s: sn.s, e: sn.e };
    try { ta.setSelectionRange(sn.s, sn.e); } catch { }
    state.last = snap();
    afterEdit();
}

function updateUndoButtons() {
    $('#rs_panel .rs_undo').toggleClass('rs_off', !state.undo.length);
    $('#rs_panel .rs_redo').toggleClass('rs_off', !state.redo.length);
}

function insertSentence(text) {
    const ta = bodyEl();
    if (ta.readOnly) return;
    const val = ta.value;
    let s = val.length;
    let e = val.length;
    if (state.caret) {
        s = Math.min(state.caret.s, val.length);
        e = Math.min(state.caret.e, val.length);
    }
    state.typing = false;
    pushUndo();
    ta.value = val.slice(0, s) + text + val.slice(e);
    const pos = s + text.length;
    state.caret = { s: pos, e: pos };
    try { ta.setSelectionRange(pos, pos); } catch { }
    state.last = { v: ta.value, s: pos, e: pos };
    renderRef();
    updateUndoButtons();
    afterEdit();

    const wrap = ta.parentElement;
    wrap.classList.remove('rs_flash');
    void wrap.offsetWidth;
    wrap.classList.add('rs_flash');
}

function onBodyInput(event) {
    const ta = bodyEl();
    const startsTyping = !state.typing;
    if (startsTyping) {
        pushUndo();
        updateUndoButtons();
        if (!saving) $('#rs_panel .rs_save').text(state.target?.saveLabel || '保存');
    }
    state.typing = true;
    clearTimeout(state.typingTimer);
    state.typingTimer = setTimeout(() => { state.typing = false; }, TYPING_PAUSE);
    state.caret = { s: ta.selectionStart, e: ta.selectionEnd };
    state.last = snap();
    const back = $('#rs_panel .rs_body_back')[0];
    marksQuick(back, ta.value);
    syncBackScroll();
    if (composingFields.has(ta) || event?.originalEvent?.isComposing) return;
    saveDraftSoon();
    scheduleBack();
}

function doUndo() {
    if (!state.undo.length) return;
    state.typing = false;
    state.redo.push(snap());
    applySnap(state.undo.pop());
    updateUndoButtons();
}

function doRedo() {
    if (!state.redo.length) return;
    state.typing = false;
    state.undo.push(snap());
    applySnap(state.redo.pop());
    updateUndoButtons();
}

const GRIP_KEYS = { rs_ref_pane: 'splitRatio', rs_pz_sec: 'pzRatio' };

function onGripDown(e, grip) {
    const el = grip.previousElementSibling;
    const key = Object.keys(GRIP_KEYS).find(c => el?.classList.contains(c));
    if (!key) return;
    if (key === 'rs_pz_sec' && grip.closest('.rs_pz_wide')) {
        const root = grip.parentElement;
        gripDrag = { root, x: e.clientX, w: el.offsetWidth, total: root.clientWidth, key: 'pzWideRatio' };
        grip.setPointerCapture?.(e.pointerId);
        return;
    }
    gripDrag = { y: e.clientY, h: el.offsetHeight, el, total: el.parentElement.offsetHeight, key: GRIP_KEYS[key] };
    grip.setPointerCapture?.(e.pointerId);
}
function onGripMove(e) {
    const d = gripDrag;
    if (!d) return;
    if (d.key === 'pzWideRatio') {
        d.ratio = Math.min(0.65, Math.max(0.35, (d.w + e.clientX - d.x) / d.total));
        d.root.style.setProperty('--rs-pz-source', d.ratio * 100 + '%');
        return;
    }
    d.el.style.height = Math.min(d.total * 0.8, Math.max(d.total * 0.15, d.h + e.clientY - d.y)) + 'px';
}
function onGripUp() {
    const d = gripDrag;
    if (!d) return;
    gripDrag = null;
    if (d.key === 'splitRatio' && $('#rs_overlay').hasClass('rs_kb')) return;
    if (d.key === 'pzWideRatio') {
        if (d.ratio !== undefined) settings().pzWideRatio = d.ratio;
        pzFitCards();
    } else {
        settings()[d.key] = d.el.offsetHeight / d.el.parentElement.offsetHeight;
    }
    ctx().saveSettingsDebounced();
}

const DRAG_EDGE = 44;
const DRAG_SPEED = 12;
let rowDrag = null;

function onDragDown(e, handle) {
    const row = handle.closest('[data-k]');
    if (!row) return;
    e.preventDefault();
    rowDrag = { row, list: row.parentElement, over: null, after: false, y: e.clientY, raf: 0 };
    row.classList.add('rs_dragging');
    handle.setPointerCapture?.(e.pointerId);
}

function dragMark() {
    const d = rowDrag;
    let over = null;
    let after = false;
    for (const el of d.list.querySelectorAll(':scope > [data-k]')) {
        const b = el.getBoundingClientRect();
        over = el;
        after = d.y >= b.top + b.height / 2;
        if (!after) break;
    }
    d.list.querySelectorAll('.rs_drop_before, .rs_drop_after').forEach(el => el.classList.remove('rs_drop_before', 'rs_drop_after'));
    if (over === d.row) over = null;
    if (over) over.classList.add(after ? 'rs_drop_after' : 'rs_drop_before');
    Object.assign(d, { over, after });
}

function dragScroll() {
    const d = rowDrag;
    if (!d) return;
    const b = d.list.getBoundingClientRect();
    const edge = Math.min(DRAG_EDGE, b.height / 6);
    const v = d.y < b.top + edge ? -DRAG_SPEED : d.y > b.bottom - edge ? DRAG_SPEED : 0;
    if (!v) {
        d.raf = 0;
        return;
    }
    d.list.scrollTop += v;
    dragMark();
    d.raf = requestAnimationFrame(dragScroll);
}

function onDragMove(e) {
    const d = rowDrag;
    if (!d) return;
    d.y = e.clientY;
    dragMark();
    if (!d.raf) d.raf = requestAnimationFrame(dragScroll);
}

function onDragUp() {
    const d = rowDrag;
    if (!d) return;
    rowDrag = null;
    cancelAnimationFrame(d.raf);
    d.row.classList.remove('rs_dragging');
    d.over?.classList.remove('rs_drop_before', 'rs_drop_after');
    if (d.over) DROPS[d.list.dataset.drop]?.(d.row.dataset.k, d.over.dataset.k, d.after);
}

async function closePanel(force = false, keepDraft = false) {
    if (!force && isDirty() && !(await askConfirm('有改动还没保存，确定关闭吗？'))) return;
    pzReset();
    rxReset();
    bzReset();
    shelfClose();
    if (keepDraft) saveDraftNow();
    else clearDraft();
    clearTimeout(state.typingTimer);
    clearTimeout(backTimer);
    state.target = null;
    window.removeEventListener('resize', fitToViewport);
    window.visualViewport?.removeEventListener('resize', fitToViewport);
    window.visualViewport?.removeEventListener('scroll', fitToViewport);
    shrinkEditor();
    focusedEditor = null;
    $('#rs_overlay').remove();
    document.body.classList.remove('rs_open');
}

let saving = false;
async function onSave() {
    const t = state.target;
    if (!t || saving) return;
    const text = String(bodyEl().value);
    if (t.empty) return;
    if (text === t.initial && !t.metaDirty) {
        toastr.info('没有改动');
        return;
    }
    if (t.kind === 'msg' && !text.trim()) {
        toastr.warning('正文是空的');
        return;
    }
    saving = true;
    const $btn = $('#rs_panel .rs_save').addClass('rs_off').text('保存中…').attr('aria-busy', 'true');
    let ok = false;
    try {
        if (t.key && !t.originalSaved) {
            const original = await idbUpdate('editOriginal:' + t.key, list => list.length ? list : [t.original ?? t.initial]);
            if (original) {
                t.original = original[0];
                t.originalSaved = true;
            }
        }
        ok = await t.save(text);
    } catch (e) {
        console.error('[重生成拼接] 保存失败', e);
        toastr.error('保存失败，内容还在面板里，可以再试一次');
    } finally {
        saving = false;
        $btn.removeClass('rs_off').attr('aria-busy', 'false');
    }
    if (state.target !== t) return;
    $btn.text(ok ? (bodyEl().value === text ? '已保存' : t.saveLabel) : '保存失败 · 重试');
    if (!ok) return;
    if (bodyEl().value === text) clearDraft();
    if (t.closeAfterSave) {
        closePanel(true);
        return;
    }
    const isNew = t.saveLabel === '新建';
    t.initial = text;
    if (isNew) reloadCurrent();
    else if (t.key) await refreshRefs();
    else renderBack();
}

async function reloadCurrent() {
    const t = state.target;
    if (t.kind === 'char') showTarget(await charTarget(t.field, t.avatar));
    else if (t.kind === 'persona') showTarget(await personaTarget(t.avatar));
    else if (t.kind === 'world') showTarget(await worldTarget(t.book, $('#rs_panel .rs_pick[data-pick="entry"]').val()));
}

const PZ_PREVIEW = 46;
const PZ_UNDO = 50;
const PZ_CARD_MIN = 160;
const PZ_DIVIDER = /[━═─—–=~～☆★◆◇■□●○◎▼▲◀▶✦✧❖❀✿♡♥·•*#-]{2,}/;
const PZ_DECOR = /[━═─—–=~～☆★◆◇■□●○◎▼▲◀▶✦✧❖❀✿♡♥·•*#【】\[\]〔〕「」『』┌┐└┘├┤┬┴┼│┃‖║╔╗╚╝╠╣═╭╮╰╯|-]+/g;
const PZ_ROLES = [['system', '系统'], ['user', '用户'], ['assistant', 'AI']];

const pz = { src: null, tgt: null, files: [], last: {}, sel: new Set(), tl: [], open: new Set(), catf: {}, tokCache: new Map(), sch: false, cmpTimer: 0, unfold: new Set(), pos: 'end', picking: false, editing: null, clip: null };

const pzNorm = s => String(s ?? '').replace(/\r\n?/g, '\n').trim();
const pzUid = () => crypto.randomUUID?.() || 'pz-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

async function pzPM() {
    let pm = null;
    try { pm = ctx().getPresetManager?.('openai') || null; } catch { }
    if (!pm) {
        try { pm = (await import('/scripts/preset-manager.js')).getPresetManager('openai'); } catch { }
    }
    return pm && typeof pm.getPresetList === 'function' ? pm : null;
}

async function pzLive(pm) {
    const s = pm?.getPresetList?.().settings || ctx().chatCompletionSettings;
    if (s) return s;
    try { return (await import('/scripts/openai.js')).oai_settings || null; } catch { return null; }
}

function pzNames(pm) {
    const { preset_names } = pm.getPresetList();
    return (Array.isArray(preset_names) ? [...preset_names] : Object.keys(preset_names || {})).sort(compareFileNames);
}

function pzStored(pm, name) {
    const { presets, preset_names } = pm.getPresetList();
    const idx = Array.isArray(preset_names) ? preset_names.indexOf(name) : preset_names?.[name];
    return idx === undefined || idx < 0 || !presets?.[idx] ? null : { idx, preset: presets[idx] };
}

function pzOrder(preset, create = true) {
    if (!Array.isArray(preset.prompt_order)) {
        if (!create) return null;
        preset.prompt_order = [];
    }
    let o = preset.prompt_order.find(x => String(x.character_id) === '100001') || preset.prompt_order[0];
    if (!o) {
        if (!create) return null;
        o = { character_id: 100001, order: [] };
        preset.prompt_order.push(o);
    }
    if (!Array.isArray(o.order)) o.order = [];
    return o;
}

function pzEntry(p, enabled, inOrder) {
    return {
        key: 'p:' + p.identifier,
        id: p.identifier,
        name: String(p.name ?? p.identifier ?? ''),
        role: p.role || 'system',
        content: String(p.content ?? ''),
        raw: p,
        enabled,
        inOrder,
        marker: !!p.marker,
        origin: p.rsSpliceOrigin,
        quotes: Array.isArray(p.rsSpliceQuotes) ? p.rsSpliceQuotes : [],
    };
}

function pzFromPreset(preset, name) {
    const prompts = Array.isArray(preset?.prompts) ? preset.prompts : [];
    const order = (preset && pzOrder(preset, false)?.order) || [];
    const byId = new Map(prompts.map(p => [p.identifier, p]));
    const seen = new Set();
    const list = [];
    order.forEach(o => {
        const p = byId.get(o.identifier);
        if (!p || seen.has(p.identifier)) return;
        seen.add(p.identifier);
        list.push(pzEntry(p, o.enabled !== false, true));
    });
    prompts.forEach(p => {
        if (!seen.has(p.identifier)) list.push(pzEntry(p, false, false));
    });
    return pzClassify(list, name);
}

let pzDivCache = { src: null, rules: [] };

function pzRuleText(name) {
    const cfg = settings();
    return name && Object.hasOwn(cfg.pzRulesByPreset || {}, name) ? cfg.pzRulesByPreset[name] : cfg.pzDividers || '';
}
function pzDivRules(name) {
    const src = String(pzRuleText(name));
    if (pzDivCache.src === src) return pzDivCache.rules;
    const rules = src.split('\n').map(x => x.trim()).filter(Boolean).map(raw => {
        const sub = /^[>＞]/.test(raw);
        const line = sub ? raw.slice(1).trim() : raw;
        if (!line) return null;
        const rule = pzDivRule(line);
        return rule && { ...rule, sub };
    }).filter(Boolean);
    pzDivCache = { src, rules };
    return rules;
}

function pzDivRule(line) {
    const m = line.match(/^\/(.+)\/([a-z]*)$/);
    if (!m) {
        const pairs = { '『': '』', '「': '」', '【': '】', '╔': '╗', '┌': '┐' };
        const pattern = Object.hasOwn(pairs, line) ? line + '*' + pairs[line] : line;
        return pattern.includes('*') ? { re: new RegExp('^' + pattern.split('*').map(tyEsc).join('.*') + '$') } : { text: line };
    }
    try { return { re: new RegExp(m[1], m[2].replace(/[gy]/g, '')) }; } catch { return null; }
}

const pzCatName = n => n.replace(PZ_DECOR, ' ').trim().replace(/^[『「【╔┌]+|[』」】╗┐]+$/g, '').trim();

function pzClassify(list, name) {
    const rules = pzDivRules(name);
    const hit = (rule, n) => rule.re ? rule.re.test(n) : n === rule.text;
    let group = '';
    let sub = '';
    list.forEach(e => {
        const n = e.name.trim();
        Object.assign(e, { end: false, subEnd: false, sub: false, subcat: '' });
        if (group && !e.marker && rules.some(rule => rule.sub && hit(rule, n))) {
            const title = pzCatName(e.name) || n;
            const closing = /结束|^<\//.test(title) || /^\s*<\//.test(e.content);
            e.div = false;
            e.cat = group;
            if (sub && (closing || title.replace(/结束$/, '').trim() === sub)) {
                Object.assign(e, { subEnd: true, subcat: sub });
                sub = '';
                return;
            }
            if (!closing) {
                sub = title;
                Object.assign(e, { div: true, sub: true, subcat: sub });
                return;
            }
            e.subcat = sub;
            return;
        }
        e.div = !e.marker && ((!String(e.content ?? '').trim() &&
            (PZ_DIVIDER.test(e.name) || /^(?:『.+』|「.+」|【.+】)$/.test(n))) ||
            rules.some(rule => (!rule.sub || !group) && hit(rule, n)));
        if (e.div) {
            const title = pzCatName(e.name) || n;
            const closing = /结束|^<\//.test(title) || /^\s*<\//.test(e.content);
            if (group && (closing || title.replace(/结束$/, '').trim() === group)) {
                Object.assign(e, { div: false, end: true, cat: group });
                group = '';
                sub = '';
                return;
            }
            if (closing) e.div = false;
            else {
                group = title;
                sub = '';
            }
        }
        e.cat = group;
        e.subcat = sub;
    });
    return list;
}

const pzSubKey = e => e.subcat ? `${e.cat} / ${e.subcat}` : '';

function pzMaps(list) {
    const byId = new Map();
    const byName = new Map();
    list.forEach(e => {
        if (e.id && !byId.has(e.id)) byId.set(e.id, e);
        const n = e.name.trim();
        if (n && !byName.has(n)) byName.set(n, e);
    });
    return { byId, byName };
}

const pzFind = (e, maps) => (e.id && maps.byId.get(e.id)) || maps.byName.get(e.name.trim()) || null;
const pzSame = (a, b) => lf(a.content) === lf(b.content) && a.name === b.name && a.role === b.role;

async function pzUnzip(buf, path) {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
        if (dv.getUint32(i, true) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new Error('不是有效的 Word 文档');
    const dec = new TextDecoder();
    let off = dv.getUint32(eocd + 16, true);
    for (let n = dv.getUint16(eocd + 10, true); n > 0; n--) {
        if (dv.getUint32(off, true) !== 0x02014b50) break;
        const method = dv.getUint16(off + 10, true);
        const size = dv.getUint32(off + 20, true);
        const nlen = dv.getUint16(off + 28, true);
        const elen = dv.getUint16(off + 30, true);
        const clen = dv.getUint16(off + 32, true);
        const local = dv.getUint32(off + 42, true);
        if (dec.decode(new Uint8Array(buf, off + 46, nlen)) === path) {
            const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
            const data = new Uint8Array(buf, start, size);
            if (method === 0) return dec.decode(data);
            if (typeof DecompressionStream !== 'function') throw new Error('这个浏览器读不了 Word，请另存为 txt 再导入');
            const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
            return dec.decode(out);
        }
        off += 46 + nlen + elen + clen;
    }
    return null;
}

async function pzDocxText(buf) {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const val = el => el?.getAttributeNS(W, 'val') ?? el?.getAttribute('w:val') ?? '';
    const xml = await pzUnzip(buf, 'word/document.xml');
    if (!xml) throw new Error('不是有效的 Word 文档');
    const levels = new Map();
    const styles = await pzUnzip(buf, 'word/styles.xml').catch(() => null);
    if (styles) {
        const sd = new DOMParser().parseFromString(styles, 'application/xml');
        for (const st of sd.getElementsByTagNameNS(W, 'style')) {
            const id = st.getAttributeNS(W, 'styleId') ?? st.getAttribute('w:styleId');
            const nm = val(st.getElementsByTagNameNS(W, 'name')[0]).toLowerCase();
            const ol = st.getElementsByTagNameNS(W, 'outlineLvl')[0];
            const m = nm.match(/^(?:heading|标题)\s*(\d)$/);
            const lv = m ? Number(m[1]) : ol ? Number(val(ol)) + 1 : 0;
            if (id && lv) levels.set(id, lv);
        }
    }
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const out = [];
    for (const p of doc.getElementsByTagNameNS(W, 'p')) {
        let text = '';
        for (const n of p.getElementsByTagNameNS(W, '*')) {
            if (n.localName === 't') text += n.textContent;
            else if (n.localName === 'tab') text += '\t';
            else if (n.localName === 'br' || n.localName === 'cr') text += '\n';
        }
        const ol = p.getElementsByTagNameNS(W, 'outlineLvl')[0];
        const lv = levels.get(val(p.getElementsByTagNameNS(W, 'pStyle')[0])) || (ol ? Number(val(ol)) + 1 : 0);
        out.push(lv && lv <= 6 && text.trim() ? '#'.repeat(lv) + ' ' + text.trim() : text);
    }
    return out.join('\n');
}

const wiName = (w, i) => String(w.comment || (Array.isArray(w.key) && w.key.join('、')) || `条目 ${w.uid ?? i}`);

async function pzReadFile(file) {
    const ext = String(file.name).split('.').pop().toLowerCase();
    if (ext === 'doc') throw new Error('不支持旧版 .doc，请在 Word 里另存为 .docx 或 .txt');
    const buf = await file.arrayBuffer();
    if (ext === 'docx') return { text: await pzDocxText(buf) };
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
        text = new TextDecoder('gbk').decode(buf);
    }
    text = text.replace(/^﻿/, '');
    if (ext === 'json' || /^\s*[{[]/.test(text)) {
        let obj = null;
        try { obj = JSON.parse(text); } catch { }
        if (Array.isArray(obj?.prompts)) return { entries: pzFromPreset(obj) };
        if (obj?.entries && typeof obj.entries === 'object') throw new Error('请选择预设文件');
        if (Array.isArray(obj)) {
            return {
                entries: obj.filter(x => x && typeof x === 'object').map((x, i) => ({
                    key: `f:${i}`, id: null, raw: null, enabled: true, role: x.role || 'system',
                    name: String(x.name ?? x.comment ?? x.title ?? `条目 ${i + 1}`),
                    content: String(x.content ?? x.text ?? ''),
                })),
            };
        }
    }
    return { text };
}

function pzBuildFileSource(i) {
    const f = pz.files[i];
    const list = f.entries || (pzNorm(f.text) ? [{ name: f.name.replace(/\.[^.]+$/, ''), content: pzNorm(f.text) }] : []);
    pz.src = {
        v: 'f:' + i,
        fileName: f.name,
        entries: pzClassify(list.map((e, j) => (e.key ? { ...e } : { key: `f:${i}:${j}`, id: null, role: 'system', raw: null, enabled: true, ...e }))),
    };
}

async function pzLoadFile(file) {
    try {
        const r = await pzReadFile(file);
        const f = { name: file.name, ...r };
        let i = pz.files.findIndex(x => x.name === f.name);
        if (i < 0) i = pz.files.push(f) - 1;
        else pz.files[i] = f;
        pz.sel.clear();
        pzBuildFileSource(i);
        await pzFillSelects();
        pzRender();
        toastr.success(f.text ? `读到「${file.name}」` : `读到 ${pz.src.entries.length} 条`);
    } catch (e) {
        toastr.error(e?.message || '读取文件失败');
    }
}

async function pzLibraryEntries() {
    return (await getLib()).map(item => ({
        key: 'l:' + item.id, libId: item.id, name: item.entry?.name || item.name || item.text.trim().slice(0, 24), content: item.text,
        from: item.from || '未记录出处', role: item.entry?.role || 'system', enabled: !!item.entry?.on,
        raw: item.entry && item.entry.pos !== undefined ? { injection_position: item.entry.pos, injection_depth: item.entry.depth ?? 4 } : null,
    }));
}

function pzLibNew(item = null) {
    $('#rs_menu').remove();
    const ent = item?.entry;
    const roles = PZ_ROLES.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');
    const $m = $(`<div id="rs_menu" class="rs_menu_mid"><div class="rs_shelf_sheet_in rs_ln">
  <b>${item ? '编辑' : '在句子库里新建'}</b>
  <div class="rs_ln_seg"><button type="button" class="rs_pz_card_btn rs_on" data-t="s">一句</button><button type="button" class="rs_pz_card_btn" data-t="e">条目</button></div>
  <input type="text" class="text_pole rs_ln_name" placeholder="名称（可不填）">
  <textarea class="text_pole rs_ln_text" rows="6" placeholder="内容"></textarea>
  <div class="rs_ln_entry" hidden>
    <label>角色<select class="text_pole rs_ln_role">${roles}</select></label>
    <label>位置<select class="text_pole rs_ln_pos"><option value="0">相对</option><option value="1">聊天中</option></select></label>
    <label class="rs_ln_dep" hidden>深度<input type="number" class="text_pole rs_ln_depth" min="0" value="4"></label>
    <label class="rs_ln_chk"><input type="checkbox" class="rs_ln_on">插进预设时默认开启</label>
  </div>
  <div class="rs_ln_btns"><button type="button" class="rs_pz_card_btn rs_ln_cancel">取消</button><button type="button" class="rs_pz_card_btn rs_ln_ok">保存</button></div>
</div></div>`);
    let type = ent ? 'e' : 's';
    if (item) {
        $m.find('.rs_ln_name').val(ent?.name ?? item.name ?? '');
        $m.find('.rs_ln_text').val(item.text);
        if (ent) {
            $m.find('.rs_ln_role').val(ent.role || 'system');
            $m.find('.rs_ln_pos').val(String(ent.pos ?? 0));
            $m.find('.rs_ln_depth').val(ent.depth ?? 4);
            $m.find('.rs_ln_on').prop('checked', !!ent.on);
            $m.find('.rs_ln_dep').prop('hidden', Number(ent.pos) !== 1);
        }
    }
    $m.find('.rs_ln_seg button').on('click', function () {
        type = this.dataset.t;
        $m.find('.rs_ln_seg button').removeClass('rs_on');
        $(this).addClass('rs_on');
        $m.find('.rs_ln_entry').prop('hidden', type !== 'e');
        $m.find('.rs_ln_name').attr('placeholder', type === 'e' ? '条目名称' : '名称（可不填）');
    });
    $m.find(`.rs_ln_seg [data-t="${type}"]`).trigger('click');
    $m.find('.rs_ln_pos').on('change', function () { $m.find('.rs_ln_dep').prop('hidden', this.value !== '1'); });
    $m.find('.rs_ln_cancel').on('click', () => $m.remove());
    $m.on('click', e => { if (e.target === $m[0]) $m.remove(); });
    $m.find('.rs_ln_ok').on('click', async () => {
        const name = String($m.find('.rs_ln_name').val() || '').trim();
        const text = String($m.find('.rs_ln_text').val() || '');
        if (!text.trim()) return toastr.warning('内容还是空的');
        if (type === 'e' && !name) return toastr.warning('条目要有名称');
        $m.remove();
        const entry = type === 'e' ? {
            name, role: String($m.find('.rs_ln_role').val() || 'system'), pos: Number($m.find('.rs_ln_pos').val()) || 0,
            depth: Math.max(0, parseInt($m.find('.rs_ln_depth').val()) || 0), on: $m.find('.rs_ln_on').prop('checked'),
        } : null;
        if (item) {
            const saved = await idbUpdate('library', list => list.map(x => {
                if (x.id !== item.id) return x;
                const next = { ...x, text, time: Date.now() };
                delete next.entry;
                delete next.name;
                if (entry) next.entry = entry;
                else if (name) next.name = name;
                return next;
            }));
            if (!saved) return toastr.error('没能保存');
            toastr.success('已保存');
        } else if (entry) await collect(text, '自己写的', entry);
        else await collect(text, '自己写的', null, name ? { name } : {});
        await pzRefreshLibrary();
    });
    $('#rs_panel').append($m);
    $m.find('.rs_ln_text').trigger('focus');
}

async function pzRefreshLibrary() {
    const source = pz.src;
    if (source?.v !== 'l:') return;
    const entries = await pzLibraryEntries();
    if (pz.src !== source) return;
    source.entries = entries;
    const keys = new Set(entries.map(e => e.key));
    for (const key of pz.sel) if (!keys.has(key)) pz.sel.delete(key);
    pzRenderList('src');
    pzFitCards();
    pzRenderAct();
}

async function pzSetSource(v) {
    const pm = await pzPM();
    pz.sel.clear();
    if (v === 'l:') {
        pz.src = { v, sourceName: '句子库', entries: await pzLibraryEntries() };
    } else if (v.startsWith('w:')) {
        const name = v.slice(2);
        const data = name ? await ctx().loadWorldInfo(name) : null;
        pz.src = { v, sourceName: name, entries: pzClassify(pzWorldList(data || {}).map((entry, i) => ({
            key: 'w:' + (entry.uid ?? i), name: wiName(entry, i), role: 'system', content: lf(entry.content),
            enabled: !entry.disable,
        }))) };
    } else if (v.startsWith('f:')) {
        if (pz.files[v.slice(2)]) pzBuildFileSource(Number(v.slice(2)));
        else pz.src = { v: 'f:', entries: [] };
    } else if (v === 'cur') {
        const live = await pzLive(pm);
        const ruleName = pm?.getSelectedPresetName();
        pz.src = { v, ruleName, entries: pzFromPreset({ prompts: live?.prompts || [], prompt_order: live?.prompt_order || [] }, ruleName) };
    } else if (v === 'p:') {
        pz.src = { v, entries: [] };
    } else if (v.startsWith('p:')) {
        const ruleName = v.slice(2);
        pz.src = { v, ruleName, entries: pzFromPreset(pzStored(pm, ruleName)?.preset || {}, ruleName) };
    }
}

async function pzSetTarget(name) {
    const preset = await pzLoadPreset(name);
    if (!preset) {
        toastr.warning('找不到这个预设');
        return false;
    }
    pz.tgt = { type: 'p', name, data: preset, savedPreset: JSON.stringify(preset), undo: [], redo: [], dirty: false };
    await pzInitBaseline(pz.tgt);
    return true;
}

async function pzLoadPreset(name) {
    const pm = await pzPM();
    const st = pm && pzStored(pm, name);
    if (!st) return null;
    const preset = structuredClone(st.preset);
    if (name === pm.getSelectedPresetName()) {
        const live = await pzLive(pm);
        if (Array.isArray(live?.prompts)) {
            preset.prompts = structuredClone(live.prompts);
            preset.prompt_order = structuredClone(live.prompt_order || []);
        }
    }
    if (!Array.isArray(preset.prompts)) preset.prompts = [];
    return preset;
}

function pzWorldList(data) {
    return Object.values(data.entries || {}).sort((a, b) => (a.displayIndex ?? a.uid) - (b.displayIndex ?? b.uid));
}

function pzTgtEntries() {
    return pz.tgt ? pzFromPreset(pz.tgt.data, pz.tgt.name) : [];
}

async function pzFillSelects() {
    const pm = await pzPM();
    const names = pzNames(pm);
    const cur = pm.getSelectedPresetName();
    const opt = (v, t) => `<option value="${escapeHtml(v)}">${escapeHtml(t)}</option>`;
    const v = pz.src?.v || 'cur';
    const kind = v === 'cur' ? 'cur' : v.slice(0, 1);
    const lists = {
        p: names.filter(n => n !== cur).map(n => opt('p:' + n, n)),
        f: pz.files.map((f, i) => opt('f:' + i, f.name)),
        w: worldNames().map(name => opt('w:' + name, name)),
    };
    $('#rs_panel .rs_pz_kind').val(kind);
    const showSourceFile = Object.hasOwn(lists, kind);
    $('#rs_panel .rs_pz_libnew').toggle(kind === 'l');
    $('#rs_panel .rs_pz_src').toggle(showSourceFile)
        .html(showSourceFile ? lists[kind].join('') || `<option value="">${{ p: '没有其他预设', f: '还没导入文件', w: '没有世界书' }[kind]}</option>` : '')
        .val(showSourceFile ? v : '');
    $('#rs_panel .rs_pz_tgt').html(names.map(n => opt(n, n + (n === cur ? '（当前）' : ''))).join('')).val(pz.tgt?.name || '');
    $('#rs_panel .rs_pz_use').toggle(!!pz.tgt && pz.tgt.name !== cur);
}

async function pzSetKind(kind) {
    if (pz.src?.v && pz.src.v !== 'cur') pz.last[pz.src.v.slice(0, 1)] = pz.src.v;
    let v = 'cur';
    if (kind !== 'cur') {
        const pm = await pzPM();
        const cur = pm.getSelectedPresetName();
        const first = { p: pzNames(pm).find(n => n !== cur), f: pz.files.length ? pz.files.length - 1 : undefined, w: worldNames()[0] }[kind];
        v = pz.last[kind] || (first === undefined ? kind + ':' : kind + ':' + first);
        if (kind === 'w' && !worldNames().includes(v.slice(2))) v = first ? 'w:' + first : 'w:';
        if (kind === 'f' && !pz.files[v.slice(2)]) v = first === undefined ? 'f:' : 'f:' + first;
    }
    await pzSetSource(v);
    await pzFillSelects();
    pzRender();
}

const pzQuery = side => String($(`#rs_panel .rs_pz_q[data-side="${side}"]`).val() || '').trim().toLowerCase();
const pzHit = (e, q) => !q || e.name.toLowerCase().includes(q) || e.content.toLowerCase().includes(q) || !!e.from?.toLowerCase().includes(q);

function pzFilter(list, side) {
    const q = pzQuery(side);
    return list.filter(e => pzHit(e, q));
}

function pzGroupSize(list, i) {
    const h = list[i];
    let n = 0;
    for (let j = i + 1; j < list.length; j++) {
        const x = list[j];
        if (x.cat !== h.cat) break;
        if (h.sub ? x.div || x.subcat !== h.subcat : x.div && !x.sub) break;
        n++;
        if (h.sub ? x.subEnd : x.end) break;
    }
    return n;
}

const pzGroupCount = (list, i, n = pzGroupSize(list, i)) => list.slice(i + 1, i + 1 + n).filter(x => !x.div).length;
const pzIsOpen = (e, key) => e.sub ? !pz.unfold.has(key) : pz.unfold.has(key);

function pzVisible(list, side, foldKey) {
    const q = pzQuery(side);
    if (q) return list.filter(e => pzHit(e, q)).map(e => ({ e, flat: true }));
    const ck = pz.catf[side];
    const ci = ck ? list.findIndex(e => e.key === ck && e.div && !e.sub) : -1;
    const rows = ci >= 0 ? list.slice(ci, ci + 1 + pzGroupSize(list, ci)) : list;
    const out = [];
    let open = true;
    let left = 0;
    let subOpen = true;
    let subLeft = 0;
    rows.forEach((e, i) => {
        if (e.div && e.sub && left > 0) {
            left--;
            subLeft = pzGroupSize(rows, i);
            subOpen = pzIsOpen(e, foldKey + e.key);
            if (open) out.push({ e, n: pzGroupCount(rows, i, subLeft), open: subOpen });
        } else if (e.div) {
            open = ci >= 0 || pzIsOpen(e, foldKey + e.key);
            left = pzGroupSize(rows, i);
            subLeft = 0;
            out.push({ e, n: pzGroupCount(rows, i, left), open });
        } else if (left > 0) {
            left--;
            const inSub = subLeft > 0;
            if (inSub) subLeft--;
            if (open && (!inSub || subOpen)) out.push({ e });
        } else out.push({ e });
    });
    return out;
}

function pzRowHtml(e, side, x = {}, editing = false) {
    const sel = side === 'src' && pz.sel.has(e.key);
    const cat = x.flat && e.cat && !e.div ? `<span class="rs_pz_cat_tag">${escapeHtml(pzSubKey(e) || e.cat)}</span>` : '';
    const count = e.div && !x.flat ? `<span class="rs_pz_cnt">${x.n} 条</span>` : '';
    const fold = e.div && !x.flat ? `<span class="rs_pz_fold fa-solid ${x.open ? 'fa-chevron-down' : 'fa-chevron-right'}"></span>` : '';
    const lead = side === 'src' ? `<button type="button" class="rs_cb_hit" style="min-width:36px;min-height:36px;border:0;background:none;color:inherit" aria-label="选中条目" aria-pressed="${sel}"><span class="rs_cb"></span></button>` : '<span class="rs_drag fa-solid fa-grip-lines" title="按住拖动排序"></span>';
    const divEdit = e.div && !x.flat ? '<span class="rs_icon rs_pz_divedit fa-solid fa-pen" title="查看/编辑这条"></span>' : '';
    const allOff = side === 'tgt' && e.div && !x.flat ? '<span class="rs_pz_alloff" title="关掉这一组里的全部条目">全关</span>' : '';
    const radio = side === 'tgt' && e.div && !x.flat ? `<span class="rs_pz_radio${pzRadioOn(e.sub ? pzSubKey(e) : e.cat) ? ' rs_on' : ''}" title="单选：这一类只能开一条">单选</span>` : '';
    const tok = side === 'tgt' ? pzTokTag(e, x) : '';
    const targetActions = `${e.inOrder ? '<span class="rs_pz_here" title="插到这条后面">插到这后</span>' : ''}<span class="rs_icon rs_pz_toggle fa-solid ${e.enabled ? 'fa-toggle-on' : 'fa-toggle-off'}" title="启用或关闭"></span>`;
    const collectEntry = !e.marker && !e.libId
        ? '<button type="button" class="rs_pz_card_btn rs_pz_entry_collect rs_plain_action" data-a="entry-collect" title="收录整条到句子库" aria-label="收录整条到句子库">收录</button>' : '';
    const tail = side === 'src'
        ? divEdit || '<button type="button" class="rs_pz_card_btn rs_pz_preview">查看</button>'
        : radio + divEdit + targetActions;
    const cls = ['rs_pz_row', e.div && 'rs_pz_div', e.sub && 'rs_pz_subdiv', !e.div && e.subcat && !x.flat && 'rs_pz_insub', sel && 'rs_pz_sel', side === 'tgt' && !e.enabled && 'rs_pz_off'].filter(Boolean).join(' ');
    if (editing && !e.libId) {
        const roles = PZ_ROLES.map(([v, label]) => `<option value="${v}" ${e.role === v ? 'selected' : ''}>${label}</option>`).join('');
        const fromLibrary = side === 'tgt' && pz.src?.v === 'l:' && !e.marker
            ? '<button type="button" class="rs_pz_library_insert rs_plain_action" title="在光标处插入选中的句子">插句</button>' : '';
        const tools = e.marker ? '' : quickInsert('.rs_pz_ct', [...QUICK_FORMATS, ...QUICK_MACROS, '「」', '【】', '——'], '插入');
        const toggle = side === 'tgt' ? `<span class="rs_icon rs_pz_toggle fa-solid ${e.enabled ? 'fa-toggle-on' : 'fa-toggle-off'}" title="启用或关闭"></span>` : '';
        const here = side === 'tgt' && e.inOrder ? '<span class="rs_pz_here" title="插到这条后面">插到这后</span>' : '';
        return `<div class="${cls} rs_pz_edit_head">${lead}<input type="text" class="rs_pz_cf" data-f="name" value="${escapeHtml(e.name)}" placeholder="条目名称" aria-label="条目名称"><select class="rs_pz_cf text_pole" data-f="role" aria-label="角色">${roles}</select>${tools}${fromLibrary}${side === 'tgt' ? radio + here : ''}${collectEntry}<button type="button" class="rs_pz_collapse rs_plain_action" title="收起条目" aria-label="收起条目"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i></button>${toggle}</div>`;
    }
    const remove = e.libId ? '<button type="button" class="rs_pz_library_edit rs_plain_action" title="编辑" aria-label="编辑"><i class="fa-solid fa-pen" aria-hidden="true"></i></button><button type="button" class="rs_pz_library_del rs_plain_action" title="删除这句" aria-label="删除这句"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>' : '';
    return `<div class="${cls}">${lead}${fold}<div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(e.name || '（无名）')}</span>${count}${allOff ? '' : tok}${cat}</div><div class="rs_pz_row_detail">${pzRowDetail(e, side)}</div>${allOff ? `<div class="rs_pz_grpline">${allOff}${tok}</div>` : ''}</div>${tail}${collectEntry}${remove}</div>`;
}

function pzOriginalKey(target) {
    return 'pzOriginal:' + JSON.stringify([target.type, target.name]);
}

async function pzInitBaseline(target) {
    const baseline = pzBaseline(target);
    const key = pzOriginalKey(target);
    const saved = await idbGet(key);
    const original = Array.isArray(saved[0]) ? saved : await idbUpdate(key, existing =>
        Array.isArray(existing[0]) ? existing : [[...baseline]]);
    target.original = Array.isArray(original?.[0]) ? new Map(original[0]) : baseline;
    target.originalSaved = !!original;
}

function pzBaseline(target) {
    const prompts = pzFromPreset(target.data, target.name);
    return new Map(prompts.map(entry => [String(entry.id), {
        content: entry.content, name: entry.name, role: entry.role, enabled: entry.enabled,
    }]));
}

function pzOriginalChange(e, side) {
    if (e.marker) return null;
    const stored = side === 'tgt' ? pz.tgt?.original?.get(String(e.id)) : e.originalEntry;
    if (stored === undefined && side === 'src') return null;
    const old = typeof stored === 'string' ? { content: stored } : stored;
    const fields = [['name', '名称'], ['role', '角色'], ['enabled', '启用']]
        .filter(([key]) => old && Object.hasOwn(old, key) && old[key] !== e[key]);
    const before = old?.content ?? '';
    return { before, fields, old, added: !old, changed: lf(before) !== lf(e.content) || fields.length > 0 };
}

function pzRowDetail(e, side) {
    const compact = text => text.replace(/\s+/g, ' ').trim().slice(0, PZ_PREVIEW);
    const preview = e.marker ? '系统占位，没有内容' : compact(e.content);
    const change = pzOriginalChange(e, side);
    const marks = change?.changed || change?.added
        ? editedRanges(compact(change.before), preview)
        : [];
    const previewHtml = preview && !pz.open.has(side + e.key)
        ? '<div class="rs_pz_pv">' + backHtml(preview, marks, 'rs_changed', -1) + '</div>' : '';
    const note = change && !change.added && !change.changed
        ? '<div class="rs_pz_unchanged">未变动</div>' : '';
    const from = e.libId ? `<div class="rs_pz_pv rs_pz_library_from">出处 · ${escapeHtml(e.from)}</div>` : '';
    return previewHtml + from + note;
}

function pzEntryPin(e, side) {
    const change = pzOriginalChange(e, side);
    const value = (key, v) => key === 'enabled' ? (v ? '开启' : '关闭') : key === 'role' ? PZ_ROLES.find(([id]) => id === v)?.[1] ?? v : v;
    const fields = change?.changed ? change.fields.map(([key, label]) => `${label}：${value(key, change.old[key])} → ${value(key, e[key])}`) : [];
    const origin = side === 'tgt' && e.origin?.name ? [e.origin.name, e.origin.entry].filter(Boolean).join(' / ') : '';
    const added = !!change?.added;
    if (!fields.length && !origin && !added) return null;
    return { at: 0, html: `<span class="rs_notepin" data-h="pin" data-f="${escapeHtml(fields.join('\n'))}" data-src="${escapeHtml(origin)}"${added ? ' data-new="1"' : ''}></span>` };
}

function pzInlineChanges(e, side) {
    const before = pzOriginalChange(e, side)?.before ?? e.content;
    const content = lf(e.content);
    const notes = changeNotes(before, content);
    const ranges = notes.ranges.flatMap(([start, end, h, o]) => {
        const bits = [...content.slice(start, end).matchAll(/[^\s](?:[^\n]*[^\s])?/g)]
            .map(m => [start + m.index, start + m.index + m[0].length, h, o, start, end]);
        return bits.length || !o.trim() ? bits : [];
    });
    const lost = notes.ranges.filter(([start, end, , o]) => o.trim() && !content.slice(start, end).trim()).map(([start, end, h, o]) => ({ at: start, end, text: o, h }));
    const pin = pzEntryPin(e, side);
    const dels = [...(pin ? [pin] : []), ...notes.dels, ...lost].sort((x, y) => x.at - y.at);
    pzMarkData.set(side + e.key, { text: content });
    return backHtml(content, ranges, 'rs_changed', -1, dels) + (content.endsWith('\n') ? '\u200b' : '');
}

const pzMarkData = new Map();

function syncPresetMarks(field) {
    const marks = field.parentElement.querySelector('.rs_pz_text_marks');
    if (!marks) return;
    marks.scrollTop = field.scrollTop;
    marks.scrollLeft = field.scrollLeft;
}

function pzCardHtml(e, side) {
    if (e.libId) return `<div class="rs_pz_card"><pre class="rs_fav_raw">${escapeHtml(e.content)}</pre></div>`;
    return `<div class="rs_pz_card">
  <div class="rs_pz_sentence" hidden><span class="rs_pz_sentence_origin"></span><button type="button" class="rs_pz_card_btn rs_plain_action" data-a="sentence-collect">收录句子</button></div>
  <div class="rs_pz_text_wrap"><div class="rs_pz_text_marks" aria-hidden="true">${pzInlineChanges(e, side)}</div><textarea class="rs_pz_cf rs_pz_ct" data-f="content" spellcheck="false" ${e.marker ? 'readonly placeholder="系统占位条目，内容由酒馆自动填入"' : ''}>${escapeHtml(e.content)}</textarea></div>
  ${!e.marker && side === 'tgt' ? `<div class="rs_pz_card_foot">
    <button type="button" class="rs_pz_card_btn rs_pz_card_del rs_plain_action" data-a="del">删除</button>
  </div>` : ''}
</div>`;
}

function pzItemHtml(v, side) {
    const e = v.e;
    const open = pz.open.has(side + e.key);
    return `<div class="rs_pz_item${open ? ' rs_pz_open' : ''}" data-k="${escapeHtml(e.key)}">${pzRowHtml(e, side, v, open)}${open ? pzCardHtml(e, side) : ''}</div>`;
}

function pzFitCards() {
    $('#rs_panel .rs_pz_ct').each(function () { pzFit(this); });
}

function pzFit(el) {
    el.onscroll = () => syncPresetMarks(el);
    const list = el.closest('.rs_pz_list');
    const head = el.closest('.rs_pz_item')?.querySelector('.rs_pz_edit_head');
    const max = Math.max(PZ_CARD_MIN, (list?.clientHeight || window.innerHeight / 2) - (head?.offsetHeight || 38) - 16);
    el.style.height = 'auto';
    el.style.height = Math.max(PZ_CARD_MIN, Math.min(el.scrollHeight + 2, max)) + 'px';
    const marks = el.parentElement.querySelector('.rs_pz_text_marks');
    if (marks) {
        const style = getComputedStyle(el);
        for (const prop of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontKerning', 'lineHeight',
            'letterSpacing', 'wordSpacing', 'tabSize', 'textIndent', 'textAlign', 'direction', 'padding',
            'whiteSpace', 'wordBreak', 'overflowWrap', 'textTransform']) marks.style[prop] = style[prop];
        marks.style.left = style.borderLeftWidth;
        marks.style.top = style.borderTopWidth;
        marks.style.width = el.clientWidth + 'px';
        marks.style.height = el.clientHeight + 'px';
        syncPresetMarks(el);
    }
}

function pzRenderList(side) {
    const src = pz.src?.entries || [];
    const list = side === 'src' ? src : pz.tl;
    const rows = pzVisible(list, side, side);
    const empty = side === 'src'
        ? (src.length ? '没有符合的条目' : '没有来源条目')
        : (pz.tl.length ? '没有符合的条目' : '这个预设还没有条目');
    $(`#rs_panel .rs_pz_${side}_list`).html(rows.length ? rows.map(v => pzItemHtml(v, side)).join('') : `<div class="rs_empty">${empty}</div>`);
    const heads = list.filter(e => e.div && !e.sub);
    if (!heads.some(e => e.key === pz.catf[side])) pz.catf[side] = '';
    $(`#rs_panel .rs_pz_cats[data-side="${side}"]`).toggleClass('rs_on', heads.length > 0).html(heads.length
        ? `<span class="rs_chip${pz.catf[side] ? '' : ' rs_on'}" data-c="">全部</span>` + heads.map(e => `<span class="rs_chip${pz.catf[side] === e.key ? ' rs_on' : ''}" data-c="${escapeHtml(e.key)}">${escapeHtml(e.cat)}</span>`).join('')
        : '');
}

function pzPosLabel() {
    if (pz.pos === 'start') return '插到最前';
    const e = pz.pos !== 'end' && pz.tl.find(x => x.id === pz.pos && x.inOrder);
    if (!e) pz.pos = 'end';
    return e ? `插在「${e.name || '（无名）'}」后` : '插到最后';
}

function pzRuleName(side) {
    return side === 'src' ? pz.src?.ruleName : pz.tgt?.name;
}

function pzRender() {
    for (const side of ['src', 'tgt']) {
        const name = pzRuleName(side);
        const rules = $(`#rs_panel .rs_pz_rules[data-side="${side}"]`);
        rules.toggle(!!name);
        const lines = name ? String(pzRuleText(name)).split('\n') : [];
        rules.attr('data-preset', name || '');
        rules.find('.rs_pz_rule[data-lv="1"]').val(lines.filter(x => x.trim() && !/^\s*[>＞]/.test(x)).join('\n'));
        rules.find('.rs_pz_rule[data-lv="2"]').val(lines.filter(x => /^\s*[>＞]/.test(x)).map(x => x.replace(/^\s*[>＞]\s*/, '')).join('\n'));
    }
    pz.editing = null;
    pz.tl = pzTgtEntries();
    pzRenderList('src');
    pzRenderList('tgt');
    pzFitCards();
    pzButtons();
    $('#rs_panel .rs_pz_pos').text(pzPosLabel());
    pzRefreshTok();
    if (pz.sch) pzRenderSch();
    if (pz.picking) pzRenderPick();
    pzRenderAct();
}

function pzRenderPick() {
    const list = pz.tl.filter(e => e.inOrder);
    const rows = pzVisible(list, 'pick', 'pick');
    const row = v => {
        const e = v.e;
        const fold = e.div && !v.flat ? `<span class="rs_pz_fold fa-solid ${v.open ? 'fa-chevron-down' : 'fa-chevron-right'}"></span>` : '';
        const cat = v.flat && e.cat && !e.div ? `<span class="rs_pz_cat_tag">${escapeHtml(pzSubKey(e) || e.cat)}</span>` : '';
        const count = e.div && !v.flat ? `<span class="rs_pz_cnt">${v.n}</span>` : '';
        return `<div class="rs_pz_item" data-k="${escapeHtml(e.key)}"><div class="rs_pz_row${e.div ? ' rs_pz_div' : ''}${e.sub ? ' rs_pz_subdiv' : ''}${!e.div && e.subcat && !v.flat ? ' rs_pz_insub' : ''}${pz.pos === e.id ? ' rs_pz_sel' : ''}">${fold}<div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(e.name || '（无名）')}</span>${count}${cat}</div></div><span class="rs_pz_here rs_pz_pickit">插在这后</span></div></div>`;
    };
    $('#rs_panel .rs_pz_pick_list').html(
        `<div class="rs_pz_item" data-k="@start"><div class="rs_pz_row${pz.pos === 'start' ? ' rs_pz_sel' : ''}"><div class="rs_pz_main"><div class="rs_pz_name">插到最前</div></div><span class="rs_pz_here rs_pz_pickit">选这里</span></div></div>`
        + `<div class="rs_pz_item" data-k="@end"><div class="rs_pz_row${pz.pos === 'end' ? ' rs_pz_sel' : ''}"><div class="rs_pz_main"><div class="rs_pz_name">插到最后</div></div><span class="rs_pz_here rs_pz_pickit">选这里</span></div></div>`
        + rows.map(row).join(''));
}

function pzOpenPick(on) {
    pz.picking = on;
    $('#rs_panel .rs_pz').toggleClass('rs_pz_picking_pos', on);
    if (!on) return;
    $('#rs_panel .rs_pz_q[data-side="pick"]').val('');
    pzRenderPick();
}

function pzPickTap(item, onFold) {
    const k = item.dataset.k;
    if (k === '@start' || k === '@end') pz.pos = k.slice(1);
    else {
        const e = pz.tl.find(x => x.key === k);
        if (!e) return;
        if (e.div && onFold && !pzQuery('pick')) {
            pzToggleFold('pick', k);
            return pzRenderPick();
        }
        pz.pos = e.id;
    }
    pzOpenPick(false);
    $('#rs_panel .rs_pz_pos').text(pzPosLabel());
}

function pzToggleFold(side, key) {
    const k = side + key;
    flip(pz.unfold, k);
}

function pzSideOf(el) {
    return el.closest('.rs_pz_src_list') ? 'src' : 'tgt';
}

function pzEntryOf(side, key) {
    return side === 'src' ? pz.src?.entries.find(x => x.key === key) : pz.tl.find(x => x.key === key);
}

function pzTapItem(item, target) {
    const side = pzSideOf(item);
    const key = item.dataset.k;
    const $t = $(target);
    if ($t.closest('.rs_pz_collapse').length) {
        shrinkEditor();
        pz.open.delete(side + key);
        return pzRefreshItem(side, key);
    }
    if ($t.closest('.rs_pz_card, .rs_pz_cf, .rs_editor_tools, .rs_drag, .rs_pz_library_del, .rs_pz_library_edit, .rs_pz_library_insert, .rs_pz_entry_collect').length) return;
    if (side === 'src' && ($t.closest('.rs_cb_hit').length || (!pzEntryOf(side, key)?.div && !$t.closest('.rs_pz_preview').length))) {
        pzToggleSel(key);
        return pzRenderAct();
    }
    if (side === 'tgt' && $t.closest('.rs_pz_toggle').length) return pzToggleEnabled(key);
    if (side === 'tgt' && $t.closest('.rs_pz_radio').length) {
        const head = pzEntryOf(side, key);
        return pzToggleRadio(head?.sub ? pzSubKey(head) : head?.cat);
    }
    if (side === 'tgt' && $t.closest('.rs_pz_alloff').length) return pzGroupOff(key);
    if (side === 'tgt' && $t.closest('.rs_pz_here').length) return pzInsert(pz.tl.find(x => x.key === key)?.id);
    if ($t.closest('.rs_pz_edit_head').length) return;
    const e = pzEntryOf(side, key);
    if (!e) return;
    if (e.div && !pzQuery(side) && !$t.closest('.rs_pz_divedit').length) {
        pzToggleFold(side, key);
        pzRenderList(side);
        return pzFitCards();
    }
    const ok = side + key;
    flip(pz.open, ok);
    pzRefreshItem(side, key);
}

function pzRefreshItem(side, key) {
    const e = pzEntryOf(side, key);
    const $item = $(`#rs_panel .rs_pz_${side}_list > .rs_pz_item[data-k="${CSS.escape(key)}"]`);
    if (!e || !$item.length) return;
    const src = pz.src?.entries || [];
    const v = { e };
    if (e.div && !pzQuery(side)) {
        const list = side === 'src' ? src : pz.tl;
        Object.assign(v, { n: pzGroupCount(list, list.indexOf(e)), open: pzIsOpen(e, side + key) });
    } else if (pzQuery(side)) v.flat = true;
    const $new = $(pzItemHtml(v, side));
    $item.replaceWith($new);
    $new.find('.rs_pz_ct').each(function () { pzFit(this); });
}

function pzSetField(side, e, f, v, session, edit) {
    if (side === 'src') {
        e.originalEntry ??= { content: e.content, name: e.name, role: e.role, enabled: e.enabled };
        if (f === 'content' && e.quotes?.length) e.quotes = pzUpdatedQuotes(e, v, side, edit);
        e[f] = v;
        return;
    }
    const p = pzPrompt(e.id);
    if (!p) return;
    if (!session || pz.editing !== e.key) {
        pzPush();
        pz.editing = session ? e.key : null;
    }
    if (f === 'content' && e.quotes?.length) p.rsSpliceQuotes = e.quotes = pzUpdatedQuotes(e, v, side, edit);
    p[f] = v;
    e[f] = v;
    pz.tgt.dirty = true;
    pz.tgt.saveError = false;
    pzButtons();
}
const PZ_CMP_DELAY = 350;

const pzTextEdits = new WeakMap();

function pzCardInput(el, event) {
    const item = el.closest('.rs_pz_item');
    const side = pzSideOf(item);
    const f = el.dataset.f;
    if (f === 'content') {
        const menu = item.querySelector('.rs_pz_sentence');
        if (menu) menu.hidden = true;
    }
    const e = pzEntryOf(side, item.dataset.k);
    if (!e || (f === 'content' && e.marker)) return;
    const candidate = pzTextEdits.get(el);
    pzTextEdits.delete(el);
    const edit = candidate?.inputType === event?.inputType ? candidate : null;
    pzSetField(side, e, f, el.value, true, edit);
    if (f === 'content') {
        const marks = el.parentElement.querySelector('.rs_pz_text_marks');
        const data = pzMarkData.get(side + e.key);
        if (marks && data && !markCache.has(marks)) markCache.set(marks, { ...data });
        marksQuick(marks, lf(el.value));
        if (marks) syncPresetMarks(el);
    }
    if (!composingFields.has(el) && !event?.isComposing) pzScheduleCard(el);
}

function pzScheduleCard(el) {
    const item = el.closest('.rs_pz_item');
    if (!item) return;
    const side = pzSideOf(item);
    const entry = pzEntryOf(side, item.dataset.k);
    if (!entry || (el.dataset.f === 'content' && entry.marker)) return;
    clearTimeout(pz.cmpTimer);
    pz.cmpTimer = setTimeout(() => {
        if (!el.isConnected) return;
        if (el.dataset.f === 'content') pzFit(el);
        pzRefreshCmp(item, side, entry);
    }, PZ_CMP_DELAY);
}

function pzUpdatedQuotes(e, v, side, edit) {
    const before = lf(e.content);
    const quotes = pzCurrentQuotes(e, side).map(q => ({ ...q, text: before.slice(q.start, q.end) }));
    if (edit?.value === before) {
        let { start, end } = edit;
        const removed = before.length - v.length;
        if (start === end && removed > 0) {
            if (edit.inputType.endsWith('Backward')) start -= removed;
            if (edit.inputType.endsWith('Forward')) end += removed;
        }
        const newEnd = v.length - (before.length - end);
        if (start >= 0 && end <= before.length && newEnd >= start
            && before.slice(0, start) === v.slice(0, start) && before.slice(end) === v.slice(newEnd)) {
            return pzShiftQuotes(quotes, start, end, newEnd - end);
        }
    }
    let start = 0;
    while (start < before.length && start < v.length && before[start] === v[start]) start++;
    let oldEnd = before.length;
    let newEnd = v.length;
    while (oldEnd > start && newEnd > start && before[oldEnd - 1] === v[newEnd - 1]) {
        oldEnd--;
        newEnd--;
    }
    return pzShiftQuotes(quotes, start, oldEnd, newEnd - oldEnd);
}

function pzShiftQuotes(quotes, start, end, delta) {
    if (start === end && !delta) return quotes;
    return quotes.flatMap(q => {
        if (q.end <= start) return [q];
        if (q.start >= end) return [{ ...q, start: q.start + delta, end: q.end + delta }];
        return [];
    });
}

function pzCurrentQuotes(e, side) {
    if (!e.quotes?.length) return [];
    const body = lf(e.content);
    const before = side === 'tgt' ? pzOriginalChange(e, side)?.before : undefined;
    let changes;
    return e.quotes.filter(q => {
        if (!q || !Number.isInteger(q.start) || !Number.isInteger(q.end) || q.start < 0 || q.end > body.length || q.start >= q.end) return false;
        const text = body.slice(q.start, q.end);
        if (!text.trim()) return false;
        if (typeof q.text === 'string') return text === q.text;
        if (typeof before !== 'string') return false;
        changes ??= editedRanges(lf(before), body);
        return changes.some(([start, end]) => start < q.end && end > q.start);
    });
}

const PZ_QUOTE_MIME = 'application/x-regen-splice-quote';
const pzSentenceSelections = new WeakMap();

function pzFieldEntry(field) {
    const item = field.closest('.rs_pz_item');
    const side = pzSideOf(item);
    return { item, side, entry: pzEntryOf(side, item.dataset.k) };
}

function pzNoteSources(field, a, b, now) {
    const { side, entry } = pzFieldEntry(field);
    if (!entry) return {};
    const title = entry.name || '';
    if (!now.trim()) return { title };
    const body = lf(entry.content);
    const found = [];
    const seen = new Set();
    const add = (text, o) => {
        const k = text + '\u0000' + o.name + '\u0000' + o.entry;
        if (seen.has(k)) return;
        seen.add(k);
        found.push({ text, ...o });
    };
    const quotes = pzCurrentQuotes(entry, side).filter(q => q.start < b && q.end > a);
    quotes.forEach(q => add(body.slice(q.start, q.end), q));
    let pos = a;
    for (const piece of splitSentences(body.slice(a, b))) {
        const start = pos;
        pos += piece.length;
        const text = piece.trim();
        if ([...text].length < 4 || quotes.some(q => q.start <= start && q.end >= pos)) continue;
        for (const [s2, list] of [['src', pz.src?.entries], ['tgt', pz.tl]]) {
            for (const other of list || []) {
                if (other === entry || other.libId && !other.from) continue;
                const at = lf(other.content).indexOf(text);
                if (at < 0) continue;
                const o = pzEntryOrigin(s2, other, at, at + text.length);
                add(text, { name: o.name, entry: o.entry, inferred: true });
            }
        }
    }
    if (!found.length) return { title, html: '<div class="rs_note_row"><span class="rs_note_lb">来源</span><div class="rs_note_tx">手写的，没在其他条目里找到</div></div>' };
    const cut = t => t.length > 40 ? t.slice(0, 40) + '…' : t;
    return {
        title,
        html: `<div class="rs_note_src">${found.slice(0, 8).map(f => `<div class="rs_note_row"><span class="rs_note_lb">${f.inferred ? '像是出自' : '出自'}</span><div class="rs_note_tx"><b>${escapeHtml([f.name, f.entry].filter(Boolean).join(' / '))}</b><br>${escapeHtml(cut(f.text))}</div></div>`).join('')}${found.length > 8 ? `<div class="rs_note_row"><span class="rs_note_lb">还有 ${found.length - 8} 处</span></div>` : ''}</div>`,
    };
}

function pzEntryOrigin(side, entry, start, end) {
    const quote = pzCurrentQuotes(entry, side).find(q => q.start <= start && q.end >= end);
    if (quote) return { name: quote.name, entry: quote.entry, inferred: quote.inferred };
    return { name: side === 'src' ? pz.src.ruleName || pz.src.fileName || pz.src.sourceName : pz.tgt.name, entry: entry.from || entry.name };
}

function pzCopyQuote(field, event) {
    const { side, entry } = pzFieldEntry(field);
    const { selectionStart: start, selectionEnd: end } = field;
    const text = field.value.slice(start, end);
    if (!entry || !text.trim() || !event.clipboardData) return;
    pz.clip = { text, ...pzEntryOrigin(side, entry, start, end) };
    try {
        event.clipboardData.setData('text/plain', text);
        event.preventDefault();
        event.clipboardData.setData(PZ_QUOTE_MIME, JSON.stringify(pz.clip));
    } catch { }
}

function pzPasteQuote(field, event) {
    const clipboard = event.clipboardData;
    const text = lf(clipboard?.getData('text/plain'));
    if (!text.trim() || field.readOnly) return;
    let source;
    try { source = JSON.parse(clipboard.getData(PZ_QUOTE_MIME)); } catch { }
    if (lf(source?.text) !== text || typeof source?.name !== 'string' || typeof source?.entry !== 'string') {
        source = pz.clip?.text === text ? pz.clip : null;
    }
    if (!source) {
        const here = pzFieldEntry(field);
        const matches = new Map();
        if (text.trim().length >= 8) {
            for (const [side, entries] of [['src', pz.src?.entries], ['tgt', pz.tl]]) {
                for (const entry of entries || []) {
                    if (entry === here.entry || (side === here.side && entry.id && entry.id === here.entry?.id)) continue;
                    const offset = lf(entry.content).indexOf(text);
                    if (offset < 0) continue;
                    const from = pzEntryOrigin(side, entry, offset, offset + text.length);
                    matches.set(JSON.stringify([from.name, from.entry, entry.id || entry.key]), from);
                }
            }
        }
        if (matches.size !== 1) return;
        source = { ...matches.values().next().value, inferred: true };
    }
    if (pzInsertQuote(field, text, source)) event.preventDefault();
}

function pzInsertQuote(field, text, source, selection = [field.selectionStart, field.selectionEnd]) {
    const { item, side, entry } = pzFieldEntry(field);
    if (!entry || field.readOnly) return false;
    const prompt = side === 'tgt' ? pzPrompt(entry.id) : null;
    if (side === 'tgt' && !prompt) return false;
    const [start, end] = selection;
    const quotes = pzShiftQuotes(pzCurrentQuotes(entry, side), start, end, text.length - (end - start));
    field.setRangeText(text, start, end, 'end');
    pzSetField(side, entry, 'content', field.value, false);
    entry.quotes = [...quotes, { start, end: start + text.length, text, name: source.name, entry: source.entry, inferred: !!source.inferred }]
        .sort((a, b) => a.start - b.start);
    if (prompt) prompt.rsSpliceQuotes = entry.quotes;
    const menu = item.querySelector('.rs_pz_sentence');
    if (menu) menu.hidden = true;
    pzFit(field);
    pzRefreshCmp(item, side, entry);
    return true;
}

function pzSentenceAt(text, point) {
    const lineStart = point ? text.lastIndexOf('\n', point - 1) + 1 : 0;
    const nextLine = text.indexOf('\n', point);
    const lineEnd = nextLine < 0 ? text.length : nextLine;
    let start = lineStart;
    for (const sentence of splitSentences(text.slice(lineStart, lineEnd))) {
        const end = start + sentence.length;
        if (point < end || end === lineEnd) {
            return { start, end, text: sentence.trim() };
        }
        start = end;
    }
    return null;
}

function pzSentenceMenu(field) {
    const { item, side, entry } = pzFieldEntry(field);
    const menu = item.querySelector('.rs_pz_sentence');
    if (!menu || !entry) return;
    menu.hidden = true;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const text = field.value;
    const sentence = end > start ? { start, end, text: text.slice(start, end).trim() } : pzSentenceAt(text, start);
    if (!sentence?.text) return;
    const origin = pzEntryOrigin(side, entry, sentence.start, sentence.end);
    pzSentenceSelections.set(menu, { ...sentence, origin });
    menu.querySelector('.rs_pz_sentence_origin').textContent = (origin.inferred ? '文字匹配 · ' : '来源 · ') + [origin.name, origin.entry].filter(Boolean).join(' / ');
    menu.hidden = false;
}

async function pzSentenceAct(button) {
    const field = button.closest('.rs_pz_card').querySelector('.rs_pz_ct');
    const menu = button.closest('.rs_pz_sentence');
    const selected = pzSentenceSelections.get(menu);
    if (!selected || menu.hidden || field.value.slice(selected.start, selected.end).trim() !== selected.text) return;
    await collect(selected.text, [selected.origin.name, selected.origin.entry].filter(Boolean).join(' / '));
    await pzRefreshLibrary();
}

async function pzDeleteLibrarySentence(button) {
    const entry = pzEntryOf('src', button.closest('.rs_pz_item').dataset.k);
    if (!entry?.libId || !(await askConfirm('从句子库移除这项收录？'))) return;
    if (!await idbUpdate('library', list => list.filter(x => x.id !== entry.libId))) return toastr.error('句子未能删除');
    await pzRefreshLibrary();
    toastr.success('已删除句子');
}

function pzInsertLibrarySentence(button) {
    const rows = (pz.src?.entries || []).filter(x => x.libId && pz.sel.has(x.key));
    if (rows.length !== 1) return toastr.info('请在上方句子库勾选一句');
    const field = button.closest('.rs_pz_item').querySelector('.rs_pz_ct');
    const [row] = rows;
    if (field && pzInsertQuote(field, lf(row.content), { name: '句子库', entry: row.from })) toastr.success('已插入句子');
}

function pzRefreshCmp(item, side, e) {
    if (!item.isConnected) return;
    const field = item.querySelector('.rs_pz_ct');
    const marks = field?.parentElement.querySelector('.rs_pz_text_marks');
    if (marks) {
        marks.innerHTML = pzInlineChanges(e, side);
        markCache.set(marks, { ...pzMarkData.get(side + e.key) });
        syncPresetMarks(field);
    }
    const rowDetail = item.querySelector('.rs_pz_row_detail');
    if (rowDetail) rowDetail.innerHTML = pzRowDetail(e, side);
}

function pzCardDone(el) {
    const item = el.closest('.rs_pz_item');
    if (!item) return;
    pz.editing = null;
    const side = pzSideOf(item);
    const e = pzEntryOf(side, item.dataset.k);
    if (!e) return;
    if (e[el.dataset.f] !== el.value && !el.readOnly) pzSetField(side, e, el.dataset.f, el.value, false);
    const $row = $(item).children('.rs_pz_row');
    $row.find('.rs_pz_nm').text(e.name || '（无名）');
    clearTimeout(pz.cmpTimer);
    if (el.dataset.f === 'content') pzFit(el);
    pzRefreshCmp(item, side, e);
    pzRenderAct();
}

async function pzCardAct(btn) {
    const item = btn.closest('.rs_pz_item');
    const side = pzSideOf(item);
    const key = item.dataset.k;
    const e = pzEntryOf(side, key);
    if (!e) return;
    const a = btn.dataset.a;
    if (a === 'sentence-collect') return pzSentenceAct(btn);
    if (a === 'entry-collect') {
        if (e.marker || e.libId) return;
        const field = item.querySelector('.rs_pz_ct');
        const name = item.querySelector('.rs_pz_cf[data-f="name"]')?.value.trim() || e.name || '未命名条目';
        const role = item.querySelector('.rs_pz_cf[data-f="role"]')?.value || e.role || 'system';
        const source = side === 'src' ? pz.src?.ruleName || pz.src?.fileName || pz.src?.sourceName : pz.tgt?.name;
        await collect(field?.value ?? e.content, [source, name].filter(Boolean).join(' / '), { name, role });
        await pzRefreshLibrary();
        return;
    }
    if (a === 'del') {
        if (!(await askConfirm(`从「${pz.tgt.name}」里删掉「${e.name}」？保存前可以撤回`))) return;
        pzPush();
        pz.tgt.data.prompts = pz.tgt.data.prompts.filter(x => x.identifier !== e.id);
        pz.tgt.data.prompt_order.forEach(o => { if (Array.isArray(o.order)) o.order = o.order.filter(x => x.identifier !== e.id); });
        pz.open.delete(side + key);
        pzChanged();
    }
}

function pzInsertPlan() {
    const maps = pzMaps(pz.tl);
    const picks = (pz.src?.entries || []).filter(e => pz.sel.has(e.key));
    const matched = new Set();
    const changes = picks.map(entry => {
        const found = entry.libId || pz.src?.v.startsWith('w:') ? null : pzFind(entry, maps);
        const target = found && !matched.has(found.id) ? found : null;
        if (target) matched.add(target.id);
        return { entry, target };
    });
    const replace = changes.filter(({ entry, target }) => target && !pzSame(target, entry) && !entry.marker);
    const insert = changes.filter(({ entry, target }) => !entry.marker || !target);
    return { picks, insert, replace };
}

function pzRenderAct() {
    const { picks, insert, replace } = pzInsertPlan();
    $('#rs_panel .rs_pz > .rs_pz_act').toggle(!!picks.length);
    $('#rs_panel .rs_pz_count').text(picks.length ? `已选 ${picks.length}` : '未选择');
    $('#rs_panel .rs_pz_tgt_list').toggleClass('rs_pz_picking', !!insert.length);
    $('#rs_panel .rs_pz_insert').text(insert.length ? `插入 ${insert.length}` : '插入').prop('disabled', !insert.length);
    $('#rs_panel .rs_pz_replace').toggle(!!replace.length).text(`替换同名 ${replace.length}`);
}

function pzToggleSel(key, on) {
    if (on ?? !pz.sel.has(key)) pz.sel.add(key);
    else pz.sel.delete(key);
    const sel = pz.sel.has(key);
    $(`#rs_panel .rs_pz_src_list > .rs_pz_item[data-k="${CSS.escape(key)}"] > .rs_pz_row`).toggleClass('rs_pz_sel', sel).find('.rs_cb_hit').attr('aria-pressed', String(sel));
}

function pzSelectAll() {
    const list = pz.src?.entries || [];
    const ci = !pzQuery('src') && pz.catf.src ? list.findIndex(e => e.key === pz.catf.src) : -1;
    const rows = ci >= 0 ? list.slice(ci, ci + 1 + pzGroupSize(list, ci)) : pzFilter(list, 'src');
    const all = rows.length && rows.every(e => pz.sel.has(e.key));
    rows.forEach(e => pzToggleSel(e.key, !all));
    pzRenderAct();
}

const pzSnap = t => structuredClone({ prompts: t.data.prompts, prompt_order: t.data.prompt_order });

function pzPush() {
    const t = pz.tgt;
    t.undo.push(pzSnap(t));
    if (t.undo.length > PZ_UNDO) t.undo.shift();
    t.redo = [];
}

function pzChanged() {
    pz.tgt.dirty = true;
    pzRender();
}

function pzStep(back) {
    const t = pz.tgt;
    const s = t && (back ? t.undo : t.redo).pop();
    if (!s) return;
    (back ? t.redo : t.undo).push(pzSnap(t));
    Object.assign(t.data, s);
    pzChanged();
}

function pzButtons() {
    const t = pz.tgt;
    $('#rs_panel .rs_pz_undo').toggle(!!t?.undo.length);
    $('#rs_panel .rs_pz_redo').toggle(!!t?.redo.length);
    const status = t?.saving ? '保存中…' : t?.saveError ? '失败 · 重试' : t?.dirty ? '保存' : '已保存';
    $('#rs_panel .rs_pz_save').prop('disabled', !t?.dirty || !!t.saving)
        .attr('aria-busy', String(!!t?.saving)).attr('data-state', t?.saveError ? 'error' : t?.dirty ? 'dirty' : 'saved').text(status);
}

const pzSrcOn = e => !pz.src?.v.startsWith('f:') && !!e.enabled;

let pzWiApi;

async function pzWorldApi() {
    if (pzWiApi === undefined) {
        try { pzWiApi = await import('/scripts/world-info.js'); } catch { pzWiApi = null; }
    }
    return pzWiApi;
}

async function pzNewWorldEntry(data) {
    await pzWorldApi();
    const made = pzWiApi?.createWorldInfoEntry?.(null, data);
    if (made) return made;
    const uids = Object.keys(data.entries).map(Number).filter(Number.isInteger);
    const uid = uids.length ? Math.max(...uids) + 1 : 0;
    return (data.entries[uid] = { uid, key: [], keysecondary: [], comment: '', content: '', constant: false, selective: true, order: 100, position: 0, disable: false, probability: 100, useProbability: true, depth: 4 });
}

function pzInsert(here, mode = 'insert') {
    const t = pz.tgt;
    if (!t) return;
    const { picks, insert, replace } = pzInsertPlan();
    if (!picks.length) return toastr.info('先选中要插入的条目');
    const todo = mode === 'replace' ? replace : insert;
    if (!todo.length) return toastr.info(mode === 'replace' ? '目标里没有内容不同的同名条目' : '选中的系统占位条目已在目标预设中');
    pzPush();
    const pos = here || pz.pos || 'end';
    const ids = pzOrder(t.data).order.map(o => o.identifier);
    const idx = ids.indexOf(pos);
    let at = pos === 'start' ? 0 : idx >= 0 ? idx + 1 : ids.length;
    let add = 0;
    let rep = 0;
    for (const { entry: e, target: o } of todo) {
        const rsSpliceOrigin = { name: pz.src.ruleName || pz.src.fileName || pz.src.sourceName, entry: e.from || e.name };
        if (mode === 'replace') {
            const p = pzPrompt(o.id);
            if (p && !pzSame(o, e)) {
                Object.assign(p, { name: e.name, role: e.role || p.role, content: e.content, rsSpliceOrigin, rsSpliceQuotes: structuredClone(e.quotes || []) });
                rep++;
            }
            continue;
        }
        const prompts = t.data.prompts;
        const base = e.raw ? structuredClone(e.raw) : {};
        const id = base.identifier && !prompts.some(x => x.identifier === base.identifier) ? base.identifier : pzUid();
        prompts.push({
            system_prompt: false, marker: false, injection_position: 0, injection_depth: 4, forbid_overrides: false,
            ...base, identifier: id, name: e.name, role: e.role || base.role || 'system', content: e.content, rsSpliceOrigin, rsSpliceQuotes: structuredClone(e.quotes || []),
        });
        pzOrder(t.data).order.splice(at, 0, { identifier: id, enabled: pzSrcOn(e) });
        ids.splice(at++, 0, id);
        add++;
    }
    if (!add && !rep) {
        t.undo.pop();
        toastr.info('选中的条目目标里都有，内容也一样');
        return;
    }
    pz.sel.clear();
    pzChanged();
    toastr.success([add && `插入 ${add} 条`, rep && `替换 ${rep} 条`].filter(Boolean).join('，') + '，记得点保存');
}
function pzMove(key, toKey, after) {
    const a = pz.tl.find(x => x.key === key);
    const b = pz.tl.find(x => x.key === toKey);
    if (!a || !b) return;
    const order = pzOrder(pz.tgt.data).order;
    const next = [...order];
    const i = next.findIndex(o => o.identifier === a.id);
    const item = i >= 0 ? next.splice(i, 1)[0] : { identifier: a.id, enabled: false };
    const j = next.findIndex(o => o.identifier === b.id);
    next.splice(j < 0 ? next.length : j + (after ? 1 : 0), 0, item);
    if (i >= 0 && next[i] === item) return;
    pzPush();
    order.splice(0, order.length, ...next);
    pzChanged();
}
const pzTgtKey = () => `${pz.tgt.type}:${pz.tgt.name}`;
const pzRadioOn = cat => !!cat && !!pz.tgt && (settings().pzRadio?.[pzTgtKey()] || []).includes(cat);

function pzToggleRadio(cat) {
    if (!cat || !pz.tgt) return;
    const all = settings().pzRadio || (settings().pzRadio = {});
    const k = pzTgtKey();
    const list = all[k] || [];
    all[k] = list.includes(cat) ? list.filter(x => x !== cat) : [...list, cat];
    if (!all[k].length) delete all[k];
    ctx().saveSettingsDebounced();
    pzRenderList('tgt');
    pzFitCards();
    toastr.info(pzRadioOn(cat) ? `「${cat}」改成单选了：打开一条，同类的其他条会自动关掉` : `「${cat}」不再单选`);
}

function pzSetEnabled(e, on) {
    const order = pzOrder(pz.tgt.data).order;
    const o = order.find(x => x.identifier === e.id);
    if (o) o.enabled = on;
    else if (on) order.push({ identifier: e.id, enabled: true });
}

function pzGroupOff(key) {
    const i = pz.tl.findIndex(x => x.key === key);
    if (i < 0) return;
    const list = pz.tl.slice(i + 1, i + 1 + pzGroupSize(pz.tl, i)).filter(x => x.enabled && !x.div && !x.end && !x.subEnd);
    if (!list.length) return toastr.info('这一组已经都关着了');
    pzPush();
    list.forEach(x => pzSetEnabled(x, false));
    pzChanged();
    toastr.success(`关掉了 ${list.length} 条，记得点保存`);
}

function pzToggleEnabled(key) {
    const e = pz.tl.find(x => x.key === key);
    if (!e) return;
    pzPush();
    const on = !e.enabled;
    pzSetEnabled(e, on);
    let off = 0;
    const subKey = pzSubKey(e);
    const bySub = subKey && pzRadioOn(subKey);
    if (on && !e.div && !e.end && !e.subEnd && (bySub || pzRadioOn(e.cat))) {
        pz.tl.filter(x => x !== e && x.cat === e.cat && (!bySub || x.subcat === e.subcat) && x.enabled && !x.div && !x.end && !x.subEnd).forEach(x => {
            pzSetEnabled(x, false);
            off++;
        });
    }
    pzChanged();
    if (off) toastr.info(`单选分类：同类关掉了 ${off} 条`);
}

const PZ_TOK_BATCH = 20;

function pzTokOf(e) {
    return e.marker ? null : pz.tokCache.get(e.content);
}

function pzTokTag(e, x) {
    if (e.div && !x.flat) {
        const list = pz.tl;
        const i = list.indexOf(e);
        const n = pzGroupSize(list, i);
        const sum = [e, ...list.slice(i + 1, i + 1 + n)].filter(y => y.enabled).reduce((a, y) => a + (pzTokOf(y) || 0), 0);
        return `<span class="rs_pz_tok">开启的共 ${sum.toLocaleString()}</span>`;
    }
    const n = pzTokOf(e);
    return n == null ? '' : `<span class="rs_pz_tok">${n.toLocaleString()}</span>`;
}

async function pzCountTokens() {
    const c = ctx();
    const count = c.getTokenCountAsync || (t => Promise.resolve(Math.ceil(t.length / 2)));
    const todo = [...new Set(pz.tl.filter(e => !e.marker).map(e => e.content))].filter(t => !pz.tokCache.has(t));
    if (!todo.length) return false;
    for (let i = 0; i < todo.length; i += PZ_TOK_BATCH) {
        const part = todo.slice(i, i + PZ_TOK_BATCH);
        const ns = await Promise.all(part.map(t => count(t).catch(() => 0)));
        part.forEach((t, j) => pz.tokCache.set(t, Number(ns[j]) || 0));
        $('#rs_panel .rs_pz_tokbar').text(`正在统计 token……${Math.min(i + PZ_TOK_BATCH, todo.length)}/${todo.length}`);
    }
    return true;
}

function pzTokSummary() {
    const on = pz.tl.filter(e => e.enabled && !e.marker);
    const sum = l => l.reduce((a, e) => a + (pzTokOf(e) || 0), 0);
    return `已开启 ${on.length} 条，共 ${sum(on).toLocaleString()} token（全部 ${sum(pz.tl.filter(e => !e.marker)).toLocaleString()}）`;
}

async function pzRefreshTok() {
    if (await pzCountTokens()) {
        pzRenderList('tgt');
        pzFitCards();
    }
    $('#rs_panel .rs_pz_tokbar').text(pzTokSummary());
}

async function presetSave(pm, name, preset) {
    const res = await apiPost('/api/presets/save', { apiId: 'openai', name, preset });
    if (!res?.ok) {
        toastr.error('保存预设失败');
        return false;
    }
    const st = pzStored(pm, name);
    if (st) pm.getPresetList().presets[st.idx] = preset;
    return true;
}

async function pzWrite(pm, name, preset) {
    if (!(await presetSave(pm, name, preset))) return false;
    if (name === pm.getSelectedPresetName()) {
        const live = await pzLive(pm);
        if (live) {
            live.prompts = structuredClone(preset.prompts);
            live.prompt_order = structuredClone(preset.prompt_order);
            ctx().saveSettingsDebounced();
            try { (await import('/scripts/openai.js')).promptManager?.render?.(false); } catch { }
        }
    }
    return true;
}

async function pzWriteWorld(name, data) {
    const c = ctx();
    try {
        if (await c.saveWorldInfo(name, data, true) === false) throw new Error('酒馆拒绝写入世界书');
        c.reloadWorldInfoEditor?.(name);
        return true;
    } catch (e) {
        console.error('[重生成拼接] 保存世界书失败', e);
        toastr.error('保存世界书失败');
        return false;
    }
}

function pzRemoved(t, before) {
    const ids = new Set(t.data.prompts.map(x => x.identifier));
    const order = pzOrder(before).order;
    return (before.prompts || []).filter(x => !ids.has(x.identifier)).map(x => {
        const i = order.findIndex(o => o.identifier === x.identifier);
        return {
            type: 'pz', label: String(x.name || '（无名）'), sub: `预设「${t.name}」`,
            data: { name: t.name, item: x, enabled: i >= 0 && !!order[i].enabled, after: i > 0 ? order[i - 1].identifier : null, inOrder: i >= 0 },
        };
    });
}

async function pzSave() {
    const t = pz.tgt;
    if (!t?.dirty || t.saving) return;
    const submitted = structuredClone(t.data);
    t.saving = true;
    t.saveError = false;
    pzButtons();
    try {
        const pm = await pzPM();
        if (!pm) throw new Error('找不到预设管理器');
        const before = await pzLoadPreset(t.name);
        if (!before || JSON.stringify(before) !== t.savedPreset) {
            t.saveError = true;
            toastr.warning('目标预设已在别处改动或删除。请重新打开预设，避免覆盖现有数据');
            return;
        }
        if (!t.originalSaved) {
            const original = await idbUpdate(pzOriginalKey(t), existing => Array.isArray(existing[0]) ? existing : [[...t.original]]);
            if (original) {
                t.original = new Map(original[0]);
                t.originalSaved = true;
            } else toastr.warning('原版对照暂未写入');
        }
        const removed = pzRemoved({ ...t, data: submitted }, before);
        if (removed.length && !await binAdd(removed)) {
            t.saveError = true;
            toastr.error('回收站备份失败，原预设未更改');
            return;
        }
        if (JSON.stringify(await pzLoadPreset(t.name)) !== t.savedPreset) {
            t.saveError = true;
            toastr.warning('备份期间目标预设已改变，没有覆盖');
            return;
        }
        const ok = await pzWrite(pm, t.name, submitted);
        if (!ok) { t.saveError = true; return; }
        t.savedPreset = JSON.stringify(submitted);
        t.dirty = JSON.stringify(pzSnap(t)) !== JSON.stringify(pzSnap({ data: submitted }));
        toastr.success(t.dirty ? '已保存提交的内容，后续改动尚未保存' : '预设缝合已保存');
    } catch (error) {
        t.saveError = true;
        console.error('[重生成拼接] 保存失败', error);
        toastr.error('保存失败，改动仍在编辑框');
    } finally {
        t.saving = false;
        if (pz.tgt === t) pzButtons();
    }
}
const PZ_DIFF_MAX = 600000;
const PZ_CHAR_MAX = 250000;

function pzLcs(A, B) {
    const n = A.length;
    const m = B.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
    const ops = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (A[i] === B[j]) {
            ops.push([' ', i++, j++]);
        } else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(['-', i++, j]);
        else ops.push(['+', i, j++]);
    }
    while (i < n) ops.push(['-', i++, j]);
    while (j < m) ops.push(['+', i, j++]);
    return ops;
}

function editedRanges(original, current) {
    if (original === current || !current) return [];
    const a = original.match(/[^\n]*\n|[^\n]+$/g) || [];
    const b = current.match(/[^\n]*\n|[^\n]+$/g) || [];
    const ranges = [];
    let offset = 0;
    if (a.length * b.length > PZ_DIFF_MAX) return changedCharacters(original, current, 0);
    const ops = pzLcs(a, b);
    for (let i = 0; i < ops.length;) {
        if (ops[i][0] === ' ') {
            offset += b[ops[i++][2]].length;
            continue;
        }
        let before = '';
        let after = '';
        while (i < ops.length && ops[i][0] !== ' ') {
            const [op, from, to] = ops[i++];
            if (op === '-') before += a[from];
            else after += b[to];
        }
        ranges.push(...changedCharacters(before, after, offset));
        offset += after.length;
    }
    return ranges;
}

function changedCharacters(before, after, offset) {
    const A = [...before];
    const B = [...after];
    let start = 0;
    while (start < A.length && start < B.length && A[start] === B[start]) {
        offset += B[start++].length;
    }
    let endA = A.length;
    let endB = B.length;
    while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
        endA--;
        endB--;
    }
    if (endB === start) return [];
    if (endA === start) return [[offset, offset + B.slice(start, endB).join('').length]];
    if ((endA - start) * (endB - start) > PZ_CHAR_MAX) return [[offset, offset + B.slice(start, endB).join('').length]];
    const ranges = [];
    for (const [op, , pos] of pzLcs(A.slice(start, endA), B.slice(start, endB))) {
        if (op === '-') continue;
        const end = offset + B[start + pos].length;
        if (op === '+') {
            if (ranges.at(-1)?.[1] === offset) ranges.at(-1)[1] = end;
            else ranges.push([offset, end]);
        }
        offset = end;
    }
    return ranges;
}

function deletedAt(original, current, raw) {
    const out = [];
    if (original === current) return out;
    const push = (at, t) => {
        if (!t) return;
        const last = out.at(-1);
        if (last && last.at === at) last.text += t;
        else out.push({ at, text: t });
    };
    const chars = (before, after, offset) => {
        const A = [...before];
        const B = [...after];
        let start = 0;
        while (start < A.length && start < B.length && A[start] === B[start]) offset += B[start++].length;
        let endA = A.length;
        let endB = B.length;
        while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
            endA--;
            endB--;
        }
        if (endA === start) return;
        if (endB === start || (endA - start) * (endB - start) > PZ_CHAR_MAX) return push(offset, A.slice(start, endA).join(''));
        for (const [op, ai, bi] of pzLcs(A.slice(start, endA), B.slice(start, endB))) {
            if (op === '-') push(offset, A[start + ai]);
            else offset += B[start + bi].length;
        }
    };
    const a = original.match(/[^\n]*\n|[^\n]+$/g) || [];
    const b = current.match(/[^\n]*\n|[^\n]+$/g) || [];
    if (a.length * b.length > PZ_DIFF_MAX) {
        chars(original, current, 0);
        return out;
    }
    let offset = 0;
    const ops = pzLcs(a, b);
    for (let i = 0; i < ops.length;) {
        if (ops[i][0] === ' ') {
            offset += b[ops[i++][2]].length;
            continue;
        }
        let before = '';
        let after = '';
        while (i < ops.length && ops[i][0] !== ' ') {
            const [op, from, to] = ops[i++];
            if (op === '-') before += a[from];
            else after += b[to];
        }
        chars(before, after, offset);
        offset += after.length;
    }
    return raw ? out : out.map(d => delSlide(d, current));
}

function changeNotes(before, after) {
    const a = lf(before);
    const b = lf(after);
    if (a === b) return { ranges: [], dels: [] };
    const ranges = editedRanges(a, b).map(([s, e]) => [s, e, 0, '']);
    const dels = [];
    for (const d of deletedAt(a, b, true)) {
        const r = ranges.find(([s, e]) => d.at >= s && d.at <= e);
        if (r) r[3] += d.text;
        else if (d.text.trim()) dels.push(delSlide(d, b));
    }
    ranges.forEach((r, i) => { r[2] = i; });
    dels.forEach((d, i) => { d.h = ranges.length + i; });
    return { ranges, dels };
}

function noteBox(field) {
    return field?.parentElement?.querySelector('.rs_body_back, .rs_pz_text_marks');
}

function noteHit(field, x, y) {
    const box = noteBox(field);
    if (!box) return null;
    let best = null;
    let dist = Infinity;
    for (const el of box.querySelectorAll('[data-h]')) {
        const pad = el.matches('.rs_delpt, .rs_notepin') ? 14 : 3;
        for (const r of el.getClientRects()) {
            if (x < r.left - pad || x > r.right + pad || y < r.top - 6 || y > r.bottom + 6) continue;
            if (el.matches('.rs_notepin') && x <= r.left + 4) return el;
            const d = Math.abs(x - (r.left + r.right) / 2) + Math.abs(y - (r.top + r.bottom) / 2);
            if (d < dist) {
                dist = d;
                best = el;
            }
        }
    }
    return best;
}

let noteTouch = null;
let noteSkip = 0;
let noteWas = null;
let noteEditing = false;
const noteView = { w: 0, h: 0 };

function noteKeyboardUp() {
    const w = window.innerWidth;
    const h = window.visualViewport?.height ?? window.innerHeight;
    if (w !== noteView.w) Object.assign(noteView, { w, h });
    noteView.h = Math.max(noteView.h, h);
    return noteView.h - h > 150;
}
document.addEventListener('scroll', e => {
    const n = document.getElementById('rs_note');
    if (n && !n.contains(e.target)) noteHide();
}, true);

function noteRevert(field, a, b, old) {
    noteHide();
    if (!field || !(a >= 0) || !(b >= a) || b > field.value.length) return;
    if (field.matches('.rs_body_text')) state.typing = false;
    field.setRangeText(old, a, b, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    if (field.matches('.rs_pz_ct')) field.dispatchEvent(new Event('change', { bubbles: true }));
    else renderBack();
}

function noteHide() {
    $('#rs_panel > #rs_note').remove();
}

function noteShow(el) {
    noteHide();
    const panel = $('#rs_panel')[0];
    const box = el.closest('.rs_body_back, .rs_pz_text_marks');
    if (!panel || !box) return;
    if (el.matches('.rs_notepin')) return notePlace(el, panel, noteEntryHtml(el, box));
    const old = el.dataset.o || '';
    const now = el.matches('.rs_delpt') ? '' : [...box.querySelectorAll(`mark[data-h="${el.dataset.h}"]`)].map(m => m.textContent).join('');
    const kind = !now ? '删掉了' : old.trim() ? '改动' : '新加的';
    const field = box.parentElement.querySelector('.rs_body_text, .rs_pz_ct');
    const body = noteSentences(field, box, Number(el.dataset.a), Number(el.dataset.b), el.dataset.h);
    const canUndo = field && !field.readOnly;
    const src = field?.matches('.rs_pz_ct') ? pzNoteSources(field, Number(el.dataset.a), Number(el.dataset.b), now) : '';
    const $n = $(`<div id="rs_note" role="dialog"><div class="rs_note_hd"><span>${kind}${src.title ? ` · ${escapeHtml(src.title)}` : ''}</span>${canUndo ? '<button type="button" class="rs_note_back">改回原样</button>' : ''}</div>${body}${src.html || ''}</div>`).appendTo(panel);
    $n.find('.rs_note_back').on('click', () => noteRevert(field, Number(el.dataset.a), Number(el.dataset.b), old));
    notePlace(el, panel, $n);
}

function noteSentences(field, box, a, b, hid) {
    const text = field?.value ?? '';
    const stop = /[。！？!?…\n]/;
    const own = box.querySelector(`[data-h="${hid}"]`)?.dataset.o || '';
    const wholeLine = a === b && own.endsWith('\n') && (a === 0 || text[a - 1] === '\n');
    let s0 = a;
    while (!wholeLine && s0 > 0 && !stop.test(text[s0 - 1]) && a - s0 < 80) s0--;
    let s1 = b;
    while (!wholeLine && s1 < text.length && text[s1] !== '\n' && b - s1 > -80) {
        s1++;
        if (stop.test(text[s1 - 1])) {
            while (s1 < text.length && /[”’」』"')）]/.test(text[s1])) s1++;
            break;
        }
    }
    const lead = s0 > 0 && !stop.test(text[s0 - 1]) ? '…' : '';
    const tail = s1 < text.length && !stop.test(text[s1 - 1]) && text[s1] !== '\n' ? '…' : '';
    const hunks = new Map();
    for (const m of box.querySelectorAll('[data-h][data-a]')) {
        const ha = Number(m.dataset.a);
        const hb = Number(m.dataset.b);
        const prevLine = ha === s0 && hb === s0 && /\n$/.test(m.dataset.o || '') && m.dataset.h !== hid;
        if (!hunks.has(m.dataset.h) && !prevLine && ha >= s0 && hb <= s1) hunks.set(m.dataset.h, { a: ha, b: hb, o: m.dataset.o || '' });
    }
    const list = [...hunks.values()].sort((x, y) => x.a - y.a);
    let oldHtml = '';
    let newHtml = '';
    let pos = s0;
    for (const h of list) {
        if (h.a < pos) continue;
        const same = escapeHtml(text.slice(pos, h.a));
        oldHtml += same + (h.o ? `<del>${escapeHtml(h.o)}</del>` : '');
        newHtml += same + (h.b > h.a ? `<ins>${escapeHtml(text.slice(h.a, h.b))}</ins>` : '');
        pos = h.b;
    }
    const rest = escapeHtml(text.slice(pos, s1));
    oldHtml = (lead + oldHtml + rest + tail).replace(/\n(<\/del>)?$/, '$1');
    newHtml = lead + newHtml + rest + tail;
    const row = (label, html) => `<div class="rs_note_row"><span class="rs_note_lb">${label}</span><div class="rs_note_tx">${html}</div></div>`;
    return row('原句', oldHtml) + row('现在', newHtml.replace(/^(…)?\s*$/, '（整句删掉了）'));
}

function noteEntryHtml(el, box) {
    const field = box.parentElement.querySelector('.rs_pz_ct');
    const name = field ? pzFieldEntry(field).entry?.name || '' : '';
    const row = (label, t) => `<div class="rs_note_row"><span class="rs_note_lb">${label}</span><div class="rs_note_tx">${escapeHtml(t)}</div></div>`;
    const rows = [
        el.dataset.new ? row('新加', '这个条目原版里没有') : '',
        el.dataset.src ? row('整条出自', el.dataset.src) : '',
        ...(el.dataset.f ? el.dataset.f.split('\n').map(t => row('设置', t)) : []),
    ].join('');
    return $(`<div id="rs_note" role="dialog"><div class="rs_note_hd"><span>这个条目${name ? ` · ${escapeHtml(name)}` : ''}</span></div>${rows}</div>`).appendTo('#rs_panel');
}

function notePlace(el, panel, $n) {
    $n.data('h', el.dataset.h);
    const r = el.getClientRects()[0] || el.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const n = $n[0];
    const w = Math.min(320, pr.width - 24);
    n.style.width = w + 'px';
    n.style.left = Math.max(12, Math.min(r.left - pr.left - 20, pr.width - w - 12)) + 'px';
    const below = r.bottom - pr.top + 8;
    const h = n.offsetHeight;
    n.style.top = (below + h > pr.height - 8 ? Math.max(8, r.top - pr.top - h - 8) : below) + 'px';
}

function delSlide(d, text) {
    const good = (at, t) => at === 0 || /[\n。！？!?；;…]/.test(text[at - 1]) || /\n$/.test(t);
    if (good(d.at, d.text)) return d;
    let { at, text: t } = d;
    for (let k = 0; k < 200 && at > 0 && t.at(-1) === text[at - 1]; k++) {
        t = text[at - 1] + t.slice(0, -1);
        at--;
        if (good(at, t)) return { at, text: t };
    }
    ({ at, text: t } = d);
    for (let k = 0; k < 200 && at < text.length && t[0] === text[at]; k++) {
        t = t.slice(1) + text[at];
        at++;
        if (good(at, t)) return { at, text: t };
    }
    return d;
}

function pzPrompt(id) {
    return pz.tgt.data.prompts.find(p => p.identifier === id);
}
function pzSchemes() {
    const all = settings().pzSchemes || (settings().pzSchemes = {});
    return all[pz.tgt.name] || (all[pz.tgt.name] = []);
}

function pzOnIds() {
    return pzOrder(pz.tgt.data).order.filter(o => o.enabled).map(o => o.identifier);
}

function pzOpenSch(on) {
    pz.sch = on && !!pz.tgt;
    $('#rs_panel .rs_pz').toggleClass('rs_pz_sching', pz.sch);
    if (pz.sch) pzRenderSch();
}

function pzSchBound(scope) {
    const here = bindScope(scope);
    return here ? bindGet(scope, here.id).sch : null;
}

function pzRenderSch() {
    const list = pzSchemes();
    const cur = pzOnIds().sort().join('\n');
    const scopes = [['chat', '聊天'], ['char', '角色']].map(([scope, word]) => ({ scope, word, sch: pzSchBound(scope) }));
    const isBound = (x, sc) => sc.sch?.preset === pz.tgt.name && sc.sch.name === x.name;
    $('#rs_panel .rs_pz_sch_title').text(`开关方案 · ${pz.tgt.name}`);
    $('#rs_panel .rs_pz_sch_list').html(list.length ? list.map((x, i) => {
        const now = [...x.on].sort().join('\n') === cur;
        const at = scopes.filter(sc => isBound(x, sc)).map(sc => sc.word);
        return `<div class="rs_pz_row rs_pz_sch_row${now ? ' rs_pz_sel' : ''}" data-i="${i}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(x.name)}</span>${now ? '<span class="rs_pz_tag rs_pz_same">正在用</span>' : ''}</div><div class="rs_pz_pv">开 ${x.on.length} 条${x.withText ? ' · 含内容' : ''}${at.length ? ` · 绑了这个${at.join('和')}` : ''}</div></div>${scopes.map(sc => `<span class="rs_pz_card_btn${isBound(x, sc) ? ' rs_on' : ''}" data-a="${sc.scope}">${isBound(x, sc) ? '解绑' : '绑'}${sc.word}</span>`).join('')}<span class="rs_pz_card_btn" data-a="upd">更新</span><span class="rs_pz_card_btn" data-a="ren">改名</span><span class="rs_pz_card_btn rs_pz_card_del" data-a="del">删除</span></div>`;
    }).join('') : '<div class="rs_empty">还没有方案。先在目标里把条目开关调好，再点上面的按钮存成方案。</div>');
}

async function pzSchAct(i, a) {
    const list = pzSchemes();
    const x = list[i];
    if (!x) return;
    const textKey = name => `pzsch:${pz.tgt.name}:${name}`;
    if (a === 'chat' || a === 'char') {
        const here = bindScope(a);
        if (!here) return toastr.warning(a === 'chat' ? '先打开一个聊天' : '先选一个角色');
        const cur = bindGet(a, here.id).sch;
        const off = cur?.preset === pz.tgt.name && cur.name === x.name;
        bindSet(a, here.id, { sch: off ? null : { preset: pz.tgt.name, name: x.name } });
        await bindApply();
        pzRenderSch();
        return toastr.success(off ? `「${x.name}」不再绑${here.label}` : `「${x.name}」绑到了${here.label}：进来自动换上开关和内容，离开换回`);
    }
    if (a === 'del') {
        if (!(await askConfirm(`删除方案「${x.name}」？`))) return;
        list.splice(i, 1);
        if (x.withText) idbPut(textKey(x.name), []);
        for (const scope of ['chat', 'char']) {
            for (const [id, b] of Object.entries(settings().binds?.[scope] || {})) {
                if (b.sch?.preset === pz.tgt.name && b.sch.name === x.name) bindSet(scope, id, { sch: null });
            }
        }
        await bindApply();
    } else if (a === 'upd') {
        if (!(await askConfirm(`用现在的开关和条目内容覆盖方案「${x.name}」？`))) return;
        if (!await idbPut(textKey(x.name), pzSchTexts())) return toastr.error('内容没能存上');
        x.on = pzOnIds();
        x.withText = true;
    } else if (a === 'ren') {
        const name = await pzAskText('新名字', x.name);
        if (!name) return;
        if (x.withText) {
            const texts = await idbGet(textKey(x.name));
            if (!await idbPut(textKey(name), texts)) return toastr.error('改名失败');
            idbPut(textKey(x.name), []);
        }
        for (const scope of ['chat', 'char']) {
            for (const [id, b] of Object.entries(settings().binds?.[scope] || {})) {
                if (b.sch?.preset === pz.tgt.name && b.sch.name === x.name) bindSet(scope, id, { sch: { preset: pz.tgt.name, name } });
            }
        }
        const held = settings().schHome?.text;
        if (held && held.preset === pz.tgt.name && held.name === x.name) held.name = name;
        x.name = name;
    } else return pzApplySch(x);
    ctx().saveSettingsDebounced();
    pzRenderSch();
}

async function pzAskText(title, value = '') {
    const c = ctx();
    if (typeof c.callGenericPopup === 'function') {
        const r = await c.callGenericPopup(title, c.POPUP_TYPE?.INPUT ?? 3, value);
        return typeof r === 'string' ? r.trim() : '';
    }
    return String(prompt(title, value) ?? '').trim();
}

function pzSchTexts() {
    return pz.tgt.data.prompts.filter(p => p?.identifier && !p.marker).map(p => ({ id: p.identifier, name: p.name, role: p.role, content: p.content ?? '' }));
}

async function pzNewSch() {
    const name = await pzAskText('方案名字', `方案 ${pzSchemes().length + 1}`);
    if (!name) return;
    if (!await idbPut(`pzsch:${pz.tgt.name}:${name}`, pzSchTexts())) return toastr.error('内容没能存上');
    pzSchemes().push({ name, on: pzOnIds(), withText: true });
    ctx().saveSettingsDebounced();
    pzRenderSch();
    toastr.success(`存好了「${name}」`);
}

async function pzApplySch(x) {
    const scope = pzSchBound('chat') ? 'chat' : 'char';
    const bound = pzSchBound(scope);
    if (bound && bound.preset === pz.tgt.name && bound.name !== x.name) {
        if (pz.tgt.dirty) return toastr.info('请先保存预设里的改动');
        const here = bindScope(scope);
        bindSet(scope, here.id, { sch: { preset: pz.tgt.name, name: x.name } });
        pzOpenSch(false);
        await bindApply();
        return toastr.success(`${here.label}改绑「${x.name}」了`);
    }
    if (x.withText && !(await askConfirm(`「${x.name}」存了条目内容，应用后这个预设的条目正文会换回存方案时的样子。继续吗？`))) return;
    const wasDirty = pz.tgt.dirty;
    const set = new Set(x.on);
    const texts = x.withText ? await idbGet(`pzsch:${pz.tgt.name}:${x.name}`) : [];
    if (x.withText && !texts.length) return toastr.error('这个方案存的内容找不到了');
    pzPush();
    pzOrder(pz.tgt.data).order.forEach(o => { o.enabled = set.has(o.identifier); });
    for (const t of texts) {
        const p = pzPrompt(t.id);
        if (!p) continue;
        p.content = t.content;
        if (t.name) p.name = t.name;
        if (t.role) p.role = t.role;
    }
    pzChanged();
    pzOpenSch(false);
    if (wasDirty) return toastr.info(`换成了「${x.name}」，还有别的改动没保存，记得点保存`);
    await pzSave();
}

async function pzChangeTarget(name) {
    if (pz.tgt?.dirty && !(await askConfirm(`「${pz.tgt.name}」还有改动没保存，切换会丢掉，继续吗？`))) {
        await pzFillSelects();
        return;
    }
    if (!name) {
        const pm = await pzPM();
        name = pm?.getSelectedPresetName();
        if (!name) {
            toastr.info('没有预设');
            return pzFillSelects();
        }
    }
    if (await pzSetTarget(name)) {
        pz.pos = 'end';
        await pzFillSelects();
        pzRender();
    }
}
async function presetSwitch(name) {
    const pm = await pzPM();
    if (!pm) return false;
    if (pm.getSelectedPresetName() === name) return true;
    const v = pm.findPreset?.(name);
    if (v === undefined || v === null || !pm.selectPreset) {
        toastr.warning(`切不到预设「${name}」`);
        return false;
    }
    pm.selectPreset(v);
    await wait(600);
    if (pm.getSelectedPresetName() !== name) {
        toastr.warning(`没切到预设「${name}」`);
        return false;
    }
    return true;
}

async function presetAddLocal(pm, name, preset) {
    const list = pm.getPresetList();
    if (pzStored(pm, name)) return;
    list.presets.push(preset);
    const idx = list.presets.length - 1;
    let value = idx;
    if (Array.isArray(list.preset_names)) {
        list.preset_names.push(name);
        value = name;
    } else list.preset_names[name] = idx;
    const sel = $(pm.select || '#settings_preset_openai');
    if (sel.length) sel.append(new Option(name, String(value)));
}

function presetDropLocal(pm, name) {
    const list = pm.getPresetList();
    if (Array.isArray(list.preset_names)) {
        const i = list.preset_names.indexOf(name);
        if (i >= 0) list.preset_names.splice(i, 1);
    } else delete list.preset_names[name];
    $(pm.select || '#settings_preset_openai').find('option').filter((_, o) => o.textContent === name).remove();
}

function pzMore() {
    const name = pz.tgt?.name;
    rsMenu(name ? `预设「${name}」` : '预设', [
        name && { t: '导出这个预设（json）', fn: () => pzExport(name) },
        { t: '导入预设（json，可多选）', fn: () => pzImport(ioPick('.json,application/json', true)) },
        name && { t: '删除这个预设', danger: true, fn: () => pzDelete(name) },
    ]);
}

async function pzExport(name) {
    const pm = await pzPM();
    const st = pm && pzStored(pm, name);
    if (!st) return toastr.error('读不到这个预设');
    if (await ioSave(`${name}.json`, JSON.stringify(st.preset, null, 4))) toastr.success(`导出了「${name}」`);
}

async function pzImport(picking) {
    const files = await picking;
    if (!files.length) return;
    const pm = await pzPM();
    if (!pm) return toastr.error('找不到预设管理器');
    let n = 0;
    for (const f of files) {
        const data = await ioJson(f);
        if (!data || typeof data !== 'object' || Array.isArray(data) || !(Array.isArray(data.prompts) || 'temperature' in data || 'prompt_order' in data)) {
            toastr.warning(`「${f.name}」不像酒馆的聊天补全预设`);
            continue;
        }
        const name = await ioFreeName(ioBase(f), x => !!pzStored(pm, x), '预设');
        if (!name) continue;
        const res = await apiPost('/api/presets/save', { apiId: 'openai', name, preset: data });
        if (!res?.ok) {
            toastr.error(`「${name}」没导进去`);
            continue;
        }
        await presetAddLocal(pm, name, data);
        n++;
    }
    if (!n) return;
    await pzFillSelects();
    pzRender();
    toastr.success(`导入了 ${n} 个预设`);
}

async function pzDelete(name) {
    const pm = await pzPM();
    const st = pm && pzStored(pm, name);
    if (!st) return toastr.error('读不到这个预设');
    if (pm.getSelectedPresetName() === name) return toastr.warning('正在用的预设不能删，先换成别的');
    if (pz.tgt?.name === name && pz.tgt.dirty) return toastr.warning('这个预设还有没保存的改动，先保存或撤回');
    if (!(await askConfirm(`删除预设「${name}」？会先放进回收站，${BIN_DAYS} 天内能恢复。`))) return;
    if (!(await binAdd({ type: 'preset', label: name, sub: '预设', data: { name, preset: structuredClone(st.preset) } }))) return toastr.error(`没能放进回收站，为了安全没有删（${idbWhy()}）`);
    const res = await apiPost('/api/presets/delete', { apiId: 'openai', name });
    if (!res?.ok) return toastr.error('删除失败');
    presetDropLocal(pm, name);
    if (pz.tgt?.name === name) await pzChangeTarget(pm.getSelectedPresetName());
    await pzFillSelects();
    pzRender();
    toastr.success(`删掉了「${name}」，回收站里能找回`);
}

async function presetRestore(d) {
    const pm = await pzPM();
    if (!pm) return false;
    const name = pzStored(pm, d.name) ? `${d.name} 恢复 ${humanStamp()}` : d.name;
    const res = await apiPost('/api/presets/save', { apiId: 'openai', name, preset: d.preset });
    if (!res?.ok) return false;
    await presetAddLocal(pm, name, d.preset);
    return true;
}

async function pzUsePreset() {
    const t = pz.tgt;
    if (!t) return;
    if (t.dirty) return toastr.warning('先保存或撤回改动再切换');
    if (!(await presetSwitch(t.name))) return;
    if (pz.src?.v === 'cur') await pzSetSource('cur');
    await pzFillSelects();
    pzRender();
    toastr.success(`现在用的是「${t.name}」`);
}

function pzReset() {
    pz.tgt = null;
    if (!pz.src?.v.startsWith('f:')) pz.src = null;
    pz.sel.clear();
    pz.open.clear();
    pz.sch = false;
    pz.picking = false;
    pz.pos = 'end';
}

async function openStitch() {
    const pm = await pzPM();
    if (!pm) {
        toastr.error('这个版本的酒馆读不到预设');
        return;
    }
    if (!pz.tgt && !(await pzSetTarget(pm.getSelectedPresetName()))) return;
    if (!pz.src) await pzSetSource('cur');
    $('#rs_panel .rs_pz').removeClass('rs_pz_picking_pos rs_pz_sching');
    await pzFillSelects();
    pzRender();
    applySplitRatio();
}

const RX_PLACES = [[1, '用户输入'], [2, 'AI 输出'], [3, '快捷命令'], [5, '世界书'], [6, '推理']];
const RX_FLAGS = [['markdownOnly', '只改显示'], ['promptOnly', '只改发送'], ['runOnEdit', '编辑时运行']];
const RX_MACRO = [[0, '不替换宏'], [1, '宏原样替换'], [2, '宏转义后替换']];
const RX_UNDO = 50;

const rx = { saved: '[]', saving: false, scope: 'g', list: [], undo: [], redo: [], dirty: false, ed: null, sel: new Set(), pick: null, unfold: new Set(), last: {}, pvTimer: 0 };

function rxBlank() {
    return {
        id: pzUid(), scriptName: '新正则', findRegex: '', replaceString: '', trimStrings: [], placement: [2],
        disabled: false, markdownOnly: false, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null,
    };
}

async function rxStore(scope = rx.scope) {
    const c = ctx();
    if (scope === 'g') return Array.isArray(c.extensionSettings.regex) ? c.extensionSettings.regex : [];
    if (scope.startsWith('p:')) {
        const pm = await pzPM();
        if (!pm) return [];
        const name = scope.slice(2);
        const live = name === pm.getSelectedPresetName() ? await pzLive(pm) : null;
        return live?.extensions?.regex_scripts || pzStored(pm, name)?.preset?.extensions?.regex_scripts || [];
    }
    const ch = c.characters.find(x => x.avatar === scope.slice(2));
    return ch?.data?.extensions?.regex_scripts || [];
}

async function rxScopes() {
    const pm = await pzPM();
    const curP = pm?.getSelectedPresetName();
    const curC = currentChar()?.avatar;
    return {
        presets: pm ? pzNames(pm).map(n => ({ id: 'p:' + n, name: n })) : [],
        chars: charList().map(x => ({ ...x, id: 'c:' + x.id })),
        curP: curP && 'p:' + curP,
        curC: curC && 'c:' + curC,
    };
}

async function rxOpenPick(mode) {
    rx.pick = { mode, o: await rxScopes() };
    $('#rs_panel .rs_rx_pick_q').val('');
    $('#rs_panel .rs_rx_pick_title').text(mode === 'scope' ? (rx.scope[0] === 'p' ? '选预设' : '选角色') : '移到哪里');
    $('#rs_panel .rs_rx_pick_q').attr('placeholder', mode === 'scope' ? '搜索名字' : '搜索预设或角色');
    $('#rs_panel .rs_rx').addClass('rs_rx_picking');
    rxRenderPick();
}

function rxClosePick() {
    rx.pick = null;
    $('#rs_panel .rs_rx').removeClass('rs_rx_picking');
}

function rxRenderPick() {
    const pk = rx.pick;
    if (!pk) return;
    const q = String($('#rs_panel .rs_rx_pick_q').val() || '').trim().toLowerCase();
    const skip = pk.mode === 'scope' ? null : rx.scope;
    const row = (v, label) => `<div class="rs_pz_item" data-v="${escapeHtml(v)}"><div class="rs_pz_row${v === rx.scope ? ' rs_pz_sel' : ''}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(label)}</span></div></div></div></div>`;
    if (pk.mode === 'scope') {
        const t = rx.scope[0];
        const list = (t === 'p' ? pk.o.presets : pk.o.chars).slice();
        const cur = t === 'p' ? pk.o.curP : pk.o.curC;
        list.sort((x, y) => (y.id === cur) - (x.id === cur));
        const labels = nameLabels(list, cur);
        $('#rs_panel .rs_rx_pick_list').html(list.filter(x => !q || labels.get(x.id).toLowerCase().includes(q)).map(x => row(x.id, labels.get(x.id))).join('')
            || '<div class="rs_empty">没有符合的</div>');
        return;
    }
    const group = (g, title, list, curMark) => {
        const items = list.filter(x => x.id !== skip).sort((x, y) => (y.id === curMark) - (x.id === curMark));
        const labels = nameLabels(items, curMark);
        const hits = items.filter(x => !q || labels.get(x.id).toLowerCase().includes(q));
        if (!hits.length) return '';
        const open = q || rx.unfold.has(g);
        return `<div class="rs_pz_item" data-g="${g}"><div class="rs_pz_row rs_pz_div"><span class="rs_pz_fold fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}"></span><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${title}</span><span class="rs_pz_cnt">${hits.length}</span></div></div></div></div>`
            + (open ? hits : hits.filter(x => x.id === curMark)).map(x => row(x.id, labels.get(x.id))).join('');
    };
    $('#rs_panel .rs_rx_pick_list').html(
        (skip !== 'g' && (!q || '全局正则'.includes(q)) ? row('g', '全局正则') : '')
        + group('p', '预设正则', pk.o.presets, pk.o.curP)
        + group('c', '角色正则', pk.o.chars, pk.o.curC));
}

function rxPickTap(item) {
    const g = item.dataset.g;
    if (g) {
        flip(rx.unfold, g);
        return rxRenderPick();
    }
    const v = item.dataset.v;
    const mode = rx.pick?.mode;
    rxClosePick();
    if (mode === 'scope') rxChangeScope(v);
    else if (mode === 'move') rxMoveTo(v);
    else if (mode === 'bmove') rxMoveSel(v);
}

const rxScopeName = scope => scope === 'g' ? '全局正则' : scope.startsWith('p:') ? `预设「${scope.slice(2)}」` : `角色「${ctx().characters.find(x => x.avatar === scope.slice(2))?.name ?? scope.slice(2)}」`;

async function rxLoad(scope) {
    if (scope !== 'g') await fullChar(ctx().characters.find(x => x.avatar === scope.slice(2)));
    const list = structuredClone(await rxStore(scope));
    Object.assign(rx, { scope, list, saved: JSON.stringify(list), undo: [], redo: [], dirty: false });
    rx.sel.clear();
}

function rxRegex(str) {
    const m = String(str).match(/^\/([\s\S]+)\/([dgimsuvy]*)$/);
    try { return m ? new RegExp(m[1], m[2]) : new RegExp(str); } catch { return null; }
}

const FMT_EQ = { '<': '(?:\\\\?<|&lt;|＜)\\s*', '>': '\\s*(?:>|&gt;|＞)', '/': '\\s*[/／]\\s*', '(': '[(（]', ')': '[)）]', ':': '[:：]', '[': '[\\[［]', ']': '[\\]］]', '|': '[|｜]', ',': '[,，]' };

function fmtAnchors(src) {
    const m = String(src || '').match(/^\/([\s\S]+)\/([dgimsuvy]*)$/);
    const p = m ? m[1] : String(src || '');
    const out = new Set();
    let cur = '';
    const flush = () => {
        if (cur.trim().length >= 2 && /[<>【】「」『』[\]{}]/.test(cur)) out.add(cur.trim());
        cur = '';
    };
    for (let i = 0; i < p.length; i++) {
        const ch = p[i];
        if (ch === '\\') {
            const nx = p[++i] ?? '';
            if (/[dDwWsSbBnrtfv0-9kpPuxc]/.test(nx)) flush();
            else cur += nx;
        } else if (ch === '[') {
            flush();
            for (i++; i < p.length && p[i] !== ']'; i++) if (p[i] === '\\') i++;
        } else if ('*+?{'.includes(ch)) {
            cur = cur.slice(0, -1);
            flush();
            if (ch === '{') while (i < p.length && p[i] !== '}') i++;
        } else if ('()|^$.'.includes(ch)) {
            flush();
            if (ch === '(' && p[i + 1] === '?') {
                i++;
                if (p[i + 1] === '<' && /[=!]/.test(p[i + 2] ?? '')) i += 2;
                else if (p[i + 1] === '<') while (i < p.length && p[i] !== '>') i++;
                else i++;
            }
        } else cur += ch;
    }
    flush();
    return [...out];
}

const fmtWide = ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0);
const fmtChar = ch => /[a-z]/i.test(ch) ? `[${ch.toLowerCase()}${ch.toUpperCase()}${fmtWide(ch.toLowerCase())}${fmtWide(ch.toUpperCase())}]`
    : /[0-9_=\-]/.test(ch) ? `[${ch === '-' ? '\\-' : ch}${fmtWide(ch)}]` : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function fmtFuzzy(anchor) {
    const body = [...anchor].map(ch => FMT_EQ[ch] ?? fmtChar(ch)).join('');
    try { return new RegExp(body, 'g'); } catch { return null; }
}

const FMT_L = '<【「『[{';
const FMT_R = '>】」』]}';

function fmtLoose(anchor) {
    const L = FMT_L.includes(anchor[0]) ? anchor[0] : '';
    const R = FMT_R.includes(anchor.at(-1)) ? anchor.at(-1) : '';
    const core = anchor.slice(L ? 1 : 0, R ? -1 : undefined);
    if (!core.trim() || (!L && !R)) return [];
    const piece = t => [...t].map(ch => FMT_EQ[ch] && ch !== '<' && ch !== '>' ? FMT_EQ[ch] : fmtChar(ch)).join('');
    const out = [];
    const make = src => {
        try { out.push(new RegExp(src, 'gm')); } catch { }
    };
    if (L) make(`(?<=^[ \\t]*)${piece(core)}${R ? '\\s*' + (FMT_EQ[R] || piece(R)) : ''}`);
    if (R) make(`${L ? (FMT_EQ[L] || piece(L)) : ''}${piece(core)}(?![\\s]*[${R === ']' ? '\\]' : R}${R === '>' ? '＞' : ''}])(?=\\s|$|[<【「『\\[{])`);
    return out;
}

const FMT_WIDE_SYM = { '|': '｜', ':': '：', ',': '，', ';': '；', '(': '（', ')': '）', '[': '［', ']': '］', '!': '！', '?': '？', '=': '＝', '-': '－', '~': '～', '/': '／', '"': '＂', '#': '＃', '+': '＋', '*': '＊', '&': '＆', '%': '％', '@': '＠' };

function fmtSyms(src) {
    const m = String(src || '').match(/^\/([\s\S]+)\/([dgimsuvy]*)$/);
    const p = m ? m[1] : String(src || '');
    const out = new Set();
    for (let i = 0; i < p.length; i++) {
        let ch = p[i];
        if (ch === '\\') ch = p[++i] ?? '';
        else if (ch === '[') {
            for (i++; i < p.length && p[i] !== ']'; i++) {
                const c2 = p[i] === '\\' ? p[++i] : p[i];
                if (FMT_WIDE_SYM[c2]) out.add(c2);
            }
            continue;
        } else if ('|()?*+.^$'.includes(ch)) continue;
        if (FMT_WIDE_SYM[ch]) out.add(ch);
    }
    return [...out];
}

function fmtInside(t, anchors, syms) {
    if (!syms.length) return t;
    const pairs = anchors.filter(a => a.length >= 4 && FMT_L.includes(a[0]) && a[1] === '/').map(close => [close[0] + close.slice(2), close]);
    const wide = new RegExp(`[${syms.map(x => FMT_WIDE_SYM[x]).join('')}]`, 'g');
    const back = Object.fromEntries(syms.map(x => [FMT_WIDE_SYM[x], x]));
    const fix = part => part.replace(wide, ch => back[ch]).replace(/[Ａ-Ｚａ-ｚ０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    if (!pairs.length) return t;
    for (const [open, close] of pairs) {
        let pos = 0;
        let out = '';
        while (true) {
            const a = t.indexOf(open, pos);
            const b = a < 0 ? -1 : t.indexOf(close, a + open.length);
            if (a < 0 || b < 0) break;
            out += t.slice(pos, a + open.length) + fix(t.slice(a + open.length, b));
            pos = b;
        }
        t = out + t.slice(pos);
    }
    return t;
}

function fmtPairs(t, anchors) {
    for (const close of anchors) {
        if (close.length < 4 || !FMT_L.includes(close[0]) || close[1] !== '/') continue;
        const open = close[0] + close.slice(2);
        if (!t.includes(open)) continue;
        let depth = 0;
        let out = '';
        let pos = 0;
        const re = new RegExp(`${open.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|${close.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g');
        for (const m of t.matchAll(re)) {
            let tok = m[0];
            if (tok === open && depth > 0) {
                tok = close;
                depth = 0;
            } else depth = tok === open ? 1 : 0;
            out += t.slice(pos, m.index) + tok;
            pos = m.index + m[0].length;
        }
        t = out + t.slice(pos);
        if (depth > 0) t = t.replace(/\s*$/, '') + '\n' + close;
    }
    return t;
}

function fmtScripts() {
    const c = ctx();
    const es = c.extensionSettings || {};
    const ch = currentChar();
    let list = null;
    try { list = fmtEngine?.getRegexScripts?.({ allowedOnly: true }) || null; } catch { }
    if (!Array.isArray(list)) {
        list = [...(Array.isArray(es.regex) ? es.regex : [])];
        if (ch && (es.character_allowed_regex || []).includes(ch.avatar)) list.push(...(ch.data?.extensions?.regex_scripts || []));
    }
    return list.filter(x => x && !x.disabled && x.findRegex && (x.placement || []).includes(2) && !x.promptOnly);
}

function fmtRe(script) {
    let src = script.findRegex;
    if (Number(script.substituteRegex) > 0) {
        try { src = String(ctx().substituteParams?.(src) ?? src); } catch { }
    }
    return rxRegex(src);
}

function fmtHits(re, text) {
    re.lastIndex = 0;
    const ok = re.test(text);
    re.lastIndex = 0;
    return ok;
}

const FMT_HTML = new Set('div span code pre table tbody thead tr td th ul ol li p a b i u s em strong style script details summary font center small big sub sup ruby rt rp br hr img video audio source svg path button input label section header footer main aside nav figure blockquote h1 h2 h3 h4 h5 h6'.split(' '));

function fmtTagNames(scripts) {
    const names = new Set();
    for (const sc of scripts) {
        for (const m of String(sc.findRegex || '').matchAll(/<\\?\/([^\s<>\\/()[\]{}|*+?.^$]{1,30})>/g)) names.add(m[1]);
    }
    return [...names].filter(n => !FMT_HTML.has(n.toLowerCase()));
}

function fmtNear(a, b) {
    if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function fmtMask(text, name) {
    const blank = m => ' '.repeat(m.length);
    let out = text.replace(/```[\s\S]*?```/g, blank);
    if (!/^think(ing)?$/i.test(name)) out = out.replace(/<(think|thinking)>[\s\S]*?<\/\1>/gi, blank).replace(/^[\s\S]*<\/think(ing)?>/i, blank);
    return out;
}

function fmtSpell(text, names) {
    const byLow = new Map(names.map(n => [n.toLowerCase(), n]));
    const mask = fmtMask(text, '');
    return text.replace(/[<＜][ \t]*([/\\／]?)[ \t]*([^\s<>＜＞/\\／="']{1,30})[ \t]*([/／]?)[ \t]*[>＞]/g, (all, pre, raw, post, at) => {
        if (mask[at] === ' ') return all;
        const low = raw.replace(/[Ａ-Ｚａ-ｚ０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).toLowerCase();
        const name = byLow.get(low) ?? (FMT_HTML.has(low) ? null : names.find(n => fmtNear(low, n.toLowerCase())));
        if (!name) return all;
        const close = !!pre || (!!post && text.slice(0, at).includes(`<${name}>`));
        if (post && !close) return all;
        return `<${close ? '/' : ''}${name}>`;
    });
}

function fmtBalance(text, names) {
    let out = text;
    const esc = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const any = names.map(esc).join('|');
    for (const name of names) {
        const open = `<${name}>`;
        const close = `</${name}>`;
        const mask = fmtMask(out, name);
        const marks = [...mask.matchAll(new RegExp(`<(/?)${esc(name)}>`, 'g'))];
        if (!marks.length) continue;
        const edits = [];
        const closeAt = from => {
            const next = new RegExp(`<(?!${esc(name)}>)(?:${any})>`, 'g');
            next.lastIndex = from;
            const hit = next.exec(mask);
            const end = hit ? hit.index : out.length;
            const at = from + out.slice(from, end).trimEnd().length;
            edits.push([at, 0, `\n${close}`]);
        };
        let opened = -1;
        let last = 0;
        for (const m of marks) {
            const end = m.index + m[0].length;
            if (!m[1]) {
                if (opened >= 0) {
                    const between = mask.slice(opened, m.index);
                    if (marks.filter(x => x.index >= m.index && x[1]).length) edits.push([opened + out.slice(opened, m.index).trimEnd().length, 0, `\n${close}`]);
                    else if (between.trim()) {
                        edits.push([m.index, m[0].length, close]);
                        opened = -1;
                        last = end;
                        continue;
                    }
                }
                opened = end;
            } else if (opened >= 0) {
                opened = -1;
                last = end;
            } else {
                let from = last;
                for (const x of mask.slice(0, m.index).matchAll(new RegExp(`</(?:${any}|think|thinking)>`, 'g'))) from = Math.max(from, x.index + x[0].length);
                const at = from + (out.slice(from, m.index).length - out.slice(from, m.index).trimStart().length);
                edits.push([at, 0, `${open}\n`]);
                last = end;
            }
        }
        if (opened >= 0) closeAt(opened);
        for (const [at, len, str] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, at) + str + out.slice(at + len);
    }
    return out;
}

function fmtTags(text, scripts) {
    const names = fmtTagNames(scripts);
    return names.length ? fmtBalance(fmtSpell(text, names), names) : text;
}

function fmtFix(text, scripts = fmtScripts()) {
    let out = text;
    const fixed = [];
    for (const sc of scripts) {
        const re = fmtRe(sc);
        if (!re || fmtHits(re, out)) continue;
        const anchors = fmtAnchors(sc.findRegex);
        if (!anchors.length) continue;
        let t = out;
        for (const a of anchors) {
            const fz = fmtFuzzy(a);
            if (fz) t = t.replace(fz, a);
        }
        if (!fmtHits(re, t)) t = t.replace(/```[\w-]*\n?([\s\S]*?)```/g, (all, inner) => anchors.some(a => inner.includes(a)) ? inner : all);
        if (!fmtHits(re, t)) {
            for (const a of anchors) for (const lo of fmtLoose(a)) t = t.replace(lo, a);
        }
        if (!fmtHits(re, t)) t = fmtPairs(t, anchors);
        if (!fmtHits(re, t)) t = fmtInside(t, anchors, fmtSyms(sc.findRegex));
        if (t !== out && fmtHits(re, t)) {
            out = t;
            fixed.push(sc);
        }
    }
    return { text: out, fixed };
}

let fmtEngine;

async function fmtEngineLoad() {
    if (fmtEngine === undefined) {
        try { fmtEngine = await import('/scripts/extensions/regex/engine.js'); } catch { fmtEngine = null; }
    }
    return fmtEngine;
}

async function fmtApplyScripts(text, scripts) {
    await fmtEngineLoad();
    let out = text;
    for (const sc of scripts.filter(x => !x.markdownOnly)) {
        try { out = fmtEngine?.runRegexScript ? fmtEngine.runRegexScript(sc, out) : rxRun(sc, out) ?? out; } catch { }
    }
    return out;
}

async function fmtFixFloor(id) {
    await fmtEngineLoad();
    const c = ctx();
    const m = c.chat[id];
    if (!m || m.is_user || m.is_system || typeof m.mes !== 'string') return null;
    const scripts = fmtScripts();
    const tagged = fmtTags(m.mes, scripts);
    const { text, fixed } = fmtFix(tagged, scripts);
    if (text === m.mes) return null;
    const run = scripts.filter(sc => {
        const re = fmtRe(sc);
        return fixed.includes(sc) || (re && !fmtHits(re, m.mes) && fmtHits(re, text));
    });
    return { id, m, before: m.mes, after: await fmtApplyScripts(text, run), names: run.length ? run.map(x => x.scriptName || '未命名') : ['标签'] };
}

async function fmtAuto() {
    if (!settings().fmtFix) return;
    const c = ctx();
    const id = c.chat.length - 1;
    const r = await fmtFixFloor(id);
    if (!r || !await writeInlineFloor(r.id, r.m, r.before, r.after)) return;
    toastr.info(`第 ${id} 楼格式对上了「${r.names.join('」「')}」，点这里撤回`, '', {
        timeOut: 8000,
        onclick: async () => {
            if (await writeInlineFloor(r.id, r.m, r.after, r.before)) toastr.info('已撤回');
        },
    });
}

async function fmtScanChat() {
    const c = ctx();
    const hits = [];
    for (let i = 0; i < c.chat.length; i++) {
        const r = await fmtFixFloor(i);
        if (r) hits.push(r);
    }
    if (!hits.length) return toastr.info('没有找到能修的格式：已启用的正则在每楼都对得上，或者差得太多认不出来');
    const names = [...new Set(hits.flatMap(r => r.names))];
    if (!await askConfirm(`有 ${hits.length} 楼的格式和正则「${names.join('」「')}」差一点对不上（比如标签拼错、少了开头或结尾标签、全角括号、被代码块包住）。要修好这些楼吗？修完可以撤回。`)) return;
    for (const r of hits) setFloorText(r.id, r.after);
    try {
        if (await c.saveChat() === false) throw new Error('聊天保存失败');
    } catch (error) {
        for (const r of hits) if (c.chat[r.id] === r.m) setFloorText(r.id, r.before);
        console.error('[重生成拼接] 格式修复失败', error);
        return toastr.error('保存失败，没有改动');
    }
    toastr.success(`修好了 ${hits.length} 楼，点这里撤回`, '', {
        timeOut: 10000,
        onclick: async () => {
            const live = ctx();
            for (const r of hits) if (live.chat[r.id] === r.m && r.m.mes === r.after) setFloorText(r.id, r.before);
            if (await live.saveChat() !== false) toastr.info('已撤回');
        },
    });
}

function rxRun(script, text) {
    const re = rxRegex(script.findRegex);
    if (!re || !script.findRegex) return null;
    const trim = v => (script.trimStrings || []).reduce((a, t) => t ? a.split(t).join('') : a, String(v ?? ''));
    return text.replace(re, (...args) => {
        const groups = [];
        for (let i = 1; i < args.length && typeof args[i] !== 'number'; i++) groups.push(args[i]);
        return String(script.replaceString ?? '').replace(/\{\{match\}\}|\$&|\$(\d+)/gi, (_, n) => trim(n === undefined ? args[0] : groups[n - 1]));
    });
}

async function rxFillScope() {
    const t = rx.scope === 'g' ? 'g' : rx.scope[0];
    $('#rs_panel .rs_rx_tabs span').each(function () { $(this).toggleClass('rs_on', this.dataset.t === t); });
    $('#rs_panel .rs_rx_namebar').toggleClass('rs_on', t !== 'g');
    if (t === 'g') return;
    const o = await rxScopes();
    const list = t === 'p' ? o.presets : o.chars;
    $('#rs_panel .rs_rx_scope').text(nameLabels(list, t === 'p' ? o.curP : o.curC).get(rx.scope) || rxScopeName(rx.scope));
}

async function rxSetType(t) {
    if (t === 'g') return rxChangeScope('g');
    if (rx.scope.startsWith(t + ':')) return;
    const o = await rxScopes();
    const list = t === 'p' ? o.presets : o.chars;
    const cur = t === 'p' ? o.curP : o.curC;
    const v = [cur, rx.last[t]].find(x => x && list.some(y => y.id === x)) || list[0]?.id;
    if (!v) return toastr.info(t === 'p' ? '没有预设' : '还没有角色卡');
    await rxChangeScope(v);
}

function rxRowHtml(s) {
    const places = RX_PLACES.filter(([v]) => (s.placement || []).includes(v)).map(([, t]) => t);
    const flags = RX_FLAGS.slice(0, 2).filter(([k]) => s[k]).map(([, t]) => t);
    const tags = [...places, ...flags].map(t => `<span class="rs_pz_cat_tag">${escapeHtml(t)}</span>`).join('');
    const bad = s.findRegex && !rxRegex(s.findRegex) ? '<span class="rs_pz_tag rs_pz_diff">表达式有误</span>' : '';
    const sel = rx.sel.has(s.id);
    return `<div class="rs_pz_row${s.disabled ? ' rs_pz_off' : ''}${sel ? ' rs_pz_sel' : ''}" data-k="${escapeHtml(s.id)}"><span class="rs_cb_hit"><span class="rs_cb"></span></span><span class="rs_drag fa-solid fa-grip-lines" title="按住拖动排序"></span><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(s.scriptName || '（无名）')}</span>${bad}${tags}</div><div class="rs_pz_pv rs_rx_pv">${escapeHtml(s.findRegex || '（没写表达式）')}</div></div><span class="rs_icon rs_rx_toggle fa-solid ${s.disabled ? 'fa-toggle-off' : 'fa-toggle-on'}" title="启用或关闭"></span></div>`;
}

function rxRows() {
    const q = String($('#rs_panel .rs_rx_q').val() || '').trim().toLowerCase();
    return rx.list.filter(s => !q || String(s.scriptName).toLowerCase().includes(q) || String(s.findRegex).toLowerCase().includes(q));
}

function rxRenderAct() {
    const ids = new Set(rx.list.map(x => x.id));
    rx.sel.forEach(id => { if (!ids.has(id)) rx.sel.delete(id); });
    const n = rx.sel.size;
    $('#rs_panel .rs_rx_act').toggleClass('rs_on', n > 0);
    $('#rs_panel .rs_rx_count').text(`已选 ${n}`);
}

function rxToggleSel(id) {
    flip(rx.sel, id);
    $(`#rs_panel .rs_rx_list .rs_pz_row[data-k="${CSS.escape(id)}"]`).toggleClass('rs_pz_sel', rx.sel.has(id));
    rxRenderAct();
}

function rxSelectAll() {
    const rows = rxRows();
    const all = rows.length && rows.every(s => rx.sel.has(s.id));
    rows.forEach(s => (all ? rx.sel.delete(s.id) : rx.sel.add(s.id)));
    rxRender();
}

async function rxDeleteSel() {
    const n = rx.sel.size;
    if (!n || !(await askConfirm(`删掉选中的 ${n} 条正则？保存前可以撤回`))) return;
    rxPush();
    rx.list = rx.list.filter(x => !rx.sel.has(x.id));
    rx.sel.clear();
    rxChanged();
}

function rxRender() {
    const rows = rxRows();
    $('#rs_panel .rs_rx_list').html(rows.length ? rows.map(rxRowHtml).join('')
        : `<div class="rs_empty">${rx.list.length ? '没有符合的正则' : '这里还没有正则，可以点 ＋ 新建，或者点文件图标导入 json'}</div>`);
    $('#rs_panel .rs_rx_undo').toggleClass('rs_off', !rx.undo.length);
    $('#rs_panel .rs_rx_redo').toggleClass('rs_off', !rx.redo.length);
    $('#rs_panel .rs_rx_save').toggleClass('rs_off', !rx.dirty).text(rx.dirty ? '保存' : '已保存');
    rxRenderAct();
}

function rxPush() {
    rx.undo.push(structuredClone(rx.list));
    if (rx.undo.length > RX_UNDO) rx.undo.shift();
    rx.redo = [];
}

function rxChanged() {
    rx.dirty = true;
    rxRender();
}

function rxStep(back) {
    const s = (back ? rx.undo : rx.redo).pop();
    if (!s) return;
    (back ? rx.redo : rx.undo).push(structuredClone(rx.list));
    rx.list = s;
    rxChanged();
}

function rxToggle(id) {
    const s = rx.list.find(x => x.id === id);
    if (!s) return;
    rxPush();
    s.disabled = !s.disabled;
    rxChanged();
}

function rxMove(id, toId, after) {
    const i = rx.list.findIndex(x => x.id === id);
    if (i < 0 || !rx.list.some(x => x.id === toId)) return;
    const next = [...rx.list];
    const [s] = next.splice(i, 1);
    next.splice(next.findIndex(x => x.id === toId) + (after ? 1 : 0), 0, s);
    if (next[i] === s) return;
    rxPush();
    rx.list = next;
    rxChanged();
}

async function rxImport(files) {
    const add = [];
    for (const f of files) {
        try {
            const data = JSON.parse(await f.text());
            const arr = Array.isArray(data) ? data : Array.isArray(data?.regex_scripts) ? data.regex_scripts : [data];
            arr.filter(x => x && typeof x.findRegex === 'string').forEach(x => add.push({ ...rxBlank(), ...structuredClone(x), id: pzUid() }));
        } catch {
            toastr.warning(`「${f.name}」不是正则 json`);
        }
    }
    if (!add.length) return toastr.info('没有读到正则');
    rxPush();
    rx.list.push(...add);
    rxChanged();
    toastr.success(`导入 ${add.length} 条，记得点保存`);
}

async function rxChangeScope(scope) {
    if (scope === rx.scope || (rx.dirty && !(await askConfirm('正则还有改动没保存，切换会丢掉，继续吗？')))) return;
    if (scope !== 'g') rx.last[scope[0]] = scope;
    await rxLoad(scope);
    rxFillScope();
    rxRender();
}

async function rxWrite(scope, list) {
    const c = ctx();
    const merge = cur => {
        const old = new Map(cur.map(x => [x.id, x]));
        return structuredClone(list).map(x => old.has(x.id) ? Object.assign(old.get(x.id), x) : x);
    };
    if (scope === 'g') {
        if (!Array.isArray(c.extensionSettings.regex)) c.extensionSettings.regex = [];
        const arr = c.extensionSettings.regex;
        arr.splice(0, arr.length, ...merge(arr));
        c.saveSettingsDebounced();
        return true;
    }
    if (scope.startsWith('p:')) return rxPresetWrite(scope.slice(2), merge(await rxStore(scope)));
    const avatar = scope.slice(2);
    const chid = c.characters.findIndex(x => x.avatar === avatar);
    if (chid < 0) {
        toastr.error('找不到这个角色');
        return false;
    }
    const ch = await fullChar(c.characters[chid]);
    if (!ch || ch.shallow || c.characters[chid]?.avatar !== avatar) return false;
    const next = merge(ch.data?.extensions?.regex_scripts || []);
    if (typeof c.writeExtensionField === 'function') {
        if (await c.writeExtensionField(chid, 'regex_scripts', next) === false) return false;
    }
    else {
        if (!(await postCharUpdate({ avatar, data: { extensions: { regex_scripts: next } } }))) return false;
        ch.data = ch.data || {};
        ch.data.extensions = { ...(ch.data.extensions || {}), regex_scripts: next };
    }
    const ext = c.extensionSettings;
    if (next.length) {
        if (!Array.isArray(ext.character_allowed_regex)) ext.character_allowed_regex = [];
        if (!ext.character_allowed_regex.includes(avatar)) {
            ext.character_allowed_regex.push(avatar);
            c.saveSettingsDebounced();
        }
    }
    return true;
}

async function rxPresetWrite(name, list) {
    const c = ctx();
    const pm = await pzPM();
    const st = pm && pzStored(pm, name);
    if (!st) {
        toastr.error('找不到这个预设');
        return false;
    }
    const preset = structuredClone(st.preset);
    preset.extensions = { ...(preset.extensions || {}), regex_scripts: list };
    if (!(await presetSave(pm, name, preset))) return false;
    if (name === pm.getSelectedPresetName()) {
        const live = await pzLive(pm);
        if (live) live.extensions = { ...(live.extensions || {}), regex_scripts: list };
    }
    const ext = c.extensionSettings;
    if (list.length) {
        ext.preset_allowed_regex = ext.preset_allowed_regex || {};
        const arr = ext.preset_allowed_regex.openai = ext.preset_allowed_regex.openai || [];
        if (!arr.includes(name)) arr.push(name);
    }
    c.saveSettingsDebounced();
    return true;
}

async function rxMoveMany(items, scope) {
    if (!scope || !items.length) return false;
    const label = items.length === 1 ? `「${items[0].scriptName}」` : `选中的 ${items.length} 条正则`;
    if (!(await askConfirm(`把${label}移到${rxScopeName(scope)}？`))) return false;
    const dest = structuredClone(await rxStore(scope));
    const moved = items.map(x => {
        const c = structuredClone(x);
        if (dest.some(d => d.id === c.id)) c.id = pzUid();
        return c;
    });
    if (!(await rxWrite(scope, [...dest, ...moved]))) return false;
    const ids = new Set(items.map(x => x.id));
    const stored = await rxStore(rx.scope);
    if (stored.some(x => ids.has(x.id))) await rxWrite(rx.scope, structuredClone(stored).filter(x => !ids.has(x.id)));
    rx.list = rx.list.filter(x => !ids.has(x.id));
    ids.forEach(id => rx.sel.delete(id));
    rxRender();
    await rxRefreshChat();
    toastr.success(`已移到${rxScopeName(scope)}`);
    return true;
}

async function rxMoveTo(scope) {
    const ed = rx.ed;
    if (!ed || !scope) return;
    const s = rxEdValues();
    if (!String(s.scriptName).trim()) return toastr.warning('给正则起个名字');
    if (await rxMoveMany([s], scope)) rxCloseEd();
}

async function rxMoveSel(scope) {
    const items = rx.list.filter(x => rx.sel.has(x.id));
    await rxMoveMany(items, scope);
}

async function rxRefreshChat() {
    const c = ctx();
    try { if (c.getCurrentChatId?.()) await c.reloadCurrentChat?.(); } catch { }
}

async function rxSave() {
    if (!rx.dirty || rx.saving) return;
    const scope = rx.scope;
    const submitted = structuredClone(rx.list);
    const saved = rx.saved;
    rx.saving = true;
    const $btn = $('#rs_panel .rs_rx_save').addClass('rs_off');
    try {
        const before = structuredClone(await rxStore(scope));
        if (JSON.stringify(before) !== saved) return toastr.warning('正则已在别处改动，重新打开后再保存');
        const kept = new Set(submitted.map(x => x.id));
        const removed = before.flatMap((item, index) => kept.has(item.id) ? [] : [{
            type: 'rx', label: String(item.scriptName || '（无名）'), sub: rxScopeName(scope), data: { scope, item, index },
        }]);
        if (removed.length && !await binAdd(removed)) return toastr.error('回收站备份失败，原正则已保留');
        if (JSON.stringify(await rxStore(scope)) !== saved) return toastr.warning('备份期间正则已改变，没有覆盖');
        if (!await rxWrite(scope, submitted)) return;
        const written = JSON.stringify(await rxStore(scope));
        if (state.target?.kind === 'regex' && rx.scope === scope && rx.saved === saved) {
            rx.saved = written;
            rx.dirty = JSON.stringify(rx.list) !== JSON.stringify(submitted);
            rxRender();
        }
        await rxRefreshChat();
        toastr.success('正则已保存，点这里撤回', '', {
            onclick: async () => {
                if (JSON.stringify(await rxStore(scope)) !== written) return toastr.warning('正则已再次修改，无法直接撤回');
                if (!await rxWrite(scope, before)) return;
                if (state.target?.kind === 'regex' && rx.scope === scope && !rx.dirty) {
                    await rxLoad(scope);
                    rxRender();
                }
                await rxRefreshChat();
                toastr.info('已撤回');
            },
        });
    } catch (error) {
        console.error('[重生成拼接] 保存正则失败', error);
        toastr.error('保存正则失败');
    } finally {
        rx.saving = false;
        $btn.removeClass('rs_off');
    }
}

function rxOpenEd(id) {
    const s = id ? rx.list.find(x => x.id === id) : rxBlank();
    if (!s) return;
    rx.ed = { id: id || null, item: structuredClone(s) };
    const chip = (k, v, t, on) => `<span class="rs_chip${on ? ' rs_on' : ''}" data-${k}="${v}">${t}</span>`;
    const at = id ? rx.list.findIndex(x => x.id === id) : -1;
    $('#rs_panel .rs_rx_ed').html(`
<div class="rs_bar"><div class="rs_bar_title">${id ? '编辑正则' : '新建正则'}${at >= 0 ? `<span class="rs_pz_ed_pos">第 ${at + 1} / ${rx.list.length} 条</span>` : ''}</div><div class="rs_icon rs_rx_ed_act fa-solid fa-xmark" data-a="close" title="关闭"></div></div>
<div class="rs_rx_form">
  <input type="text" class="rs_rx_f rs_pz_ed_name" data-f="scriptName" placeholder="名称">
  <div class="rs_rx_lb">查找</div>
  ${quickInsert('[data-f="findRegex"]', [String.raw`\s`, String.raw`[\s\S]*?`, '(.*?)', '(?:)', '^', '$'])}<textarea class="rs_rx_f rs_rx_code" data-f="findRegex" rows="2" spellcheck="false" placeholder="/表达式/标志，比如 /<think>[\\s\\S]*?<\\/think>/g"></textarea>
  <div class="rs_rx_err"></div>
  <div class="rs_rx_rep">
    <div class="rs_rx_lb rs_rx_lbrow"><span>替换为</span><span class="rs_bar_spacer"></span>
      <span class="rs_icon rs_rx_tool fa-solid fa-rotate-left rs_off" data-t="undo" title="撤回"></span>
      <span class="rs_chip rs_rx_tool" data-t="find"><i class="fa-solid fa-magnifying-glass"></i></span>
      <span class="rs_chip rs_rx_tool" data-t="img">图片<span class="rs_rx_n"></span></span>
      <span class="rs_chip rs_rx_tool" data-t="color">颜色<span class="rs_rx_n"></span></span>
      <span class="rs_icon rs_rx_tool fa-solid fa-expand" data-t="full" title="放大"></span>
    </div>
    <div class="rs_rx_tbox"></div>
    <div class="rs_rx_repwrap"><div class="rs_rx_hl rs_rx_code"></div><textarea class="rs_rx_f rs_rx_code rs_rx_reptext" data-f="replaceString" rows="3" spellcheck="false" placeholder="留空就是删掉；{{match}} 或 $1 引用匹配内容"></textarea></div>
  </div>
  <div class="rs_rx_lb">修剪掉</div>
  <textarea class="rs_rx_f rs_rx_code" data-f="trimStrings" rows="2" spellcheck="false" placeholder="一行一个，替换前从匹配内容里去掉"></textarea>
  <div class="rs_rx_lb">作用于</div>
  <div class="rs_chips">${RX_PLACES.map(([v, t]) => chip('p', v, t, (s.placement || []).includes(v))).join('')}</div>
  <div class="rs_rx_lb">选项</div>
  <div class="rs_chips">${RX_FLAGS.map(([k, t]) => chip('o', k, t, !!s[k])).join('')}</div>
  <div class="rs_rx_line">
    <select class="rs_rx_f text_pole" data-f="substituteRegex">${RX_MACRO.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
    <span>深度</span><input type="number" class="rs_rx_f" data-f="minDepth" placeholder="最小" min="-1"><span>~</span><input type="number" class="rs_rx_f" data-f="maxDepth" placeholder="最大" min="0">
  </div>
  <div class="rs_rx_lb rs_rx_lbrow"><span>试一试</span><span class="rs_bar_spacer"></span><span class="rs_chip rs_rx_usemes">用最新一楼</span><span class="rs_rx_tabs rs_rx_view"><span data-v="html">效果</span><span data-v="text">文本</span></span></div>
  <textarea class="rs_rx_test" rows="3" spellcheck="false" placeholder="贴一段文字看看替换效果"></textarea>
  <div class="rs_rx_out"></div>
</div>
<div class="rs_pz_ed_foot">
  ${id ? '<div class="rs_icon rs_rx_ed_act fa-solid fa-trash-can" data-a="del" title="删除"></div><div class="rs_icon rs_rx_ed_act fa-solid fa-clone" data-a="dup" title="复制一份"></div>' : ''}
  <span class="rs_pz_card_btn rs_rx_move">移到…</span>
  <div class="rs_bar_spacer"></div>
  <div class="menu_button rs_rx_ed_act rs_pz_ed_ok" data-a="ok">${id ? '确定' : '添加'}</div>
</div>`);
    $('#rs_panel .rs_rx_f').each(function () {
        const f = this.dataset.f;
        const v = s[f];
        this.value = f === 'trimStrings' ? (v || []).join('\n') : f === 'substituteRegex' ? String(Number(v) || 0) : v ?? '';
    });
    $('#rs_panel .rs_rx').addClass('rs_rx_editing');
    Object.assign(rt, { tool: null, full: false, undo: [], fi: 0, imgs: [], cols: [], host: $('#rs_panel .rs_rx_rep')[0], fullEl: $('#rs_panel .rs_rx_ed')[0], onChange: rxTest });
    $('#rs_panel .rs_rx_ed').removeClass('rs_rx_full');
    rxTest();
    rtRefresh();
}

const rt = { tool: null, full: false, undo: [], fi: 0, imgs: [], cols: [], host: null, fullEl: null, onChange: null };
const RT_IMG = /data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}|https?:\/\/[^\s"'`<>()\\]+/g;
const RT_COLOR = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(?:rgba?|hsla?)\([^()]*\)/g;
const rtTa = () => rt.host?.querySelector('.rs_rx_reptext') || null;
const rt$ = sel => $(rt.host).find(sel);

function rtImgHits(text) {
    const out = [];
    for (const m of text.matchAll(RT_IMG)) {
        const u = m[0].replace(/[.,;:!?]+$/, '');
        if (u.startsWith('data:image/')) {
            out.push({ s: u, i: m.index });
            continue;
        }
        const before = text.slice(Math.max(0, m.index - 12), m.index);
        if (/\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)(?:[?#]|$)/i.test(u) || /(?:url\(\s*["']?|src\s*=\s*["']?)$/i.test(before)) out.push({ s: u, i: m.index });
    }
    return out;
}

const rtColorHits = text => [...text.matchAll(RT_COLOR)].map(m => ({ s: m[0], i: m.index }));

function rtGroup(hits) {
    const map = new Map();
    hits.forEach((h, n) => {
        if (!map.has(h.s)) map.set(h.s, []);
        map.get(h.s).push(n);
    });
    return [...map].map(([s, ords]) => ({ s, ords }));
}

function rtSwap(text, hits, ords, to) {
    const set = new Set(ords);
    let out = '';
    let last = 0;
    hits.forEach((h, n) => {
        if (!set.has(n)) return;
        out += text.slice(last, h.i) + to;
        last = h.i + h.s.length;
    });
    return out + text.slice(last);
}

function rtSet(v, noUndo) {
    const ta = rtTa();
    if (!ta || ta.value === v) return;
    if (!noUndo) rt.undo.push(ta.value);
    if (rt.undo.length > 50) rt.undo.shift();
    ta.value = v;
    rt.onChange?.();
    rtRefresh();
}

let rtCanvas = null;

function rtParse(str) {
    rtCanvas = rtCanvas || document.createElement('canvas').getContext('2d');
    const probe = seed => {
        rtCanvas.fillStyle = seed;
        rtCanvas.fillStyle = str;
        return String(rtCanvas.fillStyle);
    };
    const n = probe('#000000');
    if (n !== probe('#ffffff')) return null;
    if (n.startsWith('#')) return { r: parseInt(n.slice(1, 3), 16), g: parseInt(n.slice(3, 5), 16), b: parseInt(n.slice(5, 7), 16), a: 1 };
    const v = n.match(/[\d.]+/g)?.map(Number) || [];
    return { r: v[0] || 0, g: v[1] || 0, b: v[2] || 0, a: v[3] ?? 1 };
}

const rtHex = n => Math.round(n).toString(16).padStart(2, '0');

function rtFormat(kind, c) {
    if (kind === 'hex') return `#${rtHex(c.r)}${rtHex(c.g)}${rtHex(c.b)}${c.a < 1 ? rtHex(c.a * 255) : ''}`;
    return c.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${+c.a.toFixed(2)})` : `rgb(${c.r}, ${c.g}, ${c.b})`;
}

function rtRefresh() {
    const ta = rtTa();
    if (!ta) return;
    const text = ta.value;
    rt.imgs = rtGroup(rtImgHits(text));
    rt.cols = rtGroup(rtColorHits(text)).map(x => ({ ...x, c: rtParse(x.s) })).filter(x => x.c);
    const $row = rt$('.rs_rx_lbrow');
    $row.find('[data-t="img"] .rs_rx_n').text(rt.imgs.length ? ` ${rt.imgs.length}` : '');
    $row.find('[data-t="color"] .rs_rx_n').text(rt.cols.length ? ` ${rt.cols.length}` : '');
    $row.find('[data-t="undo"]').toggleClass('rs_off', !rt.undo.length);
    $row.find('[data-t="full"]').toggleClass('fa-expand', !rt.full).toggleClass('fa-compress', rt.full);
    $row.find('.rs_chip').each(function () { $(this).toggleClass('rs_on', rt.tool === this.dataset.t); });
    if (rt.tool === 'find') rtFindRender(false);
    else rt$('.rs_rx_hl').empty().hide();
}

function rtToolHtml() {
    if (rt.tool === 'find') return `<div class="rs_rx_fb"><input type="text" class="rs_rx_fq" placeholder="查找"><span class="rs_rx_fn"></span><span class="rs_icon fa-solid fa-chevron-up rs_rx_fx" data-x="prev"></span><span class="rs_icon fa-solid fa-chevron-down rs_rx_fx" data-x="next"></span></div>
<div class="rs_rx_fb"><input type="text" class="rs_rx_fr" placeholder="替换成"><span class="rs_chip rs_rx_fx" data-x="one">替换</span><span class="rs_chip rs_rx_fx" data-x="all">全部</span></div>`;
    if (rt.tool === 'img') {
        return rt.imgs.length ? rt.imgs.map((x, i) => `<div class="rs_rx_irow" data-i="${i}"><img class="rs_rx_ithumb" src="${escapeHtml(x.s)}" loading="lazy" referrerpolicy="no-referrer" alt=""><input type="url" class="rs_rx_iu" aria-label="替换图片链接" placeholder="${x.s.startsWith('data:') ? '本地图片' : '图片链接'}" value="${x.s.startsWith('data:') ? '' : escapeHtml(x.s)}"><button type="button" class="rs_plain_action rs_rx_iupload">上传</button><input type="file" class="rs_rx_ifile" accept="image/*" hidden><span class="rs_rx_cnt">${x.ords.length > 1 ? `×${x.ords.length}` : ''}</span><span class="rs_icon fa-solid fa-paste rs_rx_ipaste" title="粘贴新链接"></span></div>`).join('')
            : '<div class="rs_rx_none">没找到图片链接</div>';
    }
    if (rt.tool === 'color') {
        return rt.cols.length ? rt.cols.map((x, i) => `<div class="rs_rx_crow" data-i="${i}"><span class="rs_rx_sw" style="--c:${escapeHtml(rtFormat('rgb', x.c))}" title="调色"></span><code class="rs_rx_cs">${escapeHtml(x.s)}</code><span class="rs_rx_cnt">${x.ords.length > 1 ? `×${x.ords.length}` : ''}</span></div>`).join('')
            : '<div class="rs_rx_none">没找到颜色</div>';
    }
    return '';
}

function rtTbox() {
    rt$('.rs_rx_tbox').html(rtToolHtml()).find('.rs_rx_ithumb').on('error', function () { this.classList.add('rs_bad'); });
}

function rtTool(t) {
    if (t === 'undo') {
        if (!rt.undo.length) return;
        rtSet(rt.undo.pop(), true);
        if (rt.tool !== 'find') rtTbox();
        return;
    }
    if (t === 'full') {
        rt.full = !rt.full;
        $(rt.fullEl).toggleClass('rs_rx_full', rt.full);
        return rtRefresh();
    }
    rt.tool = rt.tool === t ? null : t;
    rt.fi = 0;
    rtTbox();
    rtRefresh();
    if (rt.tool === 'find') rt$('.rs_rx_fq').trigger('focus');
}

function rtFindHits() {
    const q = String(rt$('.rs_rx_fq').val() || '').toLowerCase();
    const text = rtTa()?.value.toLowerCase() || '';
    const out = [];
    if (!q) return out;
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) out.push({ i, n: q.length });
    return out;
}

const RT_HL_PROPS = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'tabSize', 'whiteSpace', 'overflowWrap', 'wordBreak', 'paddingTop', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'];

function rtHlFit(ta, hl) {
    const cs = getComputedStyle(ta);
    for (const k of RT_HL_PROPS) hl.style[k] = cs[k];
    const bx = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
    const bar = Math.max(0, ta.offsetWidth - ta.clientWidth - bx);
    hl.style.paddingRight = `${parseFloat(cs.paddingRight) + bar}px`;
    hl.style.setProperty('border-style', 'solid', 'important');
    hl.style.setProperty('border-color', 'transparent', 'important');
    hl.style.boxSizing = 'border-box';
    hl.style.inset = 'auto';
    hl.style.top = `${ta.offsetTop}px`;
    hl.style.left = `${ta.offsetLeft}px`;
    hl.style.width = `${ta.offsetWidth}px`;
    hl.style.height = `${ta.offsetHeight}px`;
}

function rtFindRender(scroll) {
    const ta = rtTa();
    const hl = rt$('.rs_rx_hl')[0];
    if (!ta || !hl) return;
    const hits = rtFindHits();
    if (rt.fi >= hits.length) rt.fi = Math.max(0, hits.length - 1);
    rt$('.rs_rx_fn').text(hits.length ? `${rt.fi + 1}/${hits.length}` : String(rt$('.rs_rx_fq').val() || '') ? '0' : '');
    const text = ta.value;
    let html = '';
    let last = 0;
    hits.forEach((h, k) => {
        html += escapeHtml(text.slice(last, h.i)) + `<mark${k === rt.fi ? ' class="rs_cur"' : ''}>${escapeHtml(text.slice(h.i, h.i + h.n))}</mark>`;
        last = h.i + h.n;
    });
    hl.innerHTML = html + escapeHtml(text.slice(last)) + '\n';
    $(hl).toggle(hits.length > 0);
    if (hits.length) rtHlFit(ta, hl);
    const cur = hl.querySelector('mark.rs_cur');
    if (scroll && cur) ta.scrollTop = Math.max(0, cur.offsetTop - ta.clientHeight / 3);
    hl.scrollTop = ta.scrollTop;
}

function rtFindAct(x) {
    const hits = rtFindHits();
    if (!hits.length) return;
    if (x === 'prev' || x === 'next') {
        rt.fi = (rt.fi + (x === 'next' ? 1 : -1) + hits.length) % hits.length;
        return rtFindRender(true);
    }
    const to = String(rt$('.rs_rx_fr').val() ?? '');
    const text = rtTa().value;
    const pick = x === 'all' ? hits : [hits[rt.fi]];
    let out = '';
    let last = 0;
    pick.forEach(h => {
        out += text.slice(last, h.i) + to;
        last = h.i + h.n;
    });
    rtSet(out + text.slice(last));
    if (x === 'all') toastr.success(`替换了 ${pick.length} 处，可以撤回`);
    rtFindRender(true);
}

function rtImgSet(row, url) {
    const x = rt.imgs[Number(row.dataset.i)];
    url = String(url || '').trim();
    if (!x || !url || url === x.s) return;
    const text = rtTa().value;
    rtSet(rtSwap(text, rtImgHits(text), x.ords, url));
    rtTbox();
}

async function rtImgUpload(row, file) {
    if (!file) return;
    if (!/^image\//i.test(file.type)) return toastr.warning('请选择图片文件');
    const field = rtTa();
    if (!field) return;
    const before = field.value;
    try {
        const image = await imageToDataUrl(file, 1200, 'image/webp');
        if (!row.isConnected || rtTa() !== field || field.value !== before) return;
        rtImgSet(row, image);
    } catch {
        if (row.isConnected) toastr.error('图片读取失败');
    }
}

async function rtImgPaste(row) {
    let t = '';
    try { t = await navigator.clipboard.readText(); } catch { }
    t = String(t || '').trim();
    if (!/^https?:\/\//i.test(t)) return toastr.warning('剪贴板里不是链接');
    rtImgSet(row, t);
}

function rtColorPick(row) {
    const x = rt.cols[Number(row.dataset.i)];
    if (!x) return;
    let pushed = false;
    cpOpen(x.c, {
        onInput: c => {
            const to = rtFormat(x.s.startsWith('#') ? 'hex' : 'rgb', c);
            const ta = rtTa();
            if (!ta || to === x.s) return;
            const text = ta.value;
            if (!pushed) {
                rt.undo.push(text);
                pushed = true;
            }
            ta.value = rtSwap(text, rtColorHits(text), x.ords, to);
            x.s = to;
            x.c = c;
            $(row).find('.rs_rx_cs').text(to);
            $(row).find('.rs_rx_sw').css('--c', rtFormat('rgb', c));
            $(rt.host).find('.rs_rx_lbrow [data-t="undo"]').removeClass('rs_off');
            rt.onChange?.();
        },
        onDone: () => {
            rtRefresh();
            rtTbox();
        },
    });
}

const CP_RECENT_MAX = 16;
const CP_SAVED_MAX = 40;
const CP_WHEEL_PX = 440;
const CP_THEME_VARS = [
    ['--SmartThemeBodyColor', '正文'],
    ['--SmartThemeEmColor', '斜体'],
    ['--SmartThemeQuoteColor', '引号'],
    ['--SmartThemeUnderlineColor', '下划线'],
    ['--SmartThemeBlurTintColor', '界面背景'],
    ['--SmartThemeChatTintColor', '聊天背景'],
    ['--SmartThemeUserMesBlurTintColor', '用户楼'],
    ['--SmartThemeBotMesBlurTintColor', '角色楼'],
    ['--SmartThemeShadowColor', '阴影'],
    ['--SmartThemeBorderColor', '边框'],
];
const cp = { h: 0, s: 0, v: 0, a: 1, old: null, alpha: true, tab: 'wheel', del: false, onInput: null, onDone: null, raf: 0, wheelV: -1, extra: [] };

function cpRgbToHsv({ r, g, b }) {
    const [R, G, B] = [r / 255, g / 255, b / 255];
    const mx = Math.max(R, G, B);
    const d = mx - Math.min(R, G, B);
    let h = 0;
    if (d) h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
    return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}

function cpHsvToRgb(h, s, v) {
    const f = n => {
        const k = (n + h / 60) % 6;
        return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
    };
    return { r: f(5), g: f(3), b: f(1) };
}

function cpHsl() {
    const l = cp.v * (1 - cp.s / 2);
    const s = l === 0 || l === 1 ? 0 : (cp.v - l) / Math.min(l, 1 - l);
    return { h: cp.h, s, l };
}

function cpSetHsl(h, s, l) {
    const v = l + s * Math.min(l, 1 - l);
    Object.assign(cp, { h, s: v ? 2 * (1 - l / v) : 0, v });
}

const cpRgb = () => ({ ...cpHsvToRgb(cp.h, cp.s, cp.v), a: cp.alpha ? Math.round(cp.a * 100) / 100 : 1 });
const cpCss = c => rtFormat('rgb', c);

function cpSetRgb(c, keepHue) {
    const hsv = cpRgbToHsv(c);
    Object.assign(cp, hsv, { a: cp.alpha ? c.a ?? 1 : 1 });
    if (keepHue && !hsv.s) cp.h = keepHue;
}

function cpOpen(color, opt = {}) {
    const c = (typeof color === 'string' ? rtParse(color) : color) || { r: 128, g: 128, b: 128, a: 1 };
    Object.assign(cp, { alpha: opt.alpha !== false, onInput: opt.onInput || null, onDone: opt.onDone || null, del: false, wheelV: -1, extra: opt.extra || [] });
    cpSetRgb(c);
    cp.old = cpRgb();
    $('#rs_cp').remove();
    $(document.getElementById('rs_panel') || document.body).append(`<div id="rs_cp"><div class="rs_cp_box">
  <div class="rs_cp_top"><span class="rs_cp_sw rs_cp_old" title="还原成原来的颜色"></span><span class="rs_cp_sw rs_cp_new"></span><input type="text" class="rs_cp_in" spellcheck="false" autocomplete="off" placeholder="#hex / rgb() / hsl()"><span class="rs_icon fa-solid fa-check rs_cp_ok" title="完成"></span></div>
  <div class="rs_rx_tabs rs_cp_tabs"><span data-t="wheel">色轮</span><span data-t="swatch">色块</span><span data-t="slider">滑块</span></div>
  <div class="rs_cp_body"></div>
</div></div>`);
    $('#rs_cp .rs_cp_old').css('--c', cpCss(cp.old));
    cpBody();
}

function cpClose() {
    const $cp = $('#rs_cp');
    if (!$cp.length) return;
    cancelAnimationFrame(cp.raf);
    cp.raf = 0;
    const c = cpRgb();
    cp.onInput?.(c);
    const css = cpCss(c);
    const s = settings();
    s.cpRecent = [css, ...(s.cpRecent || []).filter(x => x !== css)].slice(0, CP_RECENT_MAX);
    ctx().saveSettingsDebounced();
    $cp.remove();
    const done = cp.onDone;
    cp.onInput = cp.onDone = null;
    done?.(c);
}

function cpRow(k, label, min, max, step) {
    return `<label class="rs_cp_row"><span>${label}</span><input type="range" class="rs_cp_r" data-k="${k}" min="${min}" max="${max}" step="${step}"><b class="rs_cp_rv" data-k="${k}"></b></label>`;
}

function cpDots(list) {
    return list.map(c => `<span class="rs_cp_dot" data-c="${escapeHtml(c)}" style="--c:${escapeHtml(c)}"></span>`).join('');
}

function cpBody() {
    const s = settings();
    const alpha = cp.alpha ? cpRow('a', '透明度', 0, 100, 1) : '';
    let html = '';
    if (cp.tab === 'wheel') {
        html = `<div class="rs_cp_wheelbox"><canvas class="rs_cp_wheel" width="${CP_WHEEL_PX}" height="${CP_WHEEL_PX}"></canvas><span class="rs_cp_knob"></span></div>${cpRow('v', '亮度', 0, 100, 1)}${alpha}`;
    } else if (cp.tab === 'slider') {
        html = `${cpRow('h', '色相', 0, 360, 1)}${cpRow('s', '饱和度', 0, 100, 1)}${cpRow('l', '明度', 0, 100, 1)}${alpha}`;
    } else {
        const root = getComputedStyle(document.documentElement);
        const body = getComputedStyle(document.body);
        const theme = CP_THEME_VARS.map(([v]) => (root.getPropertyValue(v) || body.getPropertyValue(v)).trim()).filter(v => v && rtParse(v));
        const saved = s.cpSaved || [];
        const sec = (t, list, tail = '') => `<div class="rs_cp_h"><span>${t}</span>${tail}</div><div class="rs_cp_grid${t === '收藏' && cp.del ? ' rs_cp_deling' : ''}">${list.length ? cpDots(list) : '<span class="rs_cp_none">还没有</span>'}</div>`;
        html = sec('最近', s.cpRecent || [])
            + cp.extra.map(x => sec(x.label, x.colors)).join('')
            + sec('主题', [...new Set(theme)])
            + sec('收藏', saved, `<span class="rs_bar_spacer"></span><span class="rs_chip rs_cp_save">收藏当前</span>${saved.length ? `<span class="rs_chip rs_cp_delm${cp.del ? ' rs_on' : ''}">${cp.del ? '完成' : '删除'}</span>` : ''}`);
    }
    $('#rs_cp .rs_cp_tabs span').each(function () { $(this).toggleClass('rs_on', this.dataset.t === cp.tab); });
    $('#rs_cp .rs_cp_body').html(html);
    cp.wheelV = -1;
    cpSync(true);
}

function cpDrawWheel() {
    const cv = $('#rs_cp .rs_cp_wheel')[0];
    if (!cv || cp.wheelV === cp.v) return;
    cp.wheelV = cp.v;
    const g = cv.getContext('2d');
    const n = CP_WHEEL_PX;
    const img = g.createImageData(n, n);
    const r = n / 2;
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            const dx = x - r + 0.5;
            const dy = y - r + 0.5;
            const d = Math.hypot(dx, dy);
            if (d > r) continue;
            const c = cpHsvToRgb((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, d / r, cp.v);
            const p = (y * n + x) * 4;
            img.data[p] = c.r;
            img.data[p + 1] = c.g;
            img.data[p + 2] = c.b;
            img.data[p + 3] = d > r - 1 ? Math.round((r - d) * 255) : 255;
        }
    }
    g.putImageData(img, 0, 0);
}

function cpSync(fromUi) {
    const c = cpRgb();
    const css = cpCss(c);
    const $cp = $('#rs_cp');
    $cp.find('.rs_cp_new').css('--c', css);
    const $in = $cp.find('.rs_cp_in');
    if (!$in.is(':focus')) $in.val(c.a < 1 ? css : rtFormat('hex', c));
    const hsl = cpHsl();
    const vals = { h: Math.round(cp.h), s: Math.round(hsl.s * 100), l: Math.round(hsl.l * 100), v: Math.round(cp.v * 100), a: Math.round(cp.a * 100) };
    const solid = cpCss({ ...c, a: 1 });
    const tracks = {
        h: 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)',
        s: `linear-gradient(90deg,${cpCss({ ...cpHsvToRgb(0, 0, hsl.l), a: 1 })},hsl(${cp.h} 100% ${vals.l}%))`,
        l: `linear-gradient(90deg,#000,hsl(${cp.h} ${vals.s}% 50%),#fff)`,
        v: `linear-gradient(90deg,#000,${cpCss({ ...cpHsvToRgb(cp.h, cp.s, 1), a: 1 })})`,
        a: `linear-gradient(90deg,transparent,${solid}),repeating-conic-gradient(#bbb 0 25%,#fff 0 50%) 0 0/10px 10px`,
    };
    $cp.find('.rs_cp_r').each(function () {
        const k = this.dataset.k;
        if (fromUi !== k) this.value = vals[k];
        this.style.background = tracks[k];
    });
    $cp.find('.rs_cp_rv').each(function () { this.textContent = this.dataset.k === 'h' ? `${vals.h}°` : `${vals[this.dataset.k]}%`; });
    const box = $cp.find('.rs_cp_wheelbox')[0];
    if (box) {
        cpDrawWheel();
        const rad = cp.h * Math.PI / 180;
        $cp.find('.rs_cp_knob').css({ left: `${50 + Math.cos(rad) * cp.s * 50}%`, top: `${50 + Math.sin(rad) * cp.s * 50}%`, '--c': solid });
    }
    if (fromUi === true) return;
    cancelAnimationFrame(cp.raf);
    cp.raf = requestAnimationFrame(() => {
        cp.raf = 0;
        cp.onInput?.(cpRgb());
    });
}

function cpWheelAt(e) {
    const cv = $('#rs_cp .rs_cp_wheel')[0];
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    cp.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    cp.s = Math.min(1, Math.hypot(dx, dy) / (r.width / 2));
    if (!cp.v) cp.v = 1;
    cpSync();
}

function cpSlide(k, val) {
    const n = Number(val);
    if (k === 'a') cp.a = n / 100;
    else if (k === 'v') cp.v = n / 100;
    else {
        const hsl = cpHsl();
        const next = { h: cp.h, s: hsl.s, l: hsl.l, [k]: k === 'h' ? n : n / 100 };
        cpSetHsl(next.h, next.s, next.l);
        if (k === 'h') cp.h = n;
    }
    cpSync(k);
}

function cpTyped(v) {
    const c = rtParse(String(v || '').trim());
    if (!c) return toastr.warning('认不出这个颜色');
    cpSetRgb(c, cp.h);
    cpSync();
}

function cpPick(css) {
    const s = settings();
    if (cp.del) {
        s.cpSaved = (s.cpSaved || []).filter(x => x !== css);
        ctx().saveSettingsDebounced();
        if (!s.cpSaved.length) cp.del = false;
        return cpBody();
    }
    const c = rtParse(css);
    if (!c) return;
    cpSetRgb(c, cp.h);
    cpSync();
}

function cpSaveCur() {
    const s = settings();
    const css = cpCss(cpRgb());
    s.cpSaved = [css, ...(s.cpSaved || []).filter(x => x !== css)].slice(0, CP_SAVED_MAX);
    ctx().saveSettingsDebounced();
    cpBody();
}

function cpBind() {
    let drag = false;
    $(document)
        .on('click', '#rs_cp', function (e) { if (e.target === this) cpClose(); })
        .on('click', '#rs_cp .rs_cp_ok', cpClose)
        .on('click', '#rs_cp .rs_cp_old', () => {
            cpSetRgb(cp.old);
            cpSync();
        })
        .on('click', '#rs_cp .rs_cp_tabs span', function () {
            cp.tab = this.dataset.t;
            cpBody();
        })
        .on('input', '#rs_cp .rs_cp_r', function () { cpSlide(this.dataset.k, this.value); })
        .on('change', '#rs_cp .rs_cp_in', function () { cpTyped(this.value); })
        .on('keydown', '#rs_cp .rs_cp_in', function (e) {
            if (e.key === 'Enter') this.blur();
        })
        .on('click', '#rs_cp .rs_cp_dot', function () { cpPick(this.dataset.c); })
        .on('click', '#rs_cp .rs_cp_save', cpSaveCur)
        .on('click', '#rs_cp .rs_cp_delm', () => {
            cp.del = !cp.del;
            cpBody();
        })
        .on('pointerdown', '#rs_cp .rs_cp_wheel', function (e) {
            drag = true;
            this.setPointerCapture?.(e.pointerId);
            cpWheelAt(e);
        })
        .on('pointermove', '#rs_cp .rs_cp_wheel', e => { if (drag) cpWheelAt(e); })
        .on('pointerup pointercancel', '#rs_cp .rs_cp_wheel', () => { drag = false; });
}

const BZ_UNDO_MAX = 100;
const BZ_HALF_DVH = 50;
const BZ_SNIP = 36;
const BZ_TITLE_MAX = 40;
const BZ_TOK_MIN = 4;
const BZ_GLOBAL = /^(?::root|html|body|\*)$/;
const BZ_TEXT_TAGS = /^(?:q|em|strong|i|b|u|s|del|p|blockquote|code|pre|hr|h[1-6]|a|span|small|mark|ul|ol|li|table|td|th|tr|img|font|summary|details)$/i;
const BZ_PARTS = [
    [/#send_form|#send_textarea|#form_sheld|#leftSendForm|#rightSendForm|#send_but|#options_button|#extensionsMenuButton|#nonQRFormItems/, '输入框'],
    [/#qr--|\.qr--|#quickReply/, '快捷回复'],
    [/#options(?![\w-])|#extensionsMenu(?![\w-])|\.options-content|\.list-group/, '菜单'],
    [/\.avatar|\.mesAvatarWrapper/, '头像'],
    [/\.ch_name|\.name_text|\.timestamp|\.mesIDDisplay|\.tokenCounterDisplay|\.mes_timer/, '名字栏'],
    [/\.mes_buttons|\.extraMesButtons|\.mes_button|\.mes_edit|\.swipe_left|\.swipe_right|\.swipes-counter|\.swipe_right_block/, '楼层按钮'],
    [/\.mes_reasoning/, '思维链'],
    [/\.mes_text|\.mes_block/, '正文'],
    [/#expression|\.expression|#visual-novel|#zoomed_avatar/, '立绘'],
    [/\.mes(?![\w-])|\.last_mes|is_user|is_system/, '楼层'],
    [/#sheld|#chat(?![\w-])/, '聊天区'],
    [/welcomePanel|welcomeRecent|\.welcome/, '欢迎页'],
    [/#bg1|#bg_custom|#bg(?![\w])|#bg[-_]|\.bg_|BGSample|#Backgrounds/, '背景'],
    [/completion_prompt|prompt-manager|#openai_settings|#ai_response_configuration|#respective-presets/, '预设面板'],
    [/character_select|group_select|#rm_print_characters|bogus_folder|#rm_characters_block/, '角色列表'],
    [/#world_info|world_entry|#WorldInfo|#wi_|\.wi-/, '世界书'],
    [/#extensions_settings|extension_block|#extensionTopBar|#rm_extensions_block/, '扩展面板'],
    [/#top-bar|#top-settings-holder|\.drawer-toggle|\.drawer-icon/, '顶栏'],
    [/#left-nav-panel|#right-nav-panel|\.drawer-content|#rm_|#character_popup/, '侧栏'],
    [/\.popup|dialog|#dialogue_popup|#toast/, '弹窗'],
    [/inline-drawer|standoutHeader|#user-settings-block|#UI-presets/, '设置面板'],
    [/\.fa-|\.fa(?![\w-])/, '图标'],
    [/scrollbar/, '滚动条'],
    [/::selection/, '全局'],
    [/(?:^|[\s,>+~])(?:pre|code)(?![\w-])/, '代码块'],
    [/(?:^|[\s,>+~])(?:select|option|input|textarea|button|label)(?![\w-])|\.menu_button|\.text_pole|checkbox/, '控件'],
];
const bz = { secOpen: new Set(), tab: 'seg', blocks: [], base: '', orig: '', undo: [], redo: [], open: null, part: 0, q: '', rq: '', typing: false, tt: 0, raf: 0, half: false, live: false, merging: false, themeAdd: false, qt: 0, varLive: false };

function bzItems(css) {
    const out = [];
    const n = css.length;
    let i = 0;
    while (i < n) {
        while (i < n && /\s/.test(css[i])) i++;
        if (i >= n) break;
        const start = i;
        if (css.startsWith('/*', i)) {
            const e = css.indexOf('*/', i + 2);
            i = e < 0 ? n : e + 2;
            const line = css.slice(css.lastIndexOf('\n', start - 1) + 1, start);
            out.push({ t: 'c', s: start, e: i, text: css.slice(start, i), nl: !line.trim() });
            continue;
        }
        let depth = 0;
        let q = '';
        let paren = 0;
        let open = -1;
        for (; i < n; i++) {
            const ch = css[i];
            if (q) {
                if (ch === '\\') i++;
                else if (ch === q) q = '';
                continue;
            }
            if (ch === '"' || ch === "'") {
                q = ch;
                continue;
            }
            if (ch === '/' && css[i + 1] === '*') {
                const e = css.indexOf('*/', i + 2);
                i = (e < 0 ? n : e + 2) - 1;
                continue;
            }
            if (ch === '(') paren++;
            else if (ch === ')') paren = Math.max(0, paren - 1);
            else if (paren) continue;
            else if (ch === '{') {
                if (!depth && open < 0) open = i;
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth <= 0) {
                    i++;
                    break;
                }
            } else if (ch === ';' && !depth) {
                i++;
                break;
            }
        }
        const text = css.slice(start, i);
        out.push({ t: 'r', s: start, e: i, text, open: open < 0 ? -1 : open - start, head: (open < 0 ? text : css.slice(start, open)).replace(/\/\*[\s\S]*?\*\//g, '').trim() });
    }
    return out;
}

function bzTitle(it) {
    if (it.t !== 'c' || !it.nl) return null;
    const inner = it.text.slice(2, it.text.endsWith('*/') ? -2 : undefined);
    if (inner.startsWith('@off') || /[{};]/.test(inner)) return null;
    const deco = /^[\s=\-─━*#~_+|<>·•.:：]+|[\s=\-─━*#~_+|<>·•.:：]+$/g;
    const lines = inner.split('\n').map(l => l.replace(deco, '')).filter(Boolean);
    if (lines.length !== 1) return null;
    let name = lines[0];
    const off = /\s*\[关\]$/.test(name);
    name = name.replace(/\s*\[关\]$/, '').trim();
    return name && name.length <= BZ_TITLE_MAX ? { name, off } : null;
}

function bzCatSel(sel) {
    const s = sel.replace(/\s+/g, ' ').trim();
    if (!s) return '其他';
    const first = s.split(',')[0].trim();
    if (BZ_GLOBAL.test(first)) return '全局';
    for (const [re, name] of BZ_PARTS) if (re.test(s)) return name;
    const m = first.match(/[.#]([A-Za-z_][\w-]*)/);
    if (m) {
        const root = m[1].split(/[-_]/)[0];
        return root.length >= 2 ? root : m[1];
    }
    const tags = s.split(/[\s,>+~]+/).map(x => x.replace(/[:[].*$/, '')).filter(t => t && t !== '*');
    return tags.length && tags.every(t => BZ_TEXT_TAGS.test(t)) ? '正文' : '其他';
}

function bzAutoTitle(name, it) {
    if (name === '其他') return true;
    if (!/^[A-Za-z][\w-]*$/.test(name) || it.t !== 'r') return false;
    return new RegExp(`[.#]${name}`).test(it.head);
}

function bzCat(it) {
    const h = it.head;
    if (!h.startsWith('@')) return bzCatSel(h);
    if (/^@import/i.test(h)) return /font/i.test(h) ? '字体' : '导入';
    if (/^@font-face/i.test(h)) return '字体';
    if (/^@(?:-\w+-)?keyframes/i.test(h)) return '动画';
    if (it.open >= 0) {
        const inner = bzItems(it.text.slice(it.open + 1, it.text.lastIndexOf('}'))).find(x => x.t === 'r');
        if (inner) return bzCat(inner);
    }
    return '其他';
}

function bzToks(it) {
    const src = it.head.startsWith('@') ? it.text : it.head;
    return [...new Set([...src.matchAll(/[#.]([A-Za-z_][\w-]*)/g)].map(m => m[1]))];
}

function bzRelated(cur, it) {
    if (/^@(?:-\w+-)?(?:keyframes|font-face|import)/i.test(it.head)) return true;
    const toks = bzToks(it);
    if (!toks.length || cur.cats.has(bzCat(it))) return true;
    return toks.some(t => [...cur.toks].some(u => t === u || (Math.min(t.length, u.length) >= BZ_TOK_MIN && (t.startsWith(u) || u.startsWith(t)))));
}

function bzSplit(src) {
    const css = lf(src);
    const blocks = [];
    let cur = null;
    let titled = false;
    let pend = null;
    const open = (name, title) => {
        cur = { id: pzUid(), name, title: title?.text || null, titleName: name, offTitle: !!title?.off, off: false, s: -1, e: -1, text: '', toks: new Set(), cats: new Set() };
        blocks.push(cur);
    };
    const take = it => {
        if (cur.s < 0) cur.s = pend ? pend.s : it.s;
        cur.e = it.e;
        pend = null;
    };
    let cand = null;
    let last = null;
    const flush = () => {
        open(cand.tt.name, { text: cand.it.text, off: false });
        titled = true;
        last = null;
        cand = null;
    };
    for (const it of bzItems(css)) {
        const tt = bzTitle(it);
        if (tt) {
            if (cand) flush();
            if (pend) {
                if (!cur || cur.off) open('其他', null);
                take(pend);
            }
            if (!tt.off && (tt.name === '其他' || /^[A-Za-z][\w-]*$/.test(tt.name))) {
                cand = { it, tt };
                continue;
            }
            open(tt.name, { text: it.text, off: tt.off });
            titled = true;
            last = null;
            continue;
        }
        if (cand && it.t === 'r') {
            if (bzAutoTitle(cand.tt.name, it)) {
                cand = null;
                titled = false;
            } else flush();
        }
        if (it.t === 'c' && it.text.startsWith('/*@off') && cur?.offTitle && cur.s < 0 && !cur.off) {
            cur.off = true;
            cur.text = it.text.slice(6, it.text.endsWith('@off*/') ? -6 : -2).replace(/^\n|\n$/g, '').replace(/\*\\\//g, '*/');
            continue;
        }
        if (it.t === 'c') {
            if (!pend) pend = it;
            continue;
        }
        if (cur?.off) titled = false;
        if (titled && cur && cur.s >= 0 && /\n[ \t]*\n/.test(css.slice(cur.e, pend ? pend.s : it.s)) && !bzRelated(cur, it)) {
            titled = false;
            last = cur;
        }
        if (!titled) {
            const key = last && bzRelated(last, it) ? last.name : bzCat(it);
            if (!cur || cur.name !== key || cur.title || cur.off) open(key, null);
        }
        take(it);
        bzToks(it).forEach(t => cur.toks.add(t));
        cur.cats.add(bzCat(it));
    }
    if (cand) flush();
    if (pend) {
        if (!cur || cur.off) open('其他', null);
        take(pend);
    }
    blocks.forEach(b => {
        if (!b.off) b.text = b.s < 0 ? '' : css.slice(b.s, b.e);
        delete b.s;
        delete b.e;
        delete b.toks;
        delete b.cats;
    });
    return blocks;
}

function bzHeader(b) {
    if (b.title && b.titleName === b.name && b.off === b.offTitle) return b.title;
    return `/* ${b.name}${b.off ? ' [关]' : ''} */`;
}

function bzJoin(blocks) {
    if (!blocks.length) return '';
    return blocks.map(b => {
        const body = b.off ? `/*@off\n${b.text.replace(/\*\//g, '*\\/')}\n@off*/` : b.text;
        return body ? `${bzHeader(b)}\n${body}` : bzHeader(b);
    }).join('\n\n') + '\n';
}

const bzText = () => bzJoin(bz.blocks);
const bzDirty = () => bzText() !== bz.base;
const bzLiveCss = () => lf(ctx().powerUserSettings?.custom_css ?? $('#customCSS').val() ?? '');

function bzGroups() {
    const map = new Map();
    bz.blocks.forEach(b => {
        if (!map.has(b.name)) map.set(b.name, []);
        map.get(b.name).push(b);
    });
    return [...map].map(([name, list]) => ({ name, list }));
}

function bzStyle(text) {
    let el = document.getElementById('custom-style');
    if (!el) {
        el = document.createElement('style');
        el.id = 'custom-style';
        document.head.append(el);
    }
    el.innerHTML = text;
    tyRewrapAll();
}

function bzPreviewSoon() {
    cancelAnimationFrame(bz.raf);
    bz.raf = requestAnimationFrame(() => {
        bz.raf = 0;
        bzStyle(bzText());
    });
}

function bzLoad() {
    bz.orig = bzLiveCss();
    bz.blocks = bzSplit(bz.orig);
    bz.base = bzText();
    Object.assign(bz, { undo: [], redo: [], open: null, part: 0, typing: false, merging: false, themeAdd: false });
}

function bzReset() {
    cancelAnimationFrame(bz.raf);
    clearTimeout(bz.tt);
    if (bz.live) bzStyle(bzLiveCss());
    bz.live = false;
    bz.half = false;
    bz.open = null;
    lib.list = false;
    lib.ed = null;
    $('#rs_overlay').removeClass('rs_half');
    $('#rs_cp').remove();
}

function bzPush() {
    bz.undo.push(structuredClone(bz.blocks));
    if (bz.undo.length > BZ_UNDO_MAX) bz.undo.shift();
    bz.redo = [];
}

function bzChanged() {
    bzPreviewSoon();
    bzBar();
}

function bzStep(back) {
    const from = back ? bz.undo : bz.redo;
    if (!from.length) return;
    (back ? bz.redo : bz.undo).push(structuredClone(bz.blocks));
    bz.blocks = from.pop();
    bz.typing = false;
    if (bz.open && !bz.blocks.some(b => b.name === bz.open)) bz.open = null;
    bzChanged();
    bzRender();
}

function bzBar() {
    const $p = $('#rs_panel .rs_bz');
    $p.find('.rs_bz_undo').toggleClass('rs_off', !bz.undo.length);
    $p.find('.rs_bz_redo').toggleClass('rs_off', !bz.redo.length);
    const dirty = bzDirty();
    $p.find('.rs_bz_save').text(dirty ? '保存' : '已保存').toggleClass('rs_on', dirty);
    $p.find('.rs_bz_tothm').toggle(!dirty && !!bz.stale).text(`存进主题「${th.cur}」`);
    $p.find('.rs_bz_half').toggleClass('rs_on', bz.half);
}

function openBeauty() {
    bzLoad();
    bz.live = true;
    bz.tab = ['root', 'ty', 'tf', 'th'].includes(settings().bzTab) ? settings().bzTab : 'seg';
    lib.list = false;
    lib.ed = null;
    $('#rs_panel .rs_bz').html(`
<div class="rs_bar rs_pz_head">
  <div class="rs_rx_tabs rs_bz_tabs"><span data-t="seg">CSS</span><span data-t="root">变量</span><span data-t="ty">排版</span><span data-t="tf">字体</span><span data-t="th">主题</span></div>
  <div class="rs_bar_spacer"></div>
  <div class="rs_icon rs_bz_half fa-solid fa-table-cells-row-unlock" title="半屏，边改边看聊天"></div>
  <div class="rs_icon rs_bz_undo fa-solid fa-rotate-left" title="撤回"></div>
  <div class="rs_icon rs_bz_redo fa-solid fa-rotate-right" title="重做"></div>
  <span class="rs_pz_card_btn rs_bz_tothm" title="保存只改了酒馆现在的自定义 CSS，存进主题以后换主题再换回来也不会丢" style="display:none"></span>
  <span class="rs_pz_card_btn rs_bz_save">已保存</span>
</div>
<div class="rs_bz_main"></div>
<div class="rs_bz_ed"></div>`);
    bzRender();
    bzThemeCheck();
}

async function bzThemeCheck() {
    await thLoad();
    const t = th.list.find(x => x.name === th.cur);
    bz.stale = !!t && lf(t.custom_css || '') !== lf(bzLiveCss());
    if (state.target?.kind === 'css') bzBar();
}

function bzRender() {
    $('#rs_panel .rs_bz_tabs span').each(function () { $(this).toggleClass('rs_on', this.dataset.t === bz.tab); });
    $('#rs_panel .rs_bz').toggleClass('rs_bz_editing', !!bz.open || !!lib.ed);
    bzBar();
    if (lib.ed) return libEdRender();
    if (bz.open) return bzEdRender();
    $('#rs_panel .rs_bz_ed').empty();
    rt.host = null;
    if (bz.tab === 'root') return bzRootRender();
    if (bz.tab === 'ty') return tyRender();
    if (bz.tab === 'tf') return tfRender();
    if (bz.tab === 'th') return thRender();
    if (lib.list) return libListRender();
    const $m = $('#rs_panel .rs_bz_main');
    if (!$m.find('.rs_bz_q').length) {
        $m.html(`<div class="rs_pz_filter"><input type="text" class="rs_bz_q" placeholder="在所有 CSS 里搜"></div><div class="rs_pz_list rs_bz_list"></div><div class="rs_bz_foot"><span class="rs_pz_card_btn rs_bz_new">新建一段</span><span class="rs_pz_card_btn rs_lib_open">素材库</span></div>`);
        $m.find('.rs_bz_q').val(bz.q);
    }
    bzListRender();
}

function bzSnip(text, q) {
    const i = text.toLowerCase().indexOf(q);
    if (i < 0) return '';
    const a = Math.max(0, i - BZ_SNIP / 2);
    return `${a ? '…' : ''}${escapeHtml(text.slice(a, i))}<mark>${escapeHtml(text.slice(i, i + q.length))}</mark>${escapeHtml(text.slice(i + q.length, i + q.length + BZ_SNIP))}`;
}

function bzSections(groups) {
    const out = [];
    let sec = null;
    const bare = (g, i) => g.list.length === 1 && g.list[0].title && !g.list[0].text.trim() && !g.list[0].off && i + 1 < groups.length;
    const numbered = g => /^\s*\d{1,2}\s*[.、．]/.test(g.name) && g.list.some(b => b.title);
    const useNumbers = groups.some((g, i) => bare(g, i) && numbered(g));
    groups.forEach((g, i) => {
        const head = bare(g, i);
        if (head || (useNumbers && numbered(g))) {
            sec = { name: g.name, list: head ? [] : [g], g };
            out.push(sec);
        } else if (sec) sec.list.push(g);
        else out.push({ name: null, list: [g] });
    });
    return out;
}

function bzListRender() {
    const q = bz.q.trim().toLowerCase();
    const row = g => {
        const text = g.list.map(b => b.text).join('\n');
        const on = g.list.some(b => !b.off);
        let pv = '';
        let hits = 0;
        if (q) {
            const low = text.toLowerCase();
            for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, i + q.length)) hits++;
            if (!hits && !g.name.toLowerCase().includes(q)) return '';
            pv = hits ? bzSnip(text.replace(/\s+/g, ' '), q) : '';
        } else {
            const sels = bzItems(text).filter(x => x.t === 'r').map(x => x.head.replace(/\s+/g, ' '));
            pv = escapeHtml(sels.slice(0, 4).join('　') || '（空）');
        }
        const tags = `${g.list.length > 1 ? `<span class="rs_pz_cat_tag">${g.list.length} 处</span>` : ''}${hits ? `<span class="rs_pz_cat_tag">${hits} 处命中</span>` : ''}`;
        return `<div class="rs_pz_row rs_bz_row${on ? '' : ' rs_pz_off'}" data-g="${escapeHtml(g.name)}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(g.name)}</span>${tags}</div><div class="rs_pz_pv">${pv}</div></div><span class="rs_icon rs_pz_toggle rs_bz_tog fa-solid ${on ? 'fa-toggle-on' : 'fa-toggle-off'}" title="开关这段"></span></div>`;
    };
    const rows = bzSections(bzGroups()).map(sec => {
        if (!sec.name) return sec.list.map(row).join('');
        if (!sec.list.length) return row(sec.g);
        const inner = sec.list.map(row).join('');
        if (q && !inner && !sec.name.toLowerCase().includes(q)) return '';
        const open = !!q || bz.secOpen.has(sec.name);
        const blocks = sec.list.flatMap(g => g.list);
        const on = blocks.some(b => !b.off);
        return `<div class="rs_pz_row rs_bz_sec${on || !blocks.length ? '' : ' rs_pz_off'}" data-s="${escapeHtml(sec.name)}"><span class="rs_icon fa-solid fa-chevron-${open ? 'down' : 'right'} rs_bz_secfold"></span><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(sec.name)}</span><span class="rs_pz_cat_tag">${sec.list.length} 段</span></div></div>${blocks.length ? `<span class="rs_icon rs_pz_toggle rs_bz_sectog fa-solid ${on ? 'fa-toggle-on' : 'fa-toggle-off'}" title="整组开关"></span>` : ''}</div>${open ? `<div class="rs_bz_secbody">${inner}</div>` : ''}`;
    }).join('');
    $('#rs_panel .rs_bz_list').html(rows || `<div class="rs_empty">${q ? '没找到' : '自定义 CSS 是空的，点下面「新建一段」开始写'}</div>`);
}

function bzSecToggle(name) {
    const sec = bzSections(bzGroups()).find(x => x.name === name);
    const list = sec ? sec.list.flatMap(g => g.list) : [];
    if (!list.length) return;
    bzPush();
    const anyOn = list.some(b => !b.off);
    list.forEach(b => { b.off = anyOn; });
    bzChanged();
    bzRender();
}

function bzToggle(name) {
    const list = bz.blocks.filter(b => b.name === name);
    if (!list.length) return;
    bzPush();
    const anyOn = list.some(b => !b.off);
    list.forEach(b => { b.off = anyOn; });
    bzChanged();
    bzRender();
}

function bzOpenGroup(name) {
    bz.open = name;
    bz.part = 0;
    bz.merging = false;
    bzRender();
    const q = bz.q.trim();
    if (q) {
        const k = bz.blocks.filter(b => b.name === name).findIndex(b => b.text.toLowerCase().includes(q.toLowerCase()));
        if (k > 0) {
            bz.part = k;
            bzEdRender();
        }
        rtTool('find');
        $(rt.host).find('.rs_rx_fq').val(q);
        rtFindRender(true);
    }
}

const bzCurList = () => bz.blocks.filter(b => b.name === bz.open);
const bzCur = () => bzCurList()[bz.part] || null;

function bzEdRender() {
    const list = bzCurList();
    if (!list.length) {
        bz.open = null;
        return bzRender();
    }
    if (bz.part >= list.length) bz.part = 0;
    const b = list[bz.part];
    const on = list.some(x => !x.off);
    const others = bzGroups().map(g => g.name).filter(n => n !== bz.open);
    $('#rs_panel .rs_bz_ed').html(`
<div class="rs_bar rs_bz_edhead"><span class="rs_icon rs_bz_back fa-solid fa-chevron-left" title="返回"></span><input type="text" class="rs_bz_name" value="${escapeHtml(bz.open)}"><span class="rs_icon rs_pz_toggle rs_bz_edtog fa-solid ${on ? 'fa-toggle-on' : 'fa-toggle-off'}" title="开关这段"></span></div>
${list.length > 1 ? `<div class="rs_rx_tabs rs_bz_parts">${list.map((_, k) => `<span data-k="${k}" class="${k === bz.part ? 'rs_on' : ''}">第 ${k + 1} 处</span>`).join('')}</div>` : ''}
<div class="rs_rx_rep rs_bz_rep">
  <div class="rs_rx_lb rs_rx_lbrow"><span>${list.length > 1 ? '分散在几处，按原来的位置生效' : 'CSS'}</span><span class="rs_bar_spacer"></span>
    <span class="rs_icon rs_rx_tool fa-solid fa-rotate-left rs_off" data-t="undo" title="撤回"></span>
    <span class="rs_chip rs_rx_tool" data-t="find"><i class="fa-solid fa-magnifying-glass"></i></span>
    <span class="rs_chip rs_rx_tool" data-t="img">图片<span class="rs_rx_n"></span></span>
    <span class="rs_chip rs_rx_tool" data-t="color">颜色<span class="rs_rx_n"></span></span>
    <span class="rs_icon rs_rx_tool fa-solid fa-expand" data-t="full" title="放大"></span>
  </div>
  <div class="rs_rx_tbox"></div>
  <div class="rs_rx_repwrap"><div class="rs_rx_hl rs_rx_code"></div><textarea class="rs_rx_code rs_rx_reptext rs_bz_ta" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="在这里写 CSS"></textarea></div>
</div>
<div class="rs_bz_acts">
  <span class="rs_pz_card_btn" data-a="split">从光标处拆成两段</span>
  <span class="rs_pz_card_btn" data-a="lib">存进素材库</span>
  ${others.length ? `<span class="rs_pz_card_btn${bz.merging ? ' rs_on' : ''}" data-a="merge">合并到别的段</span>` : ''}
  <span class="rs_pz_card_btn rs_pz_card_del" data-a="del">删除这段</span>
</div>
${bz.merging ? `<div class="rs_pz_cats rs_on rs_bz_mergebox">${others.map(n => `<span class="rs_chip" data-g="${escapeHtml(n)}">${escapeHtml(n)}</span>`).join('')}</div>` : ''}`);
    $('#rs_panel .rs_bz_ta').val(b.text);
    Object.assign(rt, { host: $('#rs_panel .rs_bz_rep')[0], fullEl: $('#rs_panel .rs_bz_ed')[0], onChange: bzEdInput, tool: null, full: false, undo: [], fi: 0, imgs: [], cols: [] });
    $('#rs_panel .rs_bz_ed').removeClass('rs_rx_full');
    rtRefresh();
}

function bzEdInput() {
    const b = bzCur();
    const ta = $('#rs_panel .rs_bz_ta')[0];
    if (!b || !ta || b.text === ta.value) return;
    if (!bz.typing) bzPush();
    bz.typing = true;
    clearTimeout(bz.tt);
    bz.tt = setTimeout(() => { bz.typing = false; }, TYPING_PAUSE);
    b.text = ta.value;
    bzChanged();
}

function bzUniqueName(base) {
    const names = new Set(bz.blocks.map(b => b.name));
    if (!names.has(base)) return base;
    for (let k = 2; ; k++) if (!names.has(`${base} ${k}`)) return `${base} ${k}`;
}

function bzNewBlock(name, text, off = false) {
    return { id: pzUid(), name, title: null, titleName: name, offTitle: false, off, text };
}

function bzRename(v) {
    const name = String(v || '').trim().replace(/[{}*/\n]/g, '');
    if (!name || name === bz.open) return $('#rs_panel .rs_bz_name').val(bz.open);
    bzPush();
    bzCurList().forEach(b => { b.name = name; });
    bz.open = name;
    bzChanged();
    bzRender();
}

function bzSplitAt() {
    const b = bzCur();
    const ta = $('#rs_panel .rs_bz_ta')[0];
    if (!b || !ta) return;
    const pos = ta.selectionStart;
    const items = bzItems(b.text);
    const inside = items.find(x => x.s < pos && pos < x.e);
    const cut = inside ? inside.e : items.find(x => x.s >= pos)?.s ?? -1;
    const head = b.text.slice(0, Math.max(0, cut)).trimEnd();
    const tail = cut < 0 ? '' : b.text.slice(cut).replace(/^\s+/, '');
    if (!head || !tail) return toastr.info('把光标放到两条规则之间再拆');
    bzPush();
    const name = bzUniqueName(`${b.name} 2`);
    b.text = head;
    bz.blocks.splice(bz.blocks.indexOf(b) + 1, 0, bzNewBlock(name, tail, b.off));
    toastr.success(`拆出了「${name}」`);
    bzChanged();
    bzEdRender();
}

function bzCoalesce() {
    for (let i = bz.blocks.length - 1; i > 0; i--) {
        const a = bz.blocks[i - 1];
        const b = bz.blocks[i];
        if (a.name !== b.name || a.off !== b.off) continue;
        a.text = [a.text, b.text].filter(Boolean).join('\n\n');
        bz.blocks.splice(i, 1);
    }
}

function bzMergeInto(target) {
    if (!target || target === bz.open) return;
    bzPush();
    bzCurList().forEach(b => { b.name = target; });
    bzCoalesce();
    bz.open = target;
    bz.part = 0;
    bz.merging = false;
    bzChanged();
    bzRender();
}

async function bzEdAct(a) {
    if (a === 'split') return bzSplitAt();
    if (a === 'lib') return libFromSeg();
    if (a === 'merge') {
        bz.merging = !bz.merging;
        return bzEdRender();
    }
    if (a === 'del') {
        if (!(await askConfirm(`删掉「${bz.open}」这段？保存之前都能撤回`))) return;
        bzPush();
        bz.blocks = bz.blocks.filter(b => b.name !== bz.open);
        bz.open = null;
        bzChanged();
        bzRender();
    }
}

async function bzNew() {
    const v = await askInput('新段的名字', '');
    const name = String(v ?? '').trim().replace(/[{}*/\n]/g, '');
    if (!name) return;
    bzPush();
    bz.blocks.push(bzNewBlock(bzUniqueName(name), ''));
    bzChanged();
    bzOpenGroup(bz.blocks[bz.blocks.length - 1].name);
}

function bzWrite(text) {
    const $ta = $('#customCSS');
    if ($ta.length) $ta.val(text).trigger('input').trigger('change');
    const p = ctx().powerUserSettings;
    if (p && lf(p.custom_css ?? '') !== lf(text)) {
        p.custom_css = text;
        bzStyle(text);
    }
    ctx().saveSettingsDebounced();
}

async function bzSave() {
    const text = bzText();
    if (text === bz.base) return toastr.info('没有改动');
    const cur = bzLiveCss();
    if (cur !== bz.orig && !(await askConfirm('酒馆的自定义 CSS 在别处改过了，还要用这里的覆盖吗？'))) return;
    if (!(await binAdd({ type: 'css', label: '自定义 CSS', sub: `${cur.length} 字`, data: { css: cur } }))) return toastr.error('没能备份原来的 CSS，为了安全没有保存');
    if (bzLiveCss() !== cur) return toastr.warning('备份期间自定义 CSS 已改变，没有覆盖');
    bzWrite(text);
    if (bzLiveCss() !== lf(text)) return toastr.error('酒馆没有收下这次的 CSS，没保存成功');
    bz.orig = bzLiveCss();
    bz.base = text;
    bzBar();
    await thLoad();
    if (th.cur && th.list.some(x => x.name === th.cur) && $('#ui-preset-update-button').length) {
        await thUpdate();
        toastr.success(`保存了，也存进了主题「${th.cur}」。原来的 CSS 放在回收站`);
    } else {
        toastr.success('保存了，原来的放在回收站');
        bzThemeCheck();
    }
}

function bzToggleHalf() {
    bz.half = !bz.half;
    $('#rs_overlay').toggleClass('rs_half', bz.half);
    $('#rs_panel').css('--rs-half', `${BZ_HALF_DVH}dvh`);
    bzBar();
}

function bzDeclsIn(b, text, base, at, out, all = false, parent = '') {
    bzItems(text).forEach(it => {
        if (it.t !== 'r' || it.open < 0) return;
        const body0 = it.s + it.open + 1;
        const body = text.slice(body0, it.e - 1);
        if (it.head.startsWith('@')) {
            if (/^@(?:media|supports|container|layer|document|scope)\b/i.test(it.head)) {
                const context = [at, it.head.replace(/\s+/g, ' ')].filter(Boolean).join(' · ');
                bzDeclsIn(b, body, base + body0, context, out, all, parent);
                return;
            }
            if (!all || !/^@font-face\b/i.test(it.head)) return;
        }
        const head = it.head.replace(/\s+/g, ' ');
        const sel = parent ? `${parent} → ${head}` : head;
        let q = '';
        let paren = 0;
        let depth = 0;
        let st = 0;
        const flush = end => {
            const raw = body.slice(st, end);
            const m = raw.match(all
                ? /^(\s*)([-\w]+)(\s*:\s*)([\s\S]*?)(\s*)$/
                : /^(\s*)(--[^\s:;{}]+)(\s*:\s*)([\s\S]*?)(\s*)$/);
            if (m) {
                const imp = m[4].match(/\s*!important$/i);
                const val = imp ? m[4].slice(0, imp.index) : m[4];
                const vs = base + body0 + st + m[1].length + m[2].length + m[3].length;
                out.push({ name: m[2], value: val, imp: !!imp, b, sel, at, vs, ve: vs + val.length });
            }
            st = end + 1;
        };
        for (let i = 0; i < body.length; i++) {
            const ch = body[i];
            if (q) {
                if (ch === '\\') i++;
                else if (ch === q) q = '';
            } else if (ch === '"' || ch === "'") q = ch;
            else if (ch === '/' && body[i + 1] === '*') {
                const e = body.indexOf('*/', i + 2);
                if (body.slice(st, i).trim() === '') st = e < 0 ? body.length : e + 2;
                i = (e < 0 ? body.length : e + 2) - 1;
            } else if (ch === '(') paren++;
            else if (ch === ')') paren = Math.max(0, paren - 1);
            else if (paren) continue;
            else if (ch === '{') depth++;
            else if (ch === '}') {
                depth = Math.max(0, depth - 1);
                if (!depth) {
                    if (all) bzDeclsIn(b, body.slice(st, i + 1), base + body0 + st, at, out, all, sel);
                    st = i + 1;
                }
            } else if (ch === ';' && !depth) flush(i);
        }
        if (!depth && body.slice(st).trim()) flush(body.length);
    });
    return out;
}

const bzDecls = b => bzDeclsIn(b, b.text, 0, '', []);
const bzIsRoot = sel => sel.split(',').some(x => x.trim() === ':root');

function bzVars() {
    const all = bz.blocks.filter(b => !b.off).flatMap(bzDecls);
    const map = new Map();
    all.forEach(d => {
        const key = `${d.at}\u0001${d.sel}\u0001${d.name}`;
        const x = map.get(key) || { key, name: d.name, sel: d.sel, at: d.at, n: 0 };
        x.n++;
        x.d = d;
        map.set(key, x);
    });
    return [...map.values()];
}

function bzVarKind(name, v) {
    const t = v.trim();
    if (/^url\(/i.test(t)) return 'img';
    if (/^-?\d*\.?\d+(?:px|em|rem|%|vh|vw|dvh|svh|pt|ch|vmin|vmax)?$/i.test(t)) return 'num';
    if (!/^(?:inherit|initial|unset|revert|none|auto|currentcolor)$/i.test(t) && rtParse(t)) return 'color';
    if (/font|family|字体/i.test(name)) return 'font';
    return 'text';
}

function bzNumRange(v) {
    const m = v.trim().match(/^(-?\d*\.?\d+)([a-z%]*)$/i);
    const n = Number(m[1]);
    const u = m[2].toLowerCase();
    if (u === 'px' || u === 'pt') return { n, u, min: Math.min(0, n), max: Math.max(100, Math.ceil(Math.abs(n) * 2)), step: 1 };
    if (u === '%' || /^(?:vh|vw|dvh|svh|vmin|vmax)$/.test(u)) return { n, u, min: Math.min(0, n), max: Math.max(100, Math.ceil(n)), step: 1 };
    if (u) return { n, u, min: Math.min(0, n), max: Math.max(4, Math.ceil(Math.abs(n) * 2)), step: 0.05 };
    return Math.abs(n) <= 1 ? { n, u, min: Math.min(0, n), max: 1, step: 0.01 } : { n, u, min: Math.min(0, n), max: Math.max(10, Math.ceil(Math.abs(n) * 2)), step: 0.1 };
}

function bzRootRender() {
    const q = bz.rq.trim().toLowerCase();
    const vars = bzVars();
    const $m = $('#rs_panel .rs_bz_main');
    if (!$m.find('.rs_bz_rq').length) {
        $m.html(`<div class="rs_pz_filter"><input type="text" class="rs_bz_rq" placeholder="搜变量名、值、选择器"></div><div class="rs_pz_list rs_bz_vars"></div>
<div class="rs_bz_foot rs_bz_addvar"><input type="text" class="rs_bz_nn" placeholder="--新变量名"><input type="text" class="rs_bz_nv" placeholder="值"><span class="rs_pz_card_btn rs_bz_addv">加上</span></div>
<div class="rs_bz_foot"><span class="rs_pz_card_btn rs_bz_theme">${bz.themeAdd ? '收起主题颜色' : '覆盖酒馆主题颜色'}</span></div><div class="rs_bz_themebox"></div>`);
        $m.find('.rs_bz_rq').val(bz.rq);
    }
    const rows = vars.filter(x => !q || `${x.name} ${x.sel} ${x.d.value}`.toLowerCase().includes(q)).map(x => {
        const v = x.d.value;
        const k = bzVarKind(x.name, v);
        let ctl = '';
        if (k === 'color') ctl = `<span class="rs_rx_sw rs_bz_vsw" style="--c:${escapeHtml(v)}"></span>`;
        else if (k === 'num') {
            const r = bzNumRange(v);
            ctl = `<input type="range" class="rs_bz_vr" min="${r.min}" max="${r.max}" step="${r.step}" value="${r.n}" data-u="${r.u}">`;
        } else if (k === 'img') {
            const u = v.trim().match(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^'"\s)]+))\s*\)/i);
            const src = u ? (u[1] || u[2] || u[3]) : '';
            ctl = `<span class="rs_bz_vimg" role="button" title="换图" style="background-image:url(&quot;${escapeHtml(src.replace(/"/g, '%22'))}&quot;)"></span>`;
        }
        if (k === 'font') ctl = '';
        if (k === 'text') ctl = rtColorHits(v).map((h, i) => `<span class="rs_rx_sw rs_bz_vcsw" data-ci="${i}" style="--c:${escapeHtml(h.s)}" title="改这个颜色"></span>`).join('');
        const where = [x.at, bzIsRoot(x.sel) ? '' : x.sel].filter(Boolean).join(' ');
        const ta = k === 'text' && (v.length > 40 || v.includes('\n'));
        return `<div class="rs_bz_var" data-n="${escapeHtml(x.key)}" data-k="${k}"><div class="rs_bz_vname"><code>${escapeHtml(x.name)}</code><span class="rs_pz_cat_tag">${{ color: '颜色', num: '尺寸', img: '图片', font: '字体', text: /^["']/.test(v.trim()) ? '文案' : '其他' }[k]}</span>${x.n > 1 ? `<span class="rs_pz_cat_tag" title="写了 ${x.n} 次，最后一次生效">×${x.n}</span>` : ''}${x.d.imp ? '<span class="rs_pz_cat_tag">!important</span>' : ''}<span class="rs_bz_vfrom">${escapeHtml(x.d.b.name)}</span></div>${where ? `<div class="rs_bz_vwhere">${escapeHtml(where)}</div>` : ''}<div class="rs_bz_vctl">${ctl}${ta ? `<textarea class="rs_bz_vin" rows="3" spellcheck="false" autocapitalize="off">${escapeHtml(v)}</textarea>` : `<input type="text" class="rs_bz_vin" value="${escapeHtml(v)}" spellcheck="false" autocapitalize="off"${k === 'font' ? ' list="rs_bz_fontlist"' : ''}>`}</div></div>`;
    }).join('');
    $m.find('.rs_bz_vars').html((rows || `<div class="rs_empty">${q ? '没找到' : '自定义 CSS 里还没有变量（--开头的）。下面可以在 :root 里加一个，或者把酒馆主题颜色拿过来改'}</div>`) + `<datalist id="rs_bz_fontlist">${tfFonts().map(f => `<option value="&quot;${escapeHtml(f.name)}&quot;">`).join('')}</datalist>`);
    $m.find('.rs_bz_vars .rs_rx_ithumb').on('error', function () { this.classList.add('rs_bad'); });
    $m.find('.rs_bz_theme').text(bz.themeAdd ? '收起主题颜色' : '覆盖酒馆主题颜色');
    const have = new Set(vars.map(x => x.name));
    const root = getComputedStyle(document.documentElement);
    $m.find('.rs_bz_themebox').html(bz.themeAdd ? `<div class="rs_set_note">点一个加进 :root，带 !important 才能盖过主题设置</div><div class="rs_pz_cats rs_on">${CP_THEME_VARS.map(([v, t]) => `<span class="rs_chip${have.has(v) ? ' rs_off' : ''}" data-v="${v}" data-c="${escapeHtml(root.getPropertyValue(v).trim())}">${t}</span>`).join('')}</div>` : '');
}

function bzVarSet(key, value, live) {
    const x = bzVars().find(y => y.key === key);
    if (!x) return false;
    const v = String(value);
    if (x.d.value === v) return true;
    if (!live || !bz.varLive) bzPush();
    bz.varLive = !!live;
    const b = x.d.b;
    b.text = b.text.slice(0, x.d.vs) + v + b.text.slice(x.d.ve);
    bzChanged();
    return true;
}

function bzVarRow(row) {
    const x = bzVars().find(y => y.key === row.dataset.n);
    if (!x) return;
    const v = x.d.value;
    $(row).find('.rs_bz_vin').not(':focus').val(v);
    $(row).find('.rs_bz_vsw').css('--c', v);
}

function bzVarAdd(name, value, imp) {
    name = String(name || '').trim();
    value = String(value ?? '').trim();
    if (!/^--[^\s:;{}]+$/.test(name)) return toastr.warning('变量名要以 -- 开头，不能有空格和 : ; { }');
    if (!value) return toastr.warning('值不能空着');
    if (bzVars().some(x => x.name === name && !x.at && bzIsRoot(x.sel))) return toastr.info('已经有这个变量了');
    bzPush();
    const decl = `  ${name}: ${value}${imp ? ' !important' : ''};`;
    const roots = bz.blocks.filter(b => !b.off).flatMap(b => bzItems(b.text).filter(it => it.t === 'r' && it.open >= 0 && bzIsRoot(it.head)).map(it => ({ b, it })));
    const last = roots[roots.length - 1];
    if (last) {
        const close = last.it.e - 1;
        last.b.text = `${last.b.text.slice(0, close).replace(/\s*$/, '')}\n${decl}\n${last.b.text.slice(close)}`;
    } else {
        bz.blocks.push(bzNewBlock(bzUniqueName('全局变量'), `:root {\n${decl}\n}`));
    }
    bzChanged();
    bzRootRender();
    return true;
}

const TY_BLOCK = '插件·排版';
const TF_BLOCK = '插件·字体';
const TFF_BLOCK = '插件·字体文件';
const TF_OWN = new Set([TF_BLOCK, TFF_BLOCK]);
const TY_ROLES = [['say', '“对话”', '引号里的话'], ['think', '（括号）', '括号里的字，比如心理描写']];
const TY_MD = [['act', '斜体', '*星号*包着的字', ':is(em, i)'], ['bold', '粗体', '**两个星号**包着的字', ':is(strong, b)'], ['title', '标题', '# 开头的行', ':is(h1, h2, h3, h4, h5, h6)'], ['u', '下划线', '__两个下划线__', 'u'], ['del', '删除线', '~~两个波浪号~~', ':is(del, s)'], ['quote', '引用块', '> 开头的行', 'blockquote'], ['code', '代码', '`反引号`包着的字', 'code']];
const tyFontKey = r => r === 'title' ? 'font-title' : `${r}-font`;
const TY_THINK_MARKS = ['（）', '()', '【】', '[]', '〈〉', '《》'];
const TY_SAY_MARKS = ['「」', '『』'];
const TY_STEPS = [['size', '字号', 8, 36, 1, 'px', 16], ['lh', '行高', 0.8, 3, 0.1, '', 1.5], ['gap', '段间距', 0, 3, 0.25, 'em', 0.5], ['indent', '首行缩进', -2, 4, 0.5, 'em', 0], ['ls', '字间距', -0.1, 0.3, 0.02, 'em', 0]];
const TY_PARAGRAPH = { 'font-size': '字号', 'line-height': '行高', margin: '段间距', 'margin-block': '段间距', 'margin-top': '上段距', 'margin-bottom': '下段距', 'margin-block-start': '上段距', 'margin-block-end': '下段距', 'text-indent': '首行缩进', 'letter-spacing': '字间距', 'word-spacing': '词间距', 'text-align': '对齐' };
const TY_INLINE_TEXT = { 'font-weight': '字重', 'font-style': '字形', 'text-decoration': '装饰线', 'text-decoration-line': '装饰线', 'text-transform': '文字变换' };
const TF_PROPERTIES = { font: '字体简写', 'font-family': '字体' };
const tfIsText = ({ sel }) => sel.split(',').some(selector => {
    const path = selector.trim();
    const target = path.split(/\s+→\s+|\s+|[>+~]/).filter(Boolean).at(-1) || '';
    if (/^(?:html|body|:root|\.mes_text|\.markdown)$/i.test(path)) return true;
    if (!/^(?:&)?(?:\.mes_text|\.markdown|\.rsty-(?:say|think)|p|h[1-6]|q|blockquote|strong|b|em|i|code|pre|li)(?:$|[.#:[\])])/i.test(target)) return false;
    return path === target || /\.(?:mes_text|markdown)\b/.test(path) || /#chat\b/.test(path);
});
const TY_SKIP = 'q, code, pre, script, style, textarea, .rsty-think, .rsty-say, .rs_inline_box';
const TY_FONT_EXT = /\.(?:ttf|otf|woff2?)(?:[?#]|$)/i;
const TY_SAMPLE = '<p>他推开门，屋里没开灯。</p><p>“你怎么才来？”她问。（他身上有雨的味道。）</p><p><em>她伸手把灯打开了。</em></p><h4>小标题</h4>';
const TF_SAMPLE = '<p>他推开门，屋里没开灯。</p><p>“你怎么才来？”她问。（他身上有雨的味道。）</p><p><em>她伸手把灯打开了。</em><strong>灯是暖的。</strong></p><h4>小标题</h4><blockquote>备忘：<u>周三</u>还伞，<del>别忘了</del></blockquote><p>门牌上写着 <code>B-302</code>。</p>';
const tyOf = (st, k) => st[k] ?? '';

function tyState() {
    const st = {};
    bz.blocks.filter(b => b.name === TY_BLOCK).flatMap(bzDecls).forEach(d => {
        if (d.name.startsWith('--rsty-')) st[d.name.slice(7)] = d.value.trim();
    });
    return st;
}

function tyCss(st) {
    const keys = Object.keys(st).filter(k => st[k] !== '');
    if (!keys.length) return '';
    const v = k => `var(--rsty-${k})`;
    const rule = (sel, map) => {
        const body = Object.entries(map).filter(([k]) => st[k]).map(([k, prop]) => `  ${prop}: ${v(k)};`);
        return body.length ? `${sel} {\n${body.join('\n')}\n}` : '';
    };
    const roleSel = {
        say: '#chat .mes_text q, #chat .mes_text .rsty-say, .rsty-sample q, .rsty-sample .rsty-say',
        think: '#chat .mes_text .rsty-think, .rsty-sample .rsty-think',
    };
    TY_MD.forEach(([r, , , tag]) => { roleSel[r] = `#chat .mes_text ${tag}, .rsty-sample ${tag}`; });
    const parts = [
        `:root {\n${keys.map(k => `  --rsty-${k}: ${st[k]};`).join('\n')}\n}`,
        rule('#chat .mes_text, .rsty-sample', { size: 'font-size', lh: 'line-height', ls: 'letter-spacing', 'font-body': 'font-family', 'body-color': 'color', 'paper-color': 'background-color', 'paper-image': 'background-image' }),
        rule('#chat .mes_text p, .rsty-sample p', { gap: 'margin-bottom', indent: 'text-indent' }),
        ...[...TY_ROLES, ...TY_MD].map(([r]) => rule(roleSel[r], { [`${r}-color`]: 'color', [`${r}-weight`]: 'font-weight', [`${r}-style`]: 'font-style', [tyFontKey(r)]: 'font-family' })),
    ];
    {
        ['c', 'u'].forEach(r => {
            const at = st[`bubble-${r}-at`];
            const rgb = st[`bubble-${r}-rgb`];
            if (!at || !rgb || !(st[`bubble-${r}`] || st.bubble)) return;
            const [cls, pseudo = ''] = at.split('::');
            const base = `#chat .mes[is_user="${r === 'u'}"]`;
            const sel = `${cls === 'mes' ? base : `${base} .${cls}`}${pseudo ? `::${pseudo}` : ''}`;
            const a0 = parseFloat(st[`bubble-${r}-a`]) || 1;
            parts.push(`${sel} {\n  background-color: rgb(${rgb} / calc(var(--rsty-bubble-${r}, var(--rsty-bubble, 1)) * ${a0})) !important;\n}`);
        });
    }
    if (st['paper-image']) parts.push('#chat .mes_text, .rsty-sample { background-size: cover; background-position: center; background-repeat: no-repeat; }');
    if (st.gap) parts.push('#chat .mes_text p, .rsty-sample p {\n  margin-top: 0;\n}');
    return parts.filter(Boolean).join('\n');
}

function tySet(k, val, live) {
    tySetMany({ [k]: val }, live);
}

function tySetMany(map, live) {
    const st = tyState();
    const changes = Object.entries(map).map(([k, val]) => [k, val === null || val === undefined || val === '' ? '' : String(val)]).filter(([k, next]) => tyOf(st, k) !== next);
    if (!changes.length) return;
    if (!live || !bz.varLive) bzPush();
    bz.varLive = !!live;
    changes.forEach(([k, next]) => {
        if (next) st[k] = next;
        else delete st[k];
    });
    const css = tyCss(st);
    const at = bz.blocks.findIndex(b => b.name === TY_BLOCK);
    if (!css) {
        bz.blocks = bz.blocks.filter(b => b.name !== TY_BLOCK);
    } else if (at < 0) {
        bz.blocks.push(bzNewBlock(TY_BLOCK, css));
    } else {
        bz.blocks[at].text = css;
        bz.blocks[at].off = false;
        bz.blocks = bz.blocks.filter((b, i) => b.name !== TY_BLOCK || i === at);
    }
    bzChanged();
}

function tyMarks(k) {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(`--rsty-${k}-marks`).trim().replace(/^["']|["']$/g, '');
    const out = [];
    for (let i = 0; i + 1 < raw.length; i += 2) out.push([raw[i], raw[i + 1]]);
    return out;
}

const tyEsc = s => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

function tyRegex() {
    const alt = pairs => pairs.map(([o, c]) => `${tyEsc(o)}[^${tyEsc(o)}${tyEsc(c)}\\n]{1,400}${tyEsc(c)}`).join('|') || '(?!)';
    const think = tyMarks('think');
    const say = tyMarks('say');
    return think.length || say.length ? new RegExp(`(${alt(think)})|(${alt(say)})`, 'g') : null;
}

function tyWrap(el, re = tyRegex()) {
    if (!el || !re) return;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement?.closest(TY_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const nodes = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim()) nodes.push(n);
    nodes.forEach(n => {
        re.lastIndex = 0;
        const text = n.data;
        let m;
        let last = 0;
        const frag = document.createDocumentFragment();
        while ((m = re.exec(text))) {
            if (m.index > last) frag.append(text.slice(last, m.index));
            const span = document.createElement('span');
            span.className = m[1] ? 'rsty-think' : 'rsty-say';
            span.textContent = m[0];
            frag.append(span);
            last = m.index + m[0].length;
        }
        if (!last) return;
        if (last < text.length) frag.append(text.slice(last));
        n.replaceWith(frag);
    });
}

let tyWrapSrc = null;

function tyRewrapAll() {
    const re = tyRegex();
    const src = re ? re.source : '';
    if (src === tyWrapSrc) return;
    tyWrapSrc = src;
    document.querySelectorAll('#chat .mes_text, .rsty-sample').forEach(el => {
        if (el.querySelector('.rsty-think, .rsty-say')) {
            el.querySelectorAll('.rsty-think, .rsty-say').forEach(s => s.replaceWith(...s.childNodes));
            el.normalize();
        }
        tyWrap(el, re);
    });
}

function tyFontPick(st, k, fonts, empty, extra = '') {
    const cur = tyOf(st, k).replace(/^["']|["'].*$/g, '');
    return `<select class="text_pole rs_tf_use${extra}" data-k="${k}"><option value="">${empty}</option>${fonts.map(f => `<option value="${escapeHtml(f.name)}"${f.name === cur ? ' selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}${cur && !fonts.some(f => f.name === cur) ? `<option value="${escapeHtml(cur)}" selected>${escapeHtml(cur)}</option>` : ''}</select>`;
}

function tyStepHtml(st, [k, label, , , , unit, start]) {
    const cur = tyOf(st, k);
    const n = parseFloat(cur);
    return `<div class="rs_tf_li${cur ? ' rs_on' : ''}"><span class="rs_tf_lab">${label}</span><span class="rs_tf_step" data-k="${k}"><button type="button" class="rs_tf_dec" aria-label="减小">−</button><input type="text" inputmode="decimal" class="rs_tf_val" value="${Number.isFinite(n) ? n : ''}" placeholder="${start}" aria-label="${label}"><span class="rs_tf_unit">${unit}</span><button type="button" class="rs_tf_inc" aria-label="加大">+</button></span><button type="button" class="rs_tf_reset" data-k="${k}"${cur ? '' : ' hidden'} aria-label="恢复默认"><i class="fa-solid fa-rotate-left"></i></button></div>`;
}

function tyStepSet(k, n) {
    const d = TY_STEPS.find(x => x[0] === k);
    if (!d) return;
    const [, , min, max, step, unit] = d;
    if (!Number.isFinite(n)) return tySet(k, '');
    const v = Math.min(max, Math.max(min, Math.round(n / step) * step));
    tySet(k, `${+v.toFixed(3)}${unit}`);
    if (k === 'indent') setTimeout(indentSplitAll, 50);
}

function tyStepShow(k) {
    const box = document.querySelector(`#rs_panel .rs_tf_step[data-k="${k}"]`);
    if (!box) return;
    const cur = tyOf(tyState(), k);
    const n = parseFloat(cur);
    const inp = box.querySelector('.rs_tf_val');
    if (document.activeElement !== inp) inp.value = Number.isFinite(n) ? String(n) : '';
    const row = box.closest('.rs_tf_li');
    row.classList.toggle('rs_on', !!cur);
    row.querySelector('.rs_tf_reset').hidden = !cur;
}

function tyStepBy(k, dir) {
    const d = TY_STEPS.find(x => x[0] === k);
    if (!d) return;
    const n = parseFloat(tyOf(tyState(), k));
    tyStepSet(k, (Number.isFinite(n) ? n : d[6]) + dir * d[4]);
}

function tyMdRowHtml(st, [r, label, hint], fonts) {
    const color = tyOf(st, `${r}-color`);
    const tri = (k, on, txt) => {
        const cur = tyOf(st, `${r}-${k}`);
        const cls = cur === on ? ' rs_on' : cur === 'normal' ? ' rs_no' : '';
        const tip = `${txt}：${cur === on ? '加' : cur === 'normal' ? '去掉' : '跟随主题'}（点一下切换）`;
        return `<button type="button" class="rs_tf_tri rs_ty_tri${cls}" data-k="${r}-${k}" data-on="${on}" title="${tip}" aria-label="${tip}">${k === 'weight' ? 'B' : 'I'}</button>`;
    };
    const tag = { act: 'em', bold: 'strong', title: 'b', u: 'u', del: 'del', code: 'code' }[r] || 'span';
    const marks = r === 'think' ? TY_THINK_MARKS : r === 'say' ? TY_SAY_MARKS : [];
    const curMarks = tyOf(st, `${r}-marks`).replace(/^["']|["']$/g, '');
    const has = m => {
        for (let i = 0; i + 1 < curMarks.length; i += 2) if (curMarks.slice(i, i + 2) === m) return true;
        return false;
    };
    const markRow = marks.length ? `<div class="rs_tf_li rs_tf_marks" data-r="${r}"><span class="rs_tf_hint">${r === 'think' ? '算作括号的' : '也算对话的'}</span>${marks.map(m => `<span class="rs_chip rs_ty_mark${has(m) ? ' rs_on' : ''}" data-m="${escapeHtml(m)}">${escapeHtml(m)}</span>`).join('')}</div>` : '';
    return `<div class="rs_tf_li rs_tf_md" data-r="${r}" title="${escapeHtml(hint)}"><span class="rs_tf_lab"><${tag} class="rs_tf_mdname">${label}</${tag}></span><span class="rs_tf_mdctl"><span class="rs_tf_swbox"><button type="button" class="rs_rx_sw rs_ty_sw" data-k="${r}-color" style="--c:${escapeHtml(color || 'transparent')}" aria-label="${label}颜色"></button>${color ? `<button type="button" class="rs_tf_swclr rs_ty_clr" data-k="${r}-color" aria-label="颜色跟随主题">×</button>` : ''}</span>${tri('weight', 'bold', '粗体')}${tri('style', 'italic', '斜体')}${tyFontPick(st, tyFontKey(r), fonts, '默认', ' rs_tf_mdfont')}</span></div>${markRow}`;
}

const BUBBLE_PARTS = ['mes_text', 'mes_block', 'mes'];

function bubbleFind(user) {
    const list = document.querySelectorAll(`#chat .mes[is_user="${user}"]`);
    const mes = list[list.length - 1];
    if (!mes) return null;
    for (const cls of BUBBLE_PARTS) {
        const el = cls === 'mes' ? mes : mes.querySelector(`:scope .${cls}`);
        if (!el) continue;
        for (const pseudo of ['', 'before', 'after']) {
            const cs = getComputedStyle(el, pseudo ? `::${pseudo}` : null);
            if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
            const m = cs.backgroundColor.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?/);
            if (!m) continue;
            const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
            if (a < 0.3) continue;
            return { at: pseudo ? `${cls}::${pseudo}` : cls, rgb: `${m[1]} ${m[2]} ${m[3]}`, a: +a.toFixed(3) };
        }
    }
    return null;
}

function tyBubble(r, v, live) {
    const st = tyState();
    const map = { [`bubble-${r}`]: v >= 100 ? '' : String(+(v / 100).toFixed(2)) };
    if (st.bubble) {
        map.bubble = '';
        const o = r === 'c' ? 'u' : 'c';
        if (!st[`bubble-${o}`] && st[`bubble-${o}-at`]) map[`bubble-${o}`] = st.bubble;
    }
    if (map[`bubble-${r}`]) {
        if (!st[`bubble-${r}-at`]) {
            const f = bubbleFind(r === 'u');
            if (!f) {
                toastr.info(`当前聊天里没找到${r === 'u' ? ' u ' : '角色'}带底色的气泡，先停在有${r === 'u' ? ' u ' : '角色'}楼层的聊天里`);
                return false;
            }
            map[`bubble-${r}-at`] = f.at;
            map[`bubble-${r}-rgb`] = f.rgb;
            map[`bubble-${r}-a`] = String(f.a);
        }
    } else {
        ['at', 'rgb', 'a'].forEach(x => { map[`bubble-${r}-${x}`] = ''; });
    }
    tySetMany(map, live);
    return true;
}

function tyBubbleLive(r, v) {
    const key = `--rsty-bubble-${r}`;
    if (!tyOf(tyState(), `bubble-${r}-at`)) return tyBubble(r, v, true);
    document.documentElement.style.setProperty(key, String(+(v / 100).toFixed(2)));
    return true;
}

function tyBubbleHtml(st) {
    const row = (r, label) => {
        const raw = tyOf(st, `bubble-${r}`) || (tyOf(st, `bubble-${r}-at`) ? tyOf(st, 'bubble') : '');
        const v = Math.round((parseFloat(raw) || 1) * 100);
        return `<div class="rs_ty_bubble_row"><span>${label}</span><input type="range" class="rs_set_rng rs_ty_bubble" data-r="${r}" min="0" max="100" step="1" value="${v}"><b>${v}%</b>${raw ? `<button type="button" class="rs_plain_action rs_ty_bubble_clr" data-r="${r}">恢复</button>` : ''}</div>`;
    };
    return `<div class="rs_ty_role rs_ty_bubble_box">
      <div class="rs_ty_rh"><b>气泡不透明度</b></div>
      ${row('c', '角色')}${row('u', 'u')}
    </div>`;
}

function tyAppearanceHtml(st) {
    const colors = [['paper-color', '底色']];
    const image = tyOf(st, 'paper-image');
    const source = image.match(/^url\("([^"]+)"\)$/i)?.[1] || '';
    const url = source.startsWith('data:') ? '' : source;
    return `<div class="rs_ty_role">
      <div class="rs_ty_rh"><b>底色</b></div>
      <div class="rs_ty_look">${colors.map(([key, label]) => {
          const value = tyOf(st, key);
          return `<div><span>${label}</span><button type="button" class="rs_rx_sw rs_ty_sw" data-k="${key}" aria-label="调整${label}颜色" style="--c:${escapeHtml(value || 'transparent')}"></button>${value ? `<button type="button" class="rs_plain_action rs_ty_clr" data-k="${key}" aria-label="恢复默认${label}颜色">×</button>` : ''}</div>`;
      }).join('')}</div>
      <div class="rs_ty_rh"><b>正文底图</b></div>
      <div class="rs_ty_image">
        <input type="text" inputmode="url" class="text_pole rs_ty_image_url" aria-label="正文底图链接" placeholder="${image && !url ? '已上传图片' : '图片链接'}" value="${escapeHtml(url)}">
        <button type="button" class="rs_plain_action rs_ty_image_apply">换链接</button>
        <button type="button" class="rs_plain_action rs_ty_image_upload">传图片</button>
        ${image ? '<button type="button" class="rs_plain_action rs_ty_clr" data-k="paper-image">移除</button>' : ''}
        <input type="file" class="rs_ty_image_file" accept="image/*" hidden>
      </div>
    </div>`;
}

function tyImageUrl(input) {
    const text = String(input ?? '').trim();
    if (!text || /[\u0000-\u0020\"\\]/.test(text)) return null;
    try {
        const url = new URL(text, document.baseURI);
        if (!['http:', 'https:'].includes(url.protocol)) return null;
        return text.replace(/[()']/g, char => '%' + char.charCodeAt(0).toString(16));
    } catch { return null; }
}

function tyApplyImage(url) {
    tySet('paper-image', `url("${url}")`);
    bzRender();
}

function bzVarImgMenu(name) {
    const put = url => {
        bz.varLive = false;
        if (bzVarSet(name, `url("${url.replace(/"/g, '%22')}")`)) bzRootRender();
    };
    rsMenu(`换图 · ${name}`, [
        { t: '用剪贴板里的链接', fn: async () => {
            let t = '';
            try { t = await navigator.clipboard.readText(); } catch { }
            t = String(t || '').trim();
            if (!/^(?:https?:\/\/|data:image\/)/i.test(t)) return toastr.warning('剪贴板里不是图片链接');
            put(t);
        } },
        { t: '输入链接', fn: async () => {
            const t = String(await askInput('图片链接：', '') || '').trim();
            if (!t) return;
            if (!/^(?:https?:\/\/|\/)/i.test(t)) return toastr.warning('要以 http:// 或 https:// 开头');
            put(t);
        } },
        { t: '从相册或文件选图', fn: () => {
            const pick = ioPick('image/*');
            pick.then(async files => {
                const file = files?.[0];
                if (!file) return;
                if (!/^image\//i.test(file.type)) return toastr.warning('请选择图片文件');
                try { put(await imageToDataUrl(file, 1200, 'image/webp')); } catch { toastr.error('图片读取失败'); }
            });
        } },
    ]);
}

async function tyUploadImage(file, input) {
    if (!file) return;
    if (!/^image\//i.test(file.type)) return toastr.warning('请选择图片文件');
    const blocks = bz.blocks;
    try {
        const url = await imageToDataUrl(file, 1200, 'image/webp');
        if (state.target?.kind === 'css' && bz.tab === 'ty' && bz.blocks === blocks && input.isConnected) tyApplyImage(url);
    } catch {
        if (input.isConnected) toastr.error('图片读取失败');
    }
}

const TY_WHERE = [
    [/\.popup-button-ok/, '弹窗确定键'],
    [/\.popup-button-(?:cancel|close)/, '弹窗取消键'],
    [/\.popup-content/, '弹窗内容'],
    [/\.inline-drawer-(?:header|toggle|icon)/, '折叠栏标题'],
    [/\.inline-drawer-content/, '折叠栏内容'],
    [/\.inline-drawer/, '折叠栏'],
    [/\.character_select|\.group_select/, '角色列表条目'],
    [/\.world_entry/, '世界书条目'],
    [/#extensionsMenu|\.extensionsMenu/, '魔棒菜单'],
    [/\.options-content|#options(?![-_\w])|\.list-group/, '菜单'],
    [/\.BGSampleTitle/, '背景图名字'],
    [/\.bg_example/, '背景缩略图'],
    [/\.qr--|#qr--/, '快捷回复'],
    [/\.select2/, '下拉框'],
    [/\.checkbox_label|checkbox/, '勾选项'],
    [/\.tags?(?![-\w])/, '标签'],
    [/\.mes_reasoning/, '思维链'],
    [/(?:\.mes_text|\.mes)\b[^,]*[\s>]q\b|(?:^|[\s>])q(?![-\w])/, '引号对话'],
    [/(?:^|[\s>])(?:em|i)(?![-\w])/, '斜体'],
    [/(?:^|[\s>])(?:strong|b)(?![-\w])/, '加粗'],
    [/(?:^|[\s>])(?:u)(?![-\w])/, '下划线文字'],
    [/(?:^|[\s>])h[1-6](?![-\w])/, '标题'],
    [/blockquote/, '引用块'],
    [/(?:^|[\s>.])(?:pre|code)(?![-\w])|\.hljs/, '代码块'],
    [/(?:^|[\s>])hr(?![-\w])/, '分隔线'],
    [/(?:^|[\s>])a(?![-\w])/, '链接'],
    [/(?:^|[\s>])(?:table|td|th)(?![-\w])/, '表格'],
    [/\.name_text|\.ch_name/, '名字'],
    [/\.avatar/, '头像'],
    [/\.mesIDDisplay/, '楼层号'],
    [/\.mes_timer/, '生成用时'],
    [/\.tokenCounterDisplay/, 'token 数'],
    [/\.timestamp/, '时间'],
    [/\.mes_buttons|\.mes_button|\.extraMesButtons|\.mes_edit/, '楼层按钮'],
    [/\.swipe/, '左右切换箭头'],
    [/\.mes_text/, '正文'],
    [/\.last_mes/, '最后一楼'],
    [/\.mes_block|\.mes(?![-\w])/, '楼层气泡'],
    [/#send_textarea/, '输入框'],
    [/#send_form|#form_sheld|#send_but|#options_button|#leftSendForm|#rightSendForm/, '输入栏'],
    [/#top-bar|#top-settings-holder|\.drawer-icon|\.drawer-toggle/, '顶栏'],
    [/\.drawer-content|#left-nav-panel|#right-nav-panel/, '侧栏面板'],
    [/#chat(?![-\w])/, '聊天区'],
    [/#sheld/, '聊天窗口'],
    [/#bg1|#bg_custom/, '背景图'],
    [/\.popup|dialog/, '弹窗'],
    [/scrollbar/, '滚动条'],
    [/#toast|\.toast/, '提示气泡'],
    [/\.menu_button|(?:^|[\s>])button(?![-\w])/, '按钮'],
    [/text_pole|(?:^|[\s>])(?:input|textarea|select)(?![-\w])/, '输入控件'],
    [/^(?:body|html)(?![-\w])/, '整个页面'],
];

const TY_STATES = [
    [/:hover|:active/, '按住时'],
    [/:focus/, '选中时'],
    [/:checked|\.(?:selected|active|toggled|enabled)(?![-\w])/, '勾选后'],
    [/:disabled|\.disabled(?![-\w])/, '不能点时'],
    [/::?placeholder/, '占位文字'],
    [/::?(?:before|after)/, '装饰'],
    [/::selection/, '选中的文字'],
];
const TY_PLAIN_BOX = new Set(['楼层气泡', '聊天区', '聊天窗口', '整个页面', '正文', '最后一楼']);

function tySplit(text, isCut) {
    const out = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < text.length; i++) {
        if ('([{'.includes(text[i])) depth++;
        else if (')]}'.includes(text[i])) depth--;
        else if (!depth && isCut(text[i])) {
            out.push(text.slice(from, i));
            from = i + 1;
        }
    }
    out.push(text.slice(from));
    return out.map(x => x.trim()).filter(Boolean);
}

function tyFlatSel(sel) {
    return String(sel).split(' → ').reduce((up, own) => !up ? own
        : own.includes('&') ? own.replace(/&/g, up.includes(',') ? `:is(${up})` : up) : `${up.includes(',') ? `:is(${up})` : up} ${own}`, '');
}

function tyName(part) {
    const bits = tySplit(part, ch => /[\s>+~]/.test(ch));
    const last = bits.pop() || part;
    const known = x => TY_WHERE.find(([re]) => re.test(x))?.[1] || '';
    const who = /is_user=["']?true/.test(part) ? 'u 的' : /is_user=["']?false/.test(part) ? '角色的' : '';
    const box = bits.map(known).filter(x => x && !TY_PLAIN_BOX.has(x)).pop() || '';
    const bare = last.replace(/:not\([^)]*\)/g, '');
    const state = TY_STATES.find(([re]) => re.test(bare))?.[1] || '';
    const name = known(last.replace(/::?(?:before|after|placeholder|selection|hover|active|focus[-\w]*)/g, '')) || (/^(?:i|svg|path)\b|\.fa-|\.icon/.test(last) ? '图标' : last.slice(0, 24));
    return { who, name, box: name.startsWith(box) ? '' : box, state, raw: last };
}

function tyWhere(sel, full = false) {
    const list = [...new Set(tySplit(tyFlatSel(sel), ch => ch === ',').map(part => {
        const x = tyName(part);
        return full ? `${x.who}${x.box ? `${x.box}里的` : ''}${x.name}${x.state ? `（${x.state}）` : ''}` : x.who + x.name;
    }))];
    return list.slice(0, 2).join('、') + (list.length > 2 ? '等' : '');
}

function tyPaintName(name) {
    const n = String(name).toLowerCase();
    if (/shadow/.test(n)) return '阴影';
    if (/border|outline/.test(n)) return '边框';
    if (/background/.test(n)) return '底色';
    if (/(^|-)color$|text-fill/.test(n)) return /caret/.test(n) ? '光标' : '字色';
    return name;
}

function tyUsers(decls) {
    let all = null;
    const walk = (d, seen) => {
        if (!d.name.startsWith('--') || seen.has(d.name)) return [d];
        all ||= bz.blocks.flatMap(block => bzDeclsIn(block, block.text, 0, '', [], true));
        const users = all.filter(x => x !== d && (x.value.includes(`var(${d.name})`) || x.value.includes(`var(${d.name},`)));
        return users.length ? users.flatMap(x => walk(x, new Set([...seen, d.name]))) : [d];
    };
    return [...new Set(decls.flatMap(d => walk(d, new Set())))];
}

function tyUses(decls) {
    const labels = [...new Set(tyUsers(decls).map(x => x.name.startsWith('--') ? `变量 ${x.name}` : `${tyWhere(x.sel, true)} · ${tyPaintName(x.name)}`))];
    return labels.slice(0, 3).join('／') + (labels.length > 3 ? ` 等 ${labels.length} 处` : '');
}

function tyPeekButton() {
    return `<button type="button" class="rs_icon rs_ty_peek fa-solid fa-eye" title="看它在哪" aria-label="看它在哪"></button>`;
}

function tyFind(part, root = document) {
    let css = part.replace(/:not\(\s*:[-\w]+\s*\)/g, '').replace(/::[-\w]+(\([^)]*\))?|:(?:hover|focus-visible|focus-within|focus|active|visited|before|after)(?![-\w])/g, '').trim();
    if (!css) return [];
    if (/[>+~]$/.test(css)) css += ' *';
    try { return [...root.querySelectorAll(css)].filter(el => !el.closest('#rs_panel, #rs_ball, #rs_menu, #rs_overlay')); } catch { return []; }
}

const TY_SHELL = '#bg1, #bg_custom, #top-bar, #top-settings-holder, #sheld, #chat, #form_sheld';
const TY_VIEW_H = 240;
const TY_VIEW_KIDS = 24;

function tyCopy(node, spot) {
    if (node.nodeType === 3) return node.cloneNode();
    if (node.nodeType !== 1 || /^(?:script|iframe|video|audio|canvas|template|noscript|object|embed)$/i.test(node.localName) || node.id?.startsWith('rs_')) return null;
    const holds = node.contains(spot);
    const out = node.cloneNode();
    if (node === spot) out.setAttribute('data-rs-spot', '');
    if (node.classList.contains('drawer-content') && !holds) {
        out.classList.replace('openDrawer', 'closedDrawer');
        return out;
    }
    let kids = [...node.childNodes];
    if (node === document.body) kids = kids.filter(x => x.nodeType === 1 && (x.contains(spot) || x.matches(TY_SHELL) || x.querySelector(TY_SHELL)));
    else if (node.id === 'chat') {
        const floors = [...node.querySelectorAll(':scope > .mes')];
        const own = floors.find(x => x.contains(spot));
        kids = own ? [own] : kids.filter(x => x.contains?.(spot)).concat(floors.slice(-2));
    } else if (kids.length > TY_VIEW_KIDS && !node.closest('.mes_text')) kids = kids.filter((x, i) => i < TY_VIEW_KIDS || x.contains(spot));
    for (const kid of kids) {
        const copy = tyCopy(kid, spot);
        if (copy) out.append(copy);
    }
    return out;
}

function tyOpenUp(el) {
    const win = el.ownerDocument.defaultView;
    for (let up = el; up && up !== el.ownerDocument.body; up = up.parentElement) {
        if (up.classList.contains('closedDrawer')) up.classList.replace('closedDrawer', 'openDrawer');
        if (win.getComputedStyle(up).display !== 'none') continue;
        up.style.removeProperty('display');
        if (win.getComputedStyle(up).display === 'none') up.style.setProperty('display', 'block', 'important');
    }
}

function tySamples(doc) {
    const text = '<h1>大标题</h1><h3>小标题</h3><p>正文，<q>“引号里的话”</q>，<em>斜体</em>，<strong>加粗</strong>，<u>下划线</u>，<a href="#">链接</a>。</p><blockquote>引用块</blockquote><hr><pre><code>代码块</code></pre><table><tr><th>表头</th><td>表格</td></tr></table>';
    const floor = document.querySelector('#chat .mes:last-of-type') || document.querySelector('#chat .mes');
    return [
        () => {
            const pop = document.getElementById('popup_template')?.content.querySelector('.popup');
            if (!pop) return null;
            const out = doc.importNode(pop, true);
            out.querySelector('.popup-content').innerHTML = '<h3>弹窗示例</h3><div>弹窗里的文字</div>';
            out.querySelectorAll('.popup-crop-wrap').forEach(x => x.remove());
            out.setAttribute('open', '');
            return out;
        },
        () => {
            const out = doc.createElement('div');
            out.id = 'toast-container';
            out.className = 'toast-top-center';
            out.innerHTML = '<div class="toast toast-info" style="display:block"><div class="toast-title">提示示例</div><div class="toast-message">提示里的文字</div></div>';
            return out;
        },
        () => {
            const copy = floor && doc.adoptNode(tyCopy(floor, floor));
            const body = copy?.querySelector('.mes_text');
            if (!body) return null;
            body.innerHTML = text;
            copy.removeAttribute('data-rs-spot');
            return copy;
        },
    ];
}

async function tyFrame(box, spot) {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('scrolling', 'no');
    frame.tabIndex = -1;
    frame.style.width = `${innerWidth}px`;
    frame.style.height = `${innerHeight}px`;
    const attrs = el => [...el.attributes].map(x => ` ${x.name}="${escapeHtml(x.value)}"`).join('');
    const sheets = [...document.querySelectorAll('link[rel~="stylesheet"], style')].map(el => el.outerHTML).join('');
    frame.srcdoc = `<!doctype html><html${attrs(document.documentElement)}><head><base href="${escapeHtml(document.baseURI)}">${sheets}<style>*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}html,body{overflow:hidden!important}</style></head><body${attrs(document.body)}></body></html>`;
    await new Promise(resolve => {
        frame.onload = resolve;
        setTimeout(resolve, 3000);
        box.replaceChildren(frame);
    });
    const doc = frame.contentDocument;
    if (!doc?.body) return null;
    const page = tyCopy(document.body, spot);
    doc.body.append(...page.childNodes);
    return { frame, doc };
}

let tyView = null;

function tyViewClose() {
    if (!tyView) return;
    clearInterval(tyView.timer);
    tyView.box.remove();
    tyView = null;
}

async function tyShow(button) {
    const again = tyView?.button === button;
    tyViewClose();
    if (again) return;
    const rule = button.closest('.rs_ty_rule');
    let css = [];
    let users;
    if (rule) {
        const d = bzDeclsIn(bz.blocks[Number(rule.dataset.block)], bz.blocks[Number(rule.dataset.block)].text, 0, '', [], true)[Number(rule.dataset.order)];
        users = d ? [d] : [];
    } else {
        const image = !!button.closest('.rs_ty_asset_image');
        const target = tyCssTarget(image ? button : button.parentElement.querySelector('.rs_ty_asset_color'), image ? 'image' : 'color');
        if (!target) return;
        users = tyUsers(target.group.ords.map(n => target.hits[n].d)).filter(d => !d.name.startsWith('--'));
        const paint = image ? `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#ff00ff"/></svg>')}` : '#ff00ff';
        css = [bzText(), bzJoin(bz.blocks.map(block => block === target.block
            ? { ...block, text: rtSwap(target.original, target.hits, target.group.ords, paint) } : block))];
    }
    const spots = [];
    for (const d of users) {
        for (const part of tySplit(tyFlatSel(d.sel), ch => ch === ',')) {
            const label = `${tyWhere(part, true)} · ${tyPaintName(d.name)}`;
            if (spots.length < 8 && !spots.some(x => x.label === label)) spots.push({ part, label, d, state: tyName(part).state });
        }
    }
    const box = document.createElement('div');
    box.className = 'rs_ty_view';
    box.innerHTML = `<div class="rs_ty_view_tabs">${spots.map((x, i) => `<span class="rs_chip" data-i="${i}">${escapeHtml(x.label)}</span>`).join('')}</div><div class="rs_ty_view_box"></div><div class="rs_ty_view_note"></div>`;
    (rule ? rule.querySelector('.rs_ty_rule_title') : button.closest('.rs_ty_color_row')).after(box);
    const me = tyView = { button, box, timer: 0 };
    const draw = i => tyViewDraw(me, spots[i], css).catch(error => {
        console.warn('[重生成拼接] 位置预览失败', error);
        if (tyView === me) box.querySelector('.rs_ty_view_note').textContent = '画不出来';
    });
    box.querySelector('.rs_ty_view_tabs').addEventListener('click', e => {
        const chip = e.target.closest('.rs_chip');
        if (chip) draw(Number(chip.dataset.i));
    });
    if (!spots.length) {
        box.querySelector('.rs_ty_view_note').textContent = 'CSS 里没有地方用到它';
        return;
    }
    let first = 0;
    const live = spots.findIndex(x => tyFind(x.part).some(el => el.closest('#chat .mes, #form_sheld')));
    if (live > 0) first = live;
    await draw(first);
}

async function tyViewDraw(me, spot, css) {
    clearInterval(me.timer);
    const turn = me.turn = (me.turn || 0) + 1;
    const stale = () => tyView !== me || me.turn !== turn;
    const view = me.box.querySelector('.rs_ty_view_box');
    const note = me.box.querySelector('.rs_ty_view_note');
    me.box.querySelectorAll('.rs_chip').forEach(x => x.classList.toggle('rs_on', x.textContent === spot.label));
    note.textContent = '正在画…';
    const found = tyFind(spot.part);
    const real = found.filter(el => el.checkVisibility?.() !== false).at(-1) || found.at(-1) || null;
    const made = await tyFrame(view, real);
    if (stale()) return;
    if (!made) {
        note.textContent = '画不出来';
        return;
    }
    const { frame, doc } = made;
    let el = doc.querySelector('[data-rs-spot]');
    let says = '';
    if (!el) {
        for (const make of tySamples(doc)) {
            const item = make();
            if (!item) continue;
            (item.classList.contains('mes') ? doc.getElementById('chat') || doc.body : doc.body).append(item);
            const inside = tyFind(spot.part, doc).filter(x => item.contains(x));
            if (inside.length) {
                el = inside[0];
                if (item.classList.contains('mes')) doc.querySelectorAll('#chat > .mes').forEach(x => { if (x !== item) x.remove(); });
                says = '现在页面上没有，这是示例';
                break;
            }
            item.remove();
        }
    }
    if (!el && /^(?:html|body|:root|\*)/.test(spot.part)) el = doc.body;
    if (!el) {
        view.replaceChildren();
        note.textContent = '现在页面上没有它，要等它出现才画得出来';
        return;
    }
    el.setAttribute('data-rs-spot', '');
    tyOpenUp(el);
    for (let up = el.parentElement; up && up !== doc.body; up = up.parentElement) {
        if (up.scrollHeight <= up.clientHeight + 2) continue;
        const r = el.getBoundingClientRect();
        const q = up.getBoundingClientRect();
        up.scrollTop += r.top - q.top - Math.max(0, (up.clientHeight - r.height) / 2);
    }
    const extra = doc.createElement('style');
    doc.head.append(extra);
    let custom = doc.getElementById('custom-style');
    if (!custom) {
        custom = doc.createElement('style');
        doc.head.append(custom);
        custom.textContent = bzText();
    }
    const forced = /按住|选中时|勾选后|不能点/.test(spot.state);
    const show = `[data-rs-spot]{${spot.d.name}:${spot.d.value} !important}`;
    let on = false;
    const flip = () => {
        if (!me.box.isConnected) return tyView === me ? tyViewClose() : clearInterval(me.timer);
        on = !on;
        if (forced) extra.textContent = on ? show : '';
        else if (css.length) custom.textContent = css[on ? 1 : 0];
    };
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) {
        view.replaceChildren();
        note.textContent = '它现在显示不出来，可能被这份美化藏起来了';
        return;
    }
    const left = Math.max(1, r.left - 5);
    const top = Math.max(1, r.top - 5);
    const right = Math.min(innerWidth - 1, r.right + 5);
    const bottom = Math.min(innerHeight - 1, r.bottom + 5);
    const mark = doc.createElement('div');
    mark.setAttribute('style', `all:initial;position:fixed;z-index:2147483647;box-sizing:border-box;left:${left}px;top:${top}px;width:${Math.max(8, right - left)}px;height:${Math.max(8, bottom - top)}px;border:3px solid #ff2d55;border-radius:6px;box-shadow:0 0 0 1px #fff;pointer-events:none`);
    doc.body.append(mark);
    const wide = view.clientWidth;
    const k = Math.max(TY_VIEW_H / innerHeight, Math.min(wide / innerWidth, TY_VIEW_H / (bottom - top + 60)));
    const x = Math.max(0, (wide - innerWidth * k) / 2);
    const y = Math.min(0, Math.max(TY_VIEW_H - innerHeight * k, TY_VIEW_H / 2 - (top + bottom) / 2 * k));
    frame.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    frame.classList.add('rs_on');
    note.textContent = [says, forced ? `${spot.state}是这样` : '', css.length && !forced ? '闪粉色的就是它' : '红框里就是它'].filter(Boolean).join('，');
    flip();
    if (css.length || forced) me.timer = setInterval(flip, 700);
}

function tyCssHits(block) {
    const color = [];
    const image = [];
    for (const decl of bzDeclsIn(block, block.text, 0, '', [], true)) {
        const { name, value, vs, sel } = decl;
        if (sel === '@font-face') continue;
        const urls = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^'"\s)]+))\s*\)/gi;
        for (const match of value.matchAll(urls)) {
            const url = match[1] || match[2] || match[3];
            if (!/^--|background|image|mask|list-style|border|content|cursor/i.test(name)) continue;
            if (/\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i.test(url)) continue;
            if (!/^data:image\/[a-z0-9.+-]+[;,]/i.test(url) && !tyImageUrl(url)) continue;
            image.push({ s: url, i: vs + match.index + match[0].indexOf(url, 4), d: decl });
        }
        const paint = value.replace(/\/\*[\s\S]*?\*\/|url\([^)]*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gi, item => ' '.repeat(item.length));
        color.push(...rtColorHits(paint).map(hit => ({ s: hit.s, i: vs + hit.i, d: decl })));
        const literal = paint.trim();
        if (/(?:^|-)color$/.test(name) && /^[a-z]+$/i.test(literal) &&
            !/^(?:inherit|initial|unset|revert|currentcolor)$/i.test(literal)) {
            color.push({ s: literal, i: vs + paint.indexOf(literal), d: decl });
        }
    }
    return { color, image };
}

function tyCssAssetsRender(box) {
    if (!box.open || !box.isConnected) return;
    const open = new Set([...box.querySelectorAll('.rs_ty_asset_block[open]')].map(row => row.dataset.block));
    const openSecs = new Set([...box.querySelectorAll('.rs_ty_asset_sec[open]')].map(row => row.dataset.sec));
    const entry = (block, index) => {
        if (block.name === TY_BLOCK || TF_OWN.has(block.name)) return '';
        const hits = tyCssHits(block);
        const colors = rtGroup(hits.color)
            .map(group => ({ ...group, color: rtParse(group.s) })).filter(group => group.color);
        const images = rtGroup(hits.image);
        const rules = tyCssRuleRows(block, index, TY_INLINE_TEXT);
        if (!colors.length && !images.length && !rules) return '';
        const name = block.name + (block.off ? '（关闭）' : '');
        const uses = group => tyUses(group.ords.map(n => hits.color[n].d));
        const names = colors.map(uses);
        const swatches = colors.map((group, i) => {
            const d = hits.color[group.ords[0]].d;
            const twin = names.filter(x => x === names[i]).length > 1;
            const use = twin ? `${names[i]}（${d.name.startsWith('--') ? d.name : tySplit(tyFlatSel(d.sel), ch => ch === ',').map(x => tyName(x).raw)[0]}）` : names[i];
            return '<div class="rs_ty_color_row"><button type="button" class="rs_rx_sw rs_ty_asset_color" data-value="' +
                escapeHtml(group.s) + '" style="--c:' + escapeHtml(rtFormat('rgb', group.color)) + '" title="' + escapeHtml(group.s) +
                '" aria-label="调整颜色 ' + escapeHtml(group.s) + '"></button><span>' + escapeHtml(use) + '</span>' + tyPeekButton() + '</div>';
        }).join('');
        const dots = colors.map(group => '<i style="background:' + escapeHtml(rtFormat('rgb', group.color)) + '"></i>').join('');
        const where = [...new Set([...hits.color, ...hits.image].map(hit => hit.d.name.startsWith('--') ? '变量' : tyWhere(hit.d.sel)))];
        const thumbnails = images.map((group, i) => '<div class="rs_rx_irow rs_ty_asset_image" data-i="' + i + '">' +
            '<div class="rs_ty_color_row"><span>' + escapeHtml(tyUses(group.ords.map(n => hits.image[n].d))) + '</span>' + tyPeekButton() + '</div>' +
            '<img class="rs_rx_ithumb" loading="lazy" referrerpolicy="no-referrer" alt="CSS 图片预览" src="' + escapeHtml(group.s) + '">' +
            '<input type="text" inputmode="url" aria-label="替换 CSS 图片链接" class="rs_rx_iu" placeholder="粘贴新图片链接" value="' +
            escapeHtml(group.s.startsWith('data:') ? '' : group.s) + '">' +
            '<button type="button" class="rs_plain_action rs_ty_asset_link">换链接</button>' +
            '<button type="button" class="rs_plain_action rs_ty_asset_upload">传图片</button><input type="file" class="rs_ty_asset_file" accept="image/*" hidden></div>').join('');
        return '<details class="rs_ty_asset_block" data-block="' + index + '"' + (open.has(String(index)) ? ' open' : '') + '><summary>' + escapeHtml(name) + ' · ' +
            [where.slice(0, 3).join('、'), images.length ? images.length + ' 图' : '', rules ? '文字样式' : ''].filter(Boolean).map(escapeHtml).join(' · ') +
            '<span class="rs_ty_dots">' + dots + '</span></summary>' + (swatches ? '<div class="rs_ty_asset_swatches">' + swatches + '</div>' : '') + thumbnails + rules + '</details>';
    };
    const groups = bzSections(bzGroups()).map(sec => {
        const rows = sec.list.flatMap(g => g.list).map(block => entry(block, bz.blocks.indexOf(block))).filter(Boolean);
        if (!sec.name || !rows.length) return rows.join('');
        return '<details class="rs_ty_asset_sec" data-sec="' + escapeHtml(sec.name) + '"' + (openSecs.has(sec.name) ? ' open' : '') + '><summary>' +
            escapeHtml(sec.name) + ' · ' + rows.length + ' 段</summary>' + rows.join('') + '</details>';
    }).join('');
    box.querySelector('.rs_ty_asset_list').innerHTML = groups || '<div class="rs_empty">这份 CSS 里没有找到这些样式</div>';
    tyCssRulePreviews(box);
}

function tyCssTarget(element, kind) {
    const row = element.closest('.rs_ty_asset_block');
    const block = bz.blocks[Number(row?.dataset.block)];
    if (!block) return null;
    const original = block.text;
    const hits = tyCssHits(block)[kind];
    const group = kind === 'color'
        ? rtGroup(hits).find(item => item.s === element.dataset.value)
        : rtGroup(hits)[Number(element.closest('.rs_ty_asset_image')?.dataset.i)];
    return group && { block, original, hits, group, box: row.closest('.rs_ty_assets'), row };
}

function tyCssAssetApply(target, value, checkpoint = true) {
    if (!target || !bz.blocks.includes(target.block)) return false;
    const text = rtSwap(target.original, target.hits, target.group.ords, value);
    if (text === target.block.text) return false;
    if (checkpoint) bzPush();
    target.block.text = text;
    bzChanged();
    return true;
}

function tyCssAssetRefresh(target) {
    const index = target.row.dataset.block;
    tyCssAssetsRender(target.box);
    const block = target.box.querySelector('.rs_ty_asset_block[data-block="' + index + '"]');
    if (block) block.open = true;
}

function tyCssAssetColor(button) {
    const target = tyCssTarget(button, 'color');
    if (!target) return;
    let checkpoint = true;
    cpOpen(target.group.s, {
        onInput: color => {
            if (!button.isConnected) return;
            const value = rtFormat('rgb', color);
            if (tyCssAssetApply(target, value, checkpoint)) checkpoint = false;
            button.style.setProperty('--c', value);
        },
        onDone: () => { if (!checkpoint && button.isConnected) tyCssAssetRefresh(target); },
    });
}

async function tyCssAssetUpload(input) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const target = tyCssTarget(input, 'image');
    if (!target) return;
    try {
        const url = await imageToDataUrl(file, 1200, 'image/webp');
        if (input.isConnected && target.block.text === target.original && tyCssAssetApply(target, url)) tyCssAssetRefresh(target);
    } catch {
        if (input.isConnected) toastr.error('图片读取失败');
    }
}

function tyCssRuleRows(block, index, properties, matches = () => true) {
    const declarations = bzDeclsIn(block, block.text, 0, '', [], true);
    return declarations.map((d, order) => {
        const property = d.name.toLowerCase();
        const label = Object.hasOwn(properties, property) ? properties[property] : '';
        if (!label || !matches(d)) return '';
        const location = [d.at, d.sel].filter(Boolean).join(' · ');
        return `<div class="rs_ty_rule" data-block="${index}" data-order="${order}" data-property="${property}">
  <div class="rs_ty_rule_title"><b>${escapeHtml(tyWhere(d.sel, true))} · ${label}</b><code title="${escapeHtml(location)}">${escapeHtml(location)}</code>${tyPeekButton()}</div>
  <div class="rs_ty_rule_edit"><input type="text" class="rs_ty_rule_value" aria-label="${label}" value="${escapeHtml(d.value)}"><button type="button" class="rs_plain_action rs_ty_rule_apply">应用</button></div>
  <div class="rs_ty_rule_preview">雨停了，街灯亮了。 Aa 123</div>
</div>`;
    }).join('');
}

function tyCssRulePreview(row) {
    const preview = row.querySelector('.rs_ty_rule_preview');
    const value = row.querySelector('.rs_ty_rule_value').value.trim();
    const property = row.dataset.property;
    preview.style.removeProperty(property);
    if (CSS.supports(property, value)) preview.style.setProperty(property, value);
}

function tyCssRulePreviews(root) {
    root.querySelectorAll('.rs_ty_rule').forEach(tyCssRulePreview);
}

function tyCssRuleApply(row) {
    const block = bz.blocks[Number(row.dataset.block)];
    if (!block) return;
    const d = bzDeclsIn(block, block.text, 0, '', [], true)[Number(row.dataset.order)];
    const value = row.querySelector('.rs_ty_rule_value').value.trim();
    if (d?.name.toLowerCase() !== row.dataset.property) return;
    if (/[;{}]/.test(value) || !CSS.supports(row.dataset.property, value)) return toastr.warning('请输入有效的 CSS 值');
    if (value === d.value) return;
    bzPush();
    block.text = block.text.slice(0, d.vs) + value + block.text.slice(d.ve);
    bzChanged();
    tyCssRulePreview(row);
}

function tyCssRuleGroups(properties, matches) {
    return bz.blocks.map((block, index) => {
        if (block.name === TY_BLOCK || TF_OWN.has(block.name)) return '';
        const rows = tyCssRuleRows(block, index, properties, matches);
        if (!rows) return '';
        return `<details class="rs_ty_asset_block"><summary>${escapeHtml(block.name)}${block.off ? '（关闭）' : ''}</summary>${rows}</details>`;
    }).join('');
}

const tyIsParagraph = d => /(?:\.mes(?:_text)?\b|#chat\b|(?:^|[\s>+~,(])p(?:$|[\s>+~.#:[,)])|^(?:body|html|:root)$)/i.test(d.sel);

function tyRender() {
    const st = tyState();
    const $m = $('#rs_panel .rs_bz_main');
    const scroll = $m.find('.rs_ty_body').scrollTop() || 0;
    const assetsOpen = $m.find('.rs_ty_assets').prop('open') ?? true;
    const blockStates = [...$m.find('.rs_ty_asset_block[open]')].map(row => row.dataset.block);
    const secStates = new Set([...$m.find('.rs_ty_asset_sec[open]')].map(row => row.dataset.sec));
    const layoutOpen = $m.find('.rs_ty_extra').prop('open');
    $m.html(`<div class="rs_ty_body">
  <div class="rs_ty_sample rsty-sample">${TY_SAMPLE}</div>
  ${tyBubbleHtml(st)}
  <details class="rs_ty_role rs_ty_assets"${assetsOpen ? ' open' : ''}><summary>CSS 颜色、图片和文字样式</summary><div class="rs_ty_asset_list"></div>
    <details class="rs_ty_extra"${layoutOpen ? ' open' : ''}><summary>正文底色和底图</summary>${tyAppearanceHtml(st)}</details>
  </details>
</div>`);
    const assets = $m.find('.rs_ty_assets')[0];
    if (assets.open) {
        tyCssAssetsRender(assets);
        for (const index of blockStates) {
            const row = assets.querySelector(`.rs_ty_asset_block[data-block="${index}"]`);
            if (row) row.open = true;
        }
        assets.querySelectorAll('.rs_ty_asset_sec').forEach(row => { if (secStates.has(row.dataset.sec)) row.open = true; });
    }
    tyCssRulePreviews($m[0]);
    $m.find('.rs_ty_body').scrollTop(scroll);
    tyWrap($m.find('.rsty-sample')[0]);
}

function tyTri(el) {
    const k = el.dataset.k;
    const cur = tyOf(tyState(), k);
    tySet(k, !cur ? el.dataset.on : cur === el.dataset.on ? 'normal' : '');
    bzRender();
}

function tyMark(el) {
    const r = el.closest('[data-r]').dataset.r;
    const m = el.dataset.m;
    const cur = tyOf(tyState(), `${r}-marks`).replace(/^["']|["']$/g, '');
    const pairs = [];
    for (let i = 0; i + 1 < cur.length; i += 2) pairs.push(cur.slice(i, i + 2));
    const next = pairs.includes(m) ? pairs.filter(x => x !== m) : [...pairs, m];
    tySet(`${r}-marks`, next.length ? `"${next.join('')}"` : '');
    bzRender();
}

function welcomeSortPanel(panel) {
    if (!settings().welcomeSort || !panel) return;
    const first = panel.querySelector('.recentChat');
    const list = first?.parentElement;
    if (!list) return;
    const items = [...list.children].filter(el => el.classList.contains('recentChat'));
    if (!items.length || list.dataset.rsSorted === String(items.length)) return;
    const c = ctx();
    const ents = new Map();
    items.forEach((el, i) => {
        const avatar = el.getAttribute('data-avatar') || '';
        const group = el.getAttribute('data-group') || '';
        const key = group ? `g:${group}` : `c:${avatar}`;
        if (!ents.has(key)) {
            const ch = avatar ? (c.characters || []).find(x => x.avatar === avatar) : null;
            const grp = group ? (c.groups || []).find(x => String(x.id) === group) : null;
            ents.set(key, {
                key, at: i, avatar, group, els: [],
                name: String(ch?.name || grp?.name || avatar || group).trim(),
                num: Number(avatar.match(/(\d+)\.[a-z0-9]+$/i)?.[1] || 0),
                img: el.querySelector('img')?.getAttribute('src') || '',
            });
        }
        ents.get(key).els.push(el);
        el.classList.add('rs_wl_fold');
    });
    const clusters = new Map();
    for (const e of ents.values()) {
        const k = e.group ? e.key : `n:${e.name}`;
        if (!clusters.has(k)) clusters.set(k, []);
        clusters.get(k).push(e);
    }
    list.querySelectorAll(':scope > .rs_wl_char').forEach(x => x.remove());
    const frag = document.createDocumentFragment();
    for (const cl of clusters.values()) {
        cl.sort((a, b) => a.num - b.num || a.at - b.at);
        cl.forEach((e, idx) => {
            e.no = cl.length > 1 ? idx + 1 : 0;
            const row = document.createElement('div');
            row.className = 'rs_wl_char';
            row.innerHTML = `${e.img ? `<img src="${escapeHtml(e.img)}" alt="">` : '<span class="rs_wl_noimg fa-solid fa-user-group"></span>'}<b>${escapeHtml(e.name)}${e.no ? `<small class="rs_wl_no">#${e.no}</small>` : ''}</b><span class="rs_wl_go fa-solid fa-chevron-right"></span>`;
            row.addEventListener('click', () => {
                if (e.group) return e.els[0].click();
                wlSheet(e);
            });
            frag.append(row);
        });
    }
    list.prepend(frag);
    panel.querySelectorAll('button.showMoreChats').forEach(b => { b.style.display = 'none'; });
    list.dataset.rsSorted = String(items.length);
}

function wlTime(...vals) {
    const pad = x => String(x).padStart(2, '0');
    const out = d => ({ n: d.getTime(), s: `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` });
    for (const v of vals) {
        if (v === undefined || v === null || v === '') continue;
        if (typeof v === 'number' || /^\d{10,13}$/.test(String(v).trim())) {
            const n = Number(v);
            const d = new Date(n < 1e12 ? n * 1000 : n);
            if (!isNaN(d)) return out(d);
        }
        const str = String(v);
        const st = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m(?:\s*(\d{1,2})s)?/);
        if (st) return out(new Date(+st[1], st[2] - 1, +st[3], +st[4], +st[5], +(st[6] || 0)));
        const m = window.moment;
        if (m) {
            const t = m(str, ['MMMM D, YYYY h:mma', 'MMMM D, YYYY h:mm a', 'YYYY-MM-DD HH:mm:ss', 'YYYY/M/D H:mm:ss', m.ISO_8601]);
            if (t.isValid()) return out(t.toDate());
        }
        const d = new Date(str.replace(/(\d)(am|pm)$/i, '$1 $2'));
        if (!isNaN(d)) return out(d);
    }
    return { n: 0, s: '' };
}

async function wlSheet(e) {
    document.getElementById('rs_wl_sheet')?.remove();
    const c = ctx();
    const chid = c.characters.findIndex(x => x.avatar === e.avatar);
    if (chid < 0) return e.els[0]?.click();
    const $s = $(`<div id="rs_wl_sheet"><div class="rs_wl_in"><div class="rs_wl_top">${e.img ? `<img src="${escapeHtml(e.img)}" alt="">` : ''}<div><b>${escapeHtml(e.name)}${e.no ? ` #${e.no}` : ''}</b><span class="rs_wl_cnt">读取中…</span></div><span class="rs_wl_x fa-solid fa-xmark" role="button" title="关闭"></span></div><input type="search" class="text_pole rs_wl_q" placeholder="搜索聊天名"><div class="rs_wl_list"></div></div></div>`);
    const close = () => $s.remove();
    $s.on('click', ev => { if (ev.target === $s[0] || ev.target.closest('.rs_wl_x')) close(); });
    $('body').append($s);
    let rows = [];
    try {
        const list = await postJson('/api/characters/chats', { avatar_url: e.avatar });
        rows = (Array.isArray(list) ? list : Object.values(list || {})).map(x => {
            const file = String(x.file_name || '').replace(/\.jsonl$/i, '');
            const t = wlTime(x.last_mes, file, x.create_date);
            return { file, count: Number(x.chat_items ?? x.mes_count ?? 0), t };
        }).filter(x => x.file).sort((a, b) => b.t.n - a.t.n || b.file.localeCompare(a.file));
    } catch (err) {
        console.error('[重生成拼接] 读聊天列表失败', err);
    }
    if (!$s[0].isConnected) return;
    if (!rows.length) rows = e.els.map(el => ({ file: String(el.getAttribute('data-file') || '').replace(/\.jsonl$/i, ''), count: 0, t: { n: 0, s: '' }, el }));
    $s.find('.rs_wl_cnt').text(`${rows.length} 个历史会话`);
    const render = () => {
        const q = String($s.find('.rs_wl_q').val() || '').trim().toLowerCase();
        $s.find('.rs_wl_list').html(rows.filter(r => !q || r.file.toLowerCase().includes(q)).map(r => `<div class="rs_wl_row" data-file="${escapeHtml(r.file)}"><b>${escapeHtml(r.file)}</b><div><span>${r.count ? `${r.count} 条消息` : ''}</span><span>${escapeHtml(r.t.s)}</span></div></div>`).join('') || '<div class="rs_wl_empty">没有匹配的聊天</div>');
    };
    render();
    $s.on('input', '.rs_wl_q', render);
    $s.on('click', '.rs_wl_row', async function () {
        const file = this.dataset.file;
        close();
        const live = ctx();
        const id = live.characters.findIndex(x => x.avatar === e.avatar);
        if (id < 0) return toastr.error('找不到这个角色');
        try {
            if (String(live.characterId) !== String(id)) await live.selectCharacterById(id);
            const open = await chatOpener();
            if (!open) throw new Error('这个版本的酒馆不支持直接打开');
            if (live.getCurrentChatId?.() !== file) await open(file);
        } catch (err) {
            console.error('[重生成拼接] 打开聊天失败', err);
            toastr.error('打开失败');
        }
    });
}

function welcomeSortAll() {
    document.querySelectorAll('#chat .welcomePanel').forEach(welcomeSortPanel);
    welcomeAsstMark();
}

function welcomeAsstMark() {
    const chat = chatEl();
    if (!chat) return;
    const home = !!chat.querySelector(':scope > .welcomePanel, :scope > .mes .welcomePanel');
    if (!home && !chat.querySelector(':scope > .rs_wl_asst')) return;
    for (const m of chat.children) if (m.classList.contains('mes')) m.classList.toggle('rs_wl_asst', home && !m.querySelector('.welcomePanel'));
}

function fastSetTrunc(n) {
    const pu = ctx().powerUserSettings;
    if (!pu || pu.chat_truncation === n) return;
    pu.chat_truncation = n;
    $('#chat_truncation').val(n);
    $('#chat_truncation_counter').val(n);
    ctx().saveSettingsDebounced();
}

function fastApply() {
    const s = settings();
    const pu = ctx().powerUserSettings;
    if (!pu) return;
    if (!s.fastMig) {
        s.fastMig = true;
        s.fastTarget = Number(pu.chat_truncation) || 0;
    }
    if (s.fastOpen) fastSetTrunc(s.fastFirst);
    else fastSetTrunc(s.fastTarget);
}

let fastTimer = 0;
const FAST_CHUNK = 30;
const FAST_GAP = 600;

function fastFill() {
    clearTimeout(fastTimer);
    const s = settings();
    const el = chatEl();
    const btn = document.getElementById('show_more_messages');
    if (!s.fastOpen || !el || !btn) return;
    const shown = el.querySelectorAll(':scope > .mes').length;
    if (s.fastTarget && shown >= s.fastTarget) return;
    if (scr.touch || scr.gen || Date.now() - scr.userAt < 600 || document.hidden) {
        fastTimer = setTimeout(fastFill, 500);
        return;
    }
    const fromBottom = el.scrollHeight - el.scrollTop;
    const before = el.scrollTop;
    const pu = ctx().powerUserSettings;
    const keep = pu?.chat_truncation;
    if (pu) pu.chat_truncation = FAST_CHUNK;
    try {
        btn.click();
    } finally {
        if (pu) pu.chat_truncation = keep;
    }
    el.scrollTop = el.scrollHeight - fromBottom;
    if (el.scrollTop !== before) scr.fixing = true;
    scr.top = el.scrollTop;
    anc.st = el.scrollTop;
    fastTimer = setTimeout(fastFill, FAST_GAP);
}

const INDENT_RETRY = [0, 800, 2500];

function indentOn() {
    const p = document.querySelector('#chat .mes_text p');
    return !!p && parseFloat(getComputedStyle(p).textIndent) !== 0;
}

const indentInline = el => /^(?:inline|contents|none)/.test(getComputedStyle(el).display);

function indentSplitIn(box, on = indentOn()) {
    if (!box || !on) return;
    for (const p of box.querySelectorAll('p')) {
        if (p.closest('pre, code, table, iframe')) continue;
        if (![...p.children].every(indentInline)) continue;
        if (/^pre/.test(getComputedStyle(p).whiteSpace) || getComputedStyle(p).whiteSpace === 'break-spaces') {
            const kids = [...p.childNodes];
            kids.forEach((n, j) => {
                if (n.nodeType !== 3 || !n.nodeValue.includes('\n')) return;
                let t = n.nodeValue;
                if (j === 0) t = t.replace(/^\n+/, '');
                if (j === kids.length - 1) t = t.replace(/\n+$/, '');
                const bits = t.split('\n');
                n.replaceWith(...bits.flatMap((b, i) => i ? [document.createElement('br'), b] : [b]));
            });
        }
        if (!p.querySelector(':scope > br')) continue;
        const parts = [];
        let cur = [];
        for (const node of [...p.childNodes]) {
            if (node.nodeName === 'BR') {
                parts.push(cur);
                cur = [];
            } else cur.push(node);
        }
        parts.push(cur);
        if (parts.length < 2) continue;
        const ps = parts.map(nodes => {
            const np = p.cloneNode(false);
            np.dataset.rsLine = '1';
            if (nodes[0]?.nodeType === 3) nodes[0].nodeValue = nodes[0].nodeValue.replace(/^\n/, '');
            if (nodes.some(n => n.nodeType !== 3 || n.nodeValue.trim())) np.append(...nodes);
            else np.append(document.createElement('br'));
            return np;
        });
        p.replaceWith(...ps);
    }
}

function indentSplitAll() {
    if (!indentOn()) return;
    document.querySelectorAll('#chat .mes_text').forEach(box => { if (box.querySelector('p > br') || /\S\n\s*\S/.test(box.textContent)) indentSplitIn(box, true); });
}

function rangeDrag(e) {
    const el = e.currentTarget;
    if (e.pointerType === 'mouse' || el.disabled) return;
    e.preventDefault();
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const step = Number(el.step) || 1;
    const box = el.getBoundingClientRect();
    let timer = 0;
    let fire = false;
    const flush = () => {
        timer = 0;
        if (!fire) return;
        fire = false;
        el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const set = x => {
        const f = Math.min(1, Math.max(0, (x - box.left) / (box.width || 1)));
        const v = Math.min(max, Math.max(min, min + Math.round((f * (max - min)) / step) * step));
        if (Number(el.value) === v) return;
        el.value = String(+v.toFixed(6));
        fire = true;
        if (!timer) timer = setTimeout(flush, 60);
    };
    set(e.clientX);
    try { el.setPointerCapture(e.pointerId); } catch { }
    const move = ev => set(ev.clientX);
    const up = () => {
        clearTimeout(timer);
        flush();
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
}

function tyPickColor(el) {
    const k = el.dataset.k;
    bz.varLive = false;
    cpOpen(tyOf(tyState(), k) || getComputedStyle(document.body).getPropertyValue('--SmartThemeQuoteColor').trim() || '#888888', {
        onInput: c => {
            tySet(k, rtFormat(c.a < 1 ? 'rgb' : 'hex', c), true);
            el.style.setProperty('--c', rtFormat('rgb', c));
        },
        onDone: () => {
            bz.varLive = false;
            bzRender();
        },
    });
}

function tfFamilyFromUrl(url) {
    const out = [];
    try {
        new URL(url).searchParams.getAll('family').forEach(f => out.push(f.split(':')[0].replace(/\+/g, ' ')));
    } catch { }
    return out;
}

function tfFonts() {
    const fonts = [];
    bz.blocks.filter(b => !b.off).forEach(b => {
        bzItems(b.text).forEach(it => {
            if (it.t !== 'r') return;
            const own = TF_OWN.has(b.name);
            if (/^@import/i.test(it.head)) {
                const url = it.head.match(/url\(\s*["']?([^"')]+)|@import\s+["']([^"']+)/i);
                const u = url?.[1] || url?.[2] || '';
                tfFamilyFromUrl(u).forEach(name => fonts.push({ name, src: u, own, kind: '链接', text: it.text }));
            } else if (/^@font-face/i.test(it.head)) {
                const name = it.text.match(/font-family\s*:\s*["']?([^;"'}]+)/i)?.[1]?.trim();
                const src = it.text.match(/url\(\s*["']?([^"')]+)/i)?.[1] || '';
                if (name) fonts.push({ name, src, own, kind: '文件', text: it.text });
            }
        });
    });
    const seen = new Set();
    return fonts.filter(f => !seen.has(f.name) && seen.add(f.name));
}

function tfRender() {
    const st = tyState();
    const fonts = tfFonts();
    const rules = tyCssRuleGroups(TF_PROPERTIES, tfIsText);
    const $m = $('#rs_panel .rs_bz_main');
    const scroll = $m.find('.rs_ty_body').scrollTop() || 0;
    const open = {};
    $m.find('details[data-o]').each(function () { open[this.dataset.o] = this.open; });
    const o = (k, def) => (open[k] ?? def) ? ' open' : '';
    const paragraph = tyCssRuleGroups(TY_PARAGRAPH, tyIsParagraph);
    $m.html(`<div class="rs_ty_body rs_tf_body">
  <div class="rs_ty_sample rsty-sample rs_tf_sample">${TF_SAMPLE}</div>
  <div class="rs_tf_h">字体</div>
  <div class="rs_tf_group">
    <div class="rs_tf_li"><span class="rs_tf_lab">正文</span>${tyFontPick(st, 'font-body', fonts, '跟随主题')}</div>
    <details class="rs_tf_assign" data-o="add"${o('add', false)}><summary class="rs_tf_li"><span class="rs_tf_lab">我的字体</span><span class="rs_tf_more">${fonts.length ? `${fonts.length} 个` : '添加'}</span></summary>
    ${fonts.map(f => `<div class="rs_tf_row"><span class="rs_tf_name" style="font-family:&quot;${escapeHtml(f.name)}&quot;">${escapeHtml(f.name)} 字体预览 Aa</span><span class="rs_pz_cat_tag">${f.own ? f.kind : '你的 CSS'}</span>${f.own ? `<span class="rs_icon fa-solid fa-trash-can rs_tf_del" data-n="${escapeHtml(f.name)}" title="删掉"></span>` : ''}</div>`).join('')}
    <div class="rs_bz_foot rs_tf_add"><textarea class="text_pole rs_tf_url" rows="2" aria-label="字体链接" placeholder="链接、字体名 | 链接，或 @font-face"></textarea><button type="button" class="menu_button rs_tf_addbtn">添加</button></div>
    <div class="rs_bz_foot rs_tf_add"><label class="rs_pz_card_btn rs_tf_up">上传字体文件<input type="file" class="rs_tf_file" hidden></label><span class="rs_ty_hint">TTF / OTF / WOFF / WOFF2</span></div>
    </details>
  </div>
  <div class="rs_tf_h">颜色<span class="rs_tf_hint">点色块改颜色</span></div>
  <div class="rs_tf_group">
    <div class="rs_tf_li"><span class="rs_tf_lab">正文</span><span class="rs_tf_mdctl"><span class="rs_tf_swbox"><button type="button" class="rs_rx_sw rs_ty_sw" data-k="body-color" style="--c:${escapeHtml(tyOf(st, 'body-color') || 'transparent')}" aria-label="正文颜色"></button>${tyOf(st, 'body-color') ? '<button type="button" class="rs_tf_swclr rs_ty_clr" data-k="body-color" aria-label="颜色跟随主题">×</button>' : ''}</span></span></div>
    ${TY_ROLES.map(x => tyMdRowHtml(st, x, fonts)).join('')}
  </div>
  <div class="rs_tf_h">段落</div>
  <div class="rs_tf_group">${TY_STEPS.map(x => tyStepHtml(st, x)).join('')}</div>
  <div class="rs_tf_h">Markdown<span class="rs_tf_hint">颜色 · 粗体 · 斜体 · 字体</span></div>
  <div class="rs_tf_group">${TY_MD.map(x => tyMdRowHtml(st, x, fonts)).join('')}</div>
  ${paragraph || rules ? `<details class="rs_tf_group rs_tf_css" data-o="css"${o('css', false)}><summary class="rs_tf_li"><span class="rs_tf_lab">你 CSS 里写的段落和字体</span></summary>${paragraph}${rules}</details>` : ''}
</div>`);
    tyCssRulePreviews($m[0]);
    $m.find('.rs_ty_body').scrollTop(scroll);
    tyWrap($m.find('.rsty-sample')[0]);
}

function tfPutBlock(name, line) {
    const b = bz.blocks.find(x => x.name === name);
    if (b) b.text = [b.text.trimEnd(), line].filter(Boolean).join('\n');
    else if (name === TF_BLOCK) bz.blocks.unshift(bzNewBlock(name, line));
    else bz.blocks.push(bzNewBlock(name, line));
}

function tfParseInput(input, fallbackName = '') {
    const value = String(input ?? '').trim();
    const named = value.match(/^([^|\n]+?)\s*\|\s*((?:https?:\/\/|\/)\S+)$/i);
    const face = /^@font-face\b/i.test(value);
    const wrapped = value.match(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/i);
    const imported = value.match(/^@import\s+(['"])(.*?)\1\s*;?$/i);
    const cssFamily = face && value.match(/font-family\s*:\s*(?:"([^"]+)"|'([^']+)'|([^;}]+))/i);
    let name = String(cssFamily?.[1] || cssFamily?.[2] || cssFamily?.[3] || named?.[1] || fallbackName)
        .trim().replace(/["';{}\\\n\r]/g, '');
    const address = wrapped?.[1] || wrapped?.[2] || wrapped?.[3] || imported?.[2] || named?.[2] || value;
    if (!/^(?:https?:\/\/|\/)/i.test(address)) return null;
    let parsed;
    try { parsed = new URL(address, location.origin); } catch { return null; }
    if (!/^https?:$/.test(parsed.protocol) || /["\\]/.test(parsed.href)) return null;
    const specimen = parsed.hostname === 'fonts.google.com' && parsed.pathname.match(/^\/specimen\/([^/]+)/);
    if (specimen) parsed = new URL('https://fonts.googleapis.com/css2?family=' + specimen[1] + '&display=swap');
    const url = parsed.href;
    const families = tfFamilyFromUrl(url);
    const file = face || TY_FONT_EXT.test(url) || (!!name && !families.length);
    if (file && !name) {
        const stem = parsed.pathname.split('/').pop()?.replace(/\.(ttf|otf|woff2?)$/i, '') || '';
        try { name = decodeURIComponent(stem).replace(/["';{}\\\n\r]/g, ''); } catch { name = stem; }
    }
    const weight = face ? value.match(/font-weight\s*:\s*((?:[1-9]\d{0,2}|1000)(?:\s+(?:[1-9]\d{0,2}|1000))?|normal|bold)\s*[;}]/i)?.[1] : '';
    const style = face ? value.match(/font-style\s*:\s*(normal|italic|oblique)\s*[;}]/i)?.[1] : '';
    return { url, file, name, fam: file ? (name ? [name] : []) : families, weight, style };
}

function tfAdd(input, fallbackName) {
    const parsed = tfParseInput(input, fallbackName);
    if (!parsed?.fam.length) return toastr.warning('请填写字体链接，或者粘贴「字体名 | 链接」');
    const { url, file, name, fam, weight, style } = parsed;
    if (tfFonts().some(f => fam.includes(f.name))) return toastr.info('已经有这个字体了');
    const fmt = { ttf: 'truetype', otf: 'opentype', woff: 'woff', woff2: 'woff2' }[url.match(TY_FONT_EXT)?.[0].replace(/[?#].*$/, '').slice(1).toLowerCase()] || '';
    const line = file
        ? `@font-face {\n  font-family: "${name}";\n  src: url("${url}")${fmt ? ` format("${fmt}")` : ''};\n  font-display: swap;${weight ? `\n  font-weight: ${weight};` : ''}${style ? `\n  font-style: ${style};` : ''}\n}`
        : `@import url("${url}");`;
    bzPush();
    tfPutBlock(file ? TFF_BLOCK : TF_BLOCK, line);
    bzChanged();
    tfRender();
    toastr.success(`加上了「${fam.join('、')}」，在上面选用在哪`);
    return true;
}

function tfDel(name) {
    idbUpdate('localFonts', list => (list || []).filter(x => x?.name !== name)).then(tfLocalApply).catch(() => { });
    const hit = it => (/^@import/i.test(it.head)
        ? tfFamilyFromUrl(it.head.match(/url\(\s*["']?([^"')]+)/i)?.[1] || '').includes(name)
        : new RegExp(`font-family\\s*:\\s*["']?${tyEsc(name)}["']?\\s*;`, 'i').test(it.text));
    bzPush();
    bz.blocks.filter(b => TF_OWN.has(b.name)).forEach(b => {
        b.text = bzItems(b.text).filter(it => !hit(it)).map(it => it.text).join('\n');
    });
    bz.blocks = bz.blocks.filter(b => !TF_OWN.has(b.name) || b.text.trim());
    bzChanged();
    tfRender();
}

async function tfUpload(file) {
    if (!file) return;
    const ext = file.name.match(/\.(ttf|otf|woff2?)$/i)?.[1]?.toLowerCase();
    if (!ext) return toastr.warning('只能上传 ttf / otf / woff / woff2');
    const name = file.name.replace(/\.[^.]+$/, '').replace(/["';{}]/g, '').trim() || '我的字体';
    const data = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(',')[1] || '');
        r.onerror = rej;
        r.readAsDataURL(file);
    }).catch(() => '');
    if (!data) return toastr.error('读不了这个文件');
    let path = '';
    try {
        path = (await postJson('/api/files/upload', { name: `rsfont_${Date.now()}.${ext}`, data })).path || '';
    } catch (e) {
        console.error('[重生成拼接] 字体上传失败', e);
    }
    let url = '';
    if (path && !/^[a-z]:[\\/]/i.test(path)) {
        url = /^https?:\/\//i.test(path) ? path : '/' + path.replace(/\\/g, '/').replace(/^\/+/, '');
        const ok = await fetch(url, { method: 'HEAD', cache: 'no-cache' }).then(r => r.ok).catch(() => false);
        if (!ok) url = '';
    }
    let buf;
    try { buf = await file.arrayBuffer(); } catch { return toastr.error('读不了这个文件'); }
    if (!url && !await tfLocalPut(name, buf)) return toastr.error('这个字体文件用不了，可能已损坏或格式不对');
    if (tfFonts().some(f => f.name === name)) return toastr.info(`已经有「${name}」了`);
    const fmt = { ttf: 'truetype', otf: 'opentype', woff: 'woff', woff2: 'woff2' }[ext];
    bzPush();
    tfPutBlock(TFF_BLOCK, `@font-face {\n  font-family: "${name}";\n  src: ${url ? `url("${url.replace(/"/g, '%22')}") format("${fmt}")` : `local("${name}")`};\n  font-display: swap;\n}`);
    bzChanged();
    tfRender();
    if (url) toastr.success(`加上了「${name}」，在上面选用在哪`);
    else toastr.success(`酒馆服务器存不了这个文件，已存在这台设备的浏览器里。「${name}」只在这台设备上显示，换设备要再传一次`, '', { timeOut: 8000 });
}

async function tfLocalPut(name, buf) {
    try {
        await new FontFace(name, buf).load();
    } catch (e) {
        console.error('[重生成拼接] 字体加载失败', e);
        return false;
    }
    const list = await idbUpdate('localFonts', list => [...(list || []).filter(x => x?.name !== name), { name, buf }]);
    if (!list) return false;
    tfLocalApply(list);
    return true;
}

let tfLocalUrls = [];

function tfLocalApply(list) {
    tfLocalUrls.forEach(u => URL.revokeObjectURL(u));
    tfLocalUrls = [];
    const css = (Array.isArray(list) ? list : []).filter(f => f?.name && f.buf).map(f => {
        const url = URL.createObjectURL(new Blob([f.buf]));
        tfLocalUrls.push(url);
        return `@font-face {\n  font-family: "${String(f.name).replace(/["\\]/g, '')}";\n  src: url("${url}");\n  font-display: swap;\n}`;
    }).join('\n');
    let el = document.getElementById('rs_local_fonts');
    if (!css) return el?.remove();
    if (!el) {
        el = document.createElement('style');
        el.id = 'rs_local_fonts';
    }
    el.textContent = css;
    document.head.append(el);
}

async function tfLocalLoad() {
    let list = [];
    try { list = await idbGet('localFonts'); } catch { return; }
    tfLocalApply(list);
}

const LIB_PREVIEW = 60;
const lib = { list: false, ed: null, q: '', cat: '' };

const libAll = () => (Array.isArray(settings().bzLib) ? settings().bzLib : []);

function libSaveAll(list) {
    settings().bzLib = list;
    ctx().saveSettingsDebounced();
}

function libListRender() {
    const q = lib.q.trim().toLowerCase();
    const all = libAll();
    const cats = [...new Set(all.map(x => x.cat).filter(Boolean))];
    if (lib.cat && !cats.includes(lib.cat)) lib.cat = '';
    const shown = all.filter(x => (!lib.cat || x.cat === lib.cat) && (!q || `${x.name} ${x.cat} ${x.code}`.toLowerCase().includes(q)));
    const $m = $('#rs_panel .rs_bz_main');
    if (!$m.find('.rs_lib_q').length) {
        $m.html(`<div class="rs_bar rs_lib_head"><span class="rs_icon rs_lib_back fa-solid fa-chevron-left" title="返回"></span><div class="rs_bar_title">素材库</div><div class="rs_bar_spacer"></div><span class="rs_pz_card_btn rs_lib_new">新建素材</span></div>
<div class="rs_pz_filter"><input type="text" class="rs_lib_q" placeholder="搜素材名、分类、代码"></div><div class="rs_lib_cats"></div><div class="rs_pz_list rs_lib_list"></div>`);
        $m.find('.rs_lib_q').val(lib.q);
    }
    $m.find('.rs_lib_cats').html(cats.length ? `<div class="rs_pz_cats rs_on">${['', ...cats].map(c => `<span class="rs_chip${lib.cat === c ? ' rs_on' : ''}" data-c="${escapeHtml(c)}">${c ? escapeHtml(c) : '全部'}</span>`).join('')}</div>` : '');
    $m.find('.rs_lib_list').html(shown.map(x => {
        const imgs = rtImgHits(x.code).length;
        const cols = rtColorHits(x.code).length;
        const tags = `${x.cat ? `<span class="rs_pz_cat_tag">${escapeHtml(x.cat)}</span>` : ''}${imgs ? `<span class="rs_pz_cat_tag">图 ${imgs}</span>` : ''}${cols ? `<span class="rs_pz_cat_tag">色 ${cols}</span>` : ''}`;
        return `<div class="rs_pz_row rs_lib_row" data-id="${x.id}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(x.name)}</span>${tags}</div><div class="rs_pz_pv">${escapeHtml(x.code.replace(/\s+/g, ' ').slice(0, LIB_PREVIEW))}</div></div></div>`;
    }).join('') || `<div class="rs_empty">${all.length ? '没找到' : '素材库是空的。在 CSS 段里点「存进素材库」，或者点右上角「新建素材」把常用代码贴进来。'}</div>`);
}

function libEdRender() {
    const x = lib.ed === 'new' ? { id: '', name: '', cat: '', code: '' } : libAll().find(y => y.id === lib.ed);
    if (!x) {
        lib.ed = null;
        return bzRender();
    }
    const segs = bzGroups().map(g => g.name);
    $('#rs_panel .rs_bz_ed').html(`
<div class="rs_bar rs_bz_edhead"><span class="rs_icon rs_lib_edback fa-solid fa-chevron-left" title="返回素材库"></span><input type="text" class="rs_lib_in rs_lib_name" placeholder="素材名" value="${escapeHtml(x.name)}"><input type="text" class="rs_lib_in rs_lib_cat" placeholder="分类" value="${escapeHtml(x.cat)}" list="rs_lib_catlist"><datalist id="rs_lib_catlist">${[...new Set(libAll().map(y => y.cat).filter(Boolean))].map(c => `<option value="${escapeHtml(c)}">`).join('')}</datalist></div>
<div class="rs_rx_rep rs_bz_rep">
  <div class="rs_rx_lb rs_rx_lbrow"><span>先换好图和颜色再插进去</span><span class="rs_bar_spacer"></span>
    <span class="rs_icon rs_rx_tool fa-solid fa-rotate-left rs_off" data-t="undo" title="撤回"></span>
    <span class="rs_chip rs_rx_tool" data-t="find"><i class="fa-solid fa-magnifying-glass"></i></span>
    <span class="rs_chip rs_rx_tool" data-t="img">图片<span class="rs_rx_n"></span></span>
    <span class="rs_chip rs_rx_tool" data-t="color">颜色<span class="rs_rx_n"></span></span>
    <span class="rs_icon rs_rx_tool fa-solid fa-expand" data-t="full" title="放大"></span>
  </div>
  <div class="rs_rx_tbox"></div>
  <div class="rs_rx_repwrap"><div class="rs_rx_hl rs_rx_code"></div><textarea class="rs_rx_code rs_rx_reptext rs_lib_code" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="把 CSS 贴进来"></textarea></div>
</div>
<div class="rs_bz_acts">
  <span class="rs_pz_card_btn" data-a="new">插入成新的一段</span>
  ${segs.length ? '<span class="rs_pz_card_btn" data-a="into">加到某一段后面</span>' : ''}
  <span class="rs_pz_card_btn" data-a="save">${x.id ? '保存修改到素材库' : '存进素材库'}</span>
  ${x.id ? '<span class="rs_pz_card_btn rs_pz_card_del" data-a="del">删掉素材</span>' : ''}
</div>
<div class="rs_pz_cats rs_on rs_lib_into" hidden>${segs.map(n => `<span class="rs_chip" data-g="${escapeHtml(n)}">${escapeHtml(n)}</span>`).join('')}</div>`);
    $('#rs_panel .rs_lib_code').val(x.code);
    Object.assign(rt, { host: $('#rs_panel .rs_bz_rep')[0], fullEl: $('#rs_panel .rs_bz_ed')[0], onChange: null, tool: null, full: false, undo: [], fi: 0, imgs: [], cols: [] });
    $('#rs_panel .rs_bz_ed').removeClass('rs_rx_full');
    rtRefresh();
}

function libForm() {
    return {
        name: String($('#rs_panel .rs_lib_name').val() || '').trim(),
        cat: String($('#rs_panel .rs_lib_cat').val() || '').trim(),
        code: lf($('#rs_panel .rs_lib_code').val()).trim(),
    };
}

function libInsert(intoName) {
    const f = libForm();
    if (!f.code) return toastr.warning('代码是空的');
    bzPush();
    if (intoName) {
        const list = bz.blocks.filter(b => b.name === intoName);
        const b = list[list.length - 1];
        if (!b) return;
        b.text = [b.text.trimEnd(), f.code].filter(Boolean).join('\n\n');
        b.off = false;
    } else {
        bz.blocks.push(bzNewBlock(bzUniqueName(f.name || '素材'), f.code));
    }
    bzChanged();
    const target = intoName || bz.blocks[bz.blocks.length - 1].name;
    lib.ed = null;
    lib.list = false;
    toastr.success(`插进了「${target}」，点「保存」才会存进酒馆`);
    bzOpenGroup(target);
}

async function libEdAct(a) {
    const f = libForm();
    if (a === 'new') return libInsert('');
    if (a === 'into') {
        const el = $('#rs_panel .rs_lib_into')[0];
        if (el) el.hidden = !el.hidden;
        return;
    }
    if (a === 'save') {
        if (!f.name) return toastr.warning('给素材起个名字');
        if (!f.code) return toastr.warning('代码是空的');
        const all = libAll();
        const i = all.findIndex(y => y.id === lib.ed);
        if (i >= 0) all[i] = { ...all[i], ...f };
        else {
            const id = pzUid();
            all.unshift({ id, ...f });
            lib.ed = id;
        }
        libSaveAll(all);
        toastr.success('存进素材库了');
        return libEdRender();
    }
    if (a === 'del') {
        if (!(await askConfirm(`删掉素材「${f.name || '（无名）'}」？`))) return;
        libSaveAll(libAll().filter(y => y.id !== lib.ed));
        lib.ed = null;
        bzRender();
    }
}

function libFromSeg() {
    const b = bzCur();
    if (!b?.text.trim()) return toastr.warning('这段是空的');
    const all = libAll();
    const id = pzUid();
    all.unshift({ id, name: bz.open, cat: '', code: b.text.trim() });
    libSaveAll(all);
    toastr.success(`「${bz.open}」存进素材库了`);
}

const th = { list: [], cur: '', q: '', loading: false };
const thOpt = name => [...($('#themes')[0]?.options || [])].find(o => o.value === name) || null;

async function thLoad() {
    th.loading = true;
    try {
        const d = await postJson('/api/settings/get', {});
        th.list = Array.isArray(d?.themes) ? d.themes.filter(x => x?.name) : [];
    } catch (e) {
        console.error('[重生成拼接] 读主题失败', e);
        th.list = [];
    }
    th.cur = String(ctx().powerUserSettings?.theme || $('#themes').val() || '');
    th.loading = false;
}

function thDots(t) {
    return ['main_text_color', 'italics_text_color', 'quote_text_color', 'blur_tint_color', 'chat_tint_color']
        .map(k => t[k]).filter(Boolean).map(c => `<span class="rs_th_dot" style="--c:${escapeHtml(c)}"></span>`).join('');
}

async function thRender(reload) {
    const $m = $('#rs_panel .rs_bz_main');
    if (!$m.find('.rs_th_q').length) {
        $m.html(`<div class="rs_pz_filter"><input type="text" class="rs_th_q" placeholder="搜主题名"></div><div class="rs_pz_list rs_th_list"><div class="rs_empty">读取中…</div></div>
<div class="rs_bz_foot"><span class="rs_pz_card_btn rs_th_upd">把现在的样子存进当前主题</span><span class="rs_pz_card_btn rs_th_import">导入主题</span></div>`);
        $m.find('.rs_th_q').val(th.q);
        reload = true;
    }
    if (reload) await thLoad();
    if (state.target?.kind !== 'css' || bz.tab !== 'th') return;
    const q = th.q.trim().toLowerCase();
    const notes = settings().themeNotes || {};
    const shown = th.list.filter(t => !q || `${t.name} ${notes[t.name] || ''}`.toLowerCase().includes(q));
    $m.find('.rs_th_upd').text(th.cur ? `把现在的样子存进「${th.cur}」` : '把现在的样子存进当前主题');
    $m.find('.rs_th_list').html(shown.map(t => {
        const cur = t.name === th.cur;
        const css = String(t.custom_css || '').trim();
        const bound = [bindTagText('chat', 'theme', t.name), bindTagText('char', 'theme', t.name)].filter(Boolean).join('；');
        return `<div class="rs_pz_row rs_th_row${cur ? ' rs_pz_sel' : ''}" data-n="${escapeHtml(t.name)}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(t.name)}</span>${cur ? '<span class="rs_pz_tag rs_pz_same">正在用</span>' : ''}</div>${notes[t.name] ? `<div class="rs_pz_pv rs_th_note">备注：${escapeHtml(notes[t.name])}</div>` : ''}${bound ? `<div class="rs_pz_pv">绑定：${escapeHtml(bound)}</div>` : ''}<div class="rs_pz_pv"><span class="rs_th_dots">${thDots(t)}</span>${css ? `CSS ${css.length} 字` : '没有自定义 CSS'}</div></div>${cur ? '' : '<span class="rs_pz_card_btn" data-a="use">应用</span>'}<span class="rs_pz_card_btn" data-a="more">···</span></div>`;
    }).join('') || `<div class="rs_empty">${th.list.length ? '没找到' : '没读到主题'}</div>`);
}

async function thUse(name) {
    if (bzDirty()) return toastr.warning('CSS 还有没保存的改动，先保存或撤回再换主题');
    if (!thOpt(name)) return toastr.error('酒馆里找不到这个主题');
    const curCss = bzLiveCss();
    const saved = lf(th.list.find(t => t.name === th.cur)?.custom_css ?? '');
    if (curCss.trim() && curCss !== saved && !(await binAdd({ type: 'css', label: '自定义 CSS', sub: `换主题前 · ${curCss.length} 字`, data: { css: curCss } }))) {
        return toastr.error('没能备份现在的 CSS，为了安全没有换');
    }
    $('#themes').val(name).trigger('change');
    await wait(200);
    bzLoad();
    bz.live = true;
    th.cur = name;
    toastr.success(curCss !== saved && curCss.trim() ? `换成了「${name}」，原来没存进主题的 CSS 放在回收站` : `换成了「${name}」`);
    thRender();
    bzThemeCheck();
}

async function thDel(name) {
    const t = th.list.find(x => x.name === name);
    if (!t || name === th.cur) return;
    if (!(await askConfirm(`删除主题「${name}」？会先放进回收站`))) return;
    if (!(await binAdd({ type: 'theme', label: name, sub: '主题', data: structuredClone(t) }))) return toastr.error('没能放进回收站，为了安全没有删');
    const res = await apiPost('/api/themes/delete', { name });
    if (!res?.ok) return toastr.error('删除失败');
    thOpt(name)?.remove();
    toastr.success(`删掉了「${name}」，回收站里能找回`);
    thRender(true);
}

function thMore(name) {
    const cur = name === th.cur;
    const chat = bindScope('chat');
    const ch = bindScope('char');
    const chatOn = chat && bindGet('chat', chat.id).theme === name;
    const charOn = ch && bindGet('char', ch.id).theme === name;
    rsMenu(`主题「${name}」`, [
        !cur && { t: '应用', fn: () => thUse(name) },
        { t: settings().themeNotes?.[name] ? '改备注' : '写备注', fn: () => thNote(name) },
        chat && { t: chatOn ? '取消绑定这个聊天' : '绑定到这个聊天', fn: () => thBind('chat', name) },
        ch && { t: charOn ? `取消绑定${ch.label}` : `绑定到${ch.label}`, fn: () => thBind('char', name) },
        { t: '导出（json）', fn: () => thExport(name) },
        !cur && { t: '删除', danger: true, fn: () => thDel(name) },
    ]);
}

async function thNote(name) {
    const s = settings();
    const old = s.themeNotes?.[name] || '';
    const next = await askInput(`主题「${name}」的备注（清空就是删掉备注）：`, old);
    if (next === null) return;
    s.themeNotes = s.themeNotes && typeof s.themeNotes === 'object' ? s.themeNotes : {};
    if (next.trim()) s.themeNotes[name] = next.trim();
    else delete s.themeNotes[name];
    ctx().saveSettingsDebounced();
    thRender();
}

async function thBind(scope, name) {
    const here = bindScope(scope);
    if (!here) return toastr.warning(scope === 'chat' ? '先打开一个聊天' : '先选一个角色');
    const on = bindGet(scope, here.id).theme === name;
    bindSet(scope, here.id, { theme: on ? '' : name });
    await bindApply();
    thRender(true);
    toastr.success(on ? `主题「${name}」不再绑${here.label}` : `主题「${name}」绑到了${here.label}：进来时自动换上，离开换回原来的主题`);
}

async function thExport(name) {
    const t = th.list.find(x => x.name === name);
    if (!t) return toastr.error('读不到这个主题');
    if (await ioSave(`${name}.json`, JSON.stringify(t, null, 4))) toastr.success(`导出了「${name}」`);
}

async function thImport(picking) {
    const files = await picking;
    if (!files.length) return;
    await thLoad();
    let n = 0;
    for (const f of files) {
        const data = await ioJson(f);
        if (!data || typeof data !== 'object' || Array.isArray(data) || !('custom_css' in data || 'main_text_color' in data || 'blur_strength' in data || 'chat_display' in data)) {
            toastr.warning(`「${f.name}」不像酒馆的主题`);
            continue;
        }
        const name = await ioFreeName(String(data.name || ioBase(f)), x => th.list.some(t => t.name === x) || !!thOpt(x), '主题');
        if (!name) continue;
        if (!(await thRestore({ ...data, name }))) {
            toastr.error(`「${name}」没导进去`);
            continue;
        }
        th.list.push({ ...data, name });
        n++;
    }
    if (!n) return;
    toastr.success(`导入了 ${n} 个主题，在列表里点「应用」就能换上`);
    thRender(true);
}

async function thUpdate() {
    if (bzDirty()) return toastr.warning('CSS 还有没保存的改动，先保存');
    const $btn = $('#ui-preset-update-button');
    if (!$btn.length || !th.cur) return toastr.error('这个版本的酒馆找不到「更新主题」按钮');
    $btn.trigger('click');
    setTimeout(() => {
        if (bz.tab === 'th') thRender(true);
        bzThemeCheck();
    }, 800);
}

async function thRestore(d) {
    const res = await apiPost('/api/themes/save', d);
    if (!res?.ok) return false;
    if ($('#themes').length && !thOpt(d.name)) $('#themes').append(new Option(d.name, d.name));
    return true;
}

function rxCloseEd() {
    clearTimeout(rxTestTimer);
    clearTimeout(rx.pvTimer);
    rx.ed = null;
    Object.assign(rt, { tool: null, full: false, host: null, fullEl: null, onChange: null });
    $('#rs_panel .rs_rx_ed').removeClass('rs_rx_full');
    $('#rs_panel .rs_rx').removeClass('rs_rx_editing');
    $('#rs_panel .rs_rx_ed').empty();
}

function rxEdValues() {
    const s = rx.ed.item;
    $('#rs_panel .rs_rx_f').each(function () {
        const f = this.dataset.f;
        const v = String(this.value);
        if (f === 'trimStrings') s[f] = v.split('\n').filter(x => x);
        else if (f === 'substituteRegex') s[f] = Number(v) || 0;
        else if (f === 'minDepth' || f === 'maxDepth') s[f] = v === '' ? null : Number(v);
        else s[f] = v;
    });
    s.placement = $('#rs_panel .rs_chip[data-p].rs_on').map(function () { return Number(this.dataset.p); }).get();
    $('#rs_panel .rs_chip[data-o]').each(function () { s[this.dataset.o] = $(this).hasClass('rs_on'); });
    return s;
}

let rxTestTimer = 0;

function rxTest() {
    clearTimeout(rxTestTimer);
    clearTimeout(rx.pvTimer);
    if (!rx.ed) return;
    const s = rxEdValues();
    const bad = s.findRegex && !rxRegex(s.findRegex);
    $('#rs_panel .rs_rx_err').text(bad ? '表达式写得不对' : '').toggle(!!bad);
    const text = String($('#rs_panel .rs_rx_test').val() || '');
    const out = text ? rxRun(s, text) : null;
    const view = settings().rxView === 'text' ? 'text' : 'html';
    $('#rs_panel .rs_rx_view span').each(function () { $(this).toggleClass('rs_on', this.dataset.v === view); });
    const $out = $('#rs_panel .rs_rx_out').toggle(!!text);
    const note = out === null ? '' : out === text ? '（没有匹配到）' : out ? '' : '（替换后是空的）';
    if (view === 'text' || note) return $out.removeClass('rs_rx_out_html').text(note || out || '');
    rx.pvTimer = setTimeout(() => rxPreview($out, out), RX_PREVIEW_WAIT);
}

const RX_PREVIEW_WAIT = 250;
const RX_PREVIEW_MAX_H = 600;

function rxPreview($out, html) {
    let fr = $out.find('iframe')[0];
    if (!fr) {
        $out.addClass('rs_rx_out_html').empty();
        fr = document.createElement('iframe');
        fr.className = 'rs_rx_frame';
        fr.setAttribute('sandbox', 'allow-scripts');
        $out.append(fr);
    }
    const cs = getComputedStyle(document.body);
    const css = `body{margin:0;padding:8px;white-space:pre-wrap;overflow-wrap:anywhere;font-family:${cs.fontFamily};font-size:${cs.fontSize};line-height:1.6;color:${cs.getPropertyValue('--SmartThemeBodyColor') || cs.color}}q{color:${cs.getPropertyValue('--SmartThemeQuoteColor')}}img{max-width:100%}`;
    fr.srcdoc = `<!doctype html><meta charset="utf-8"><base target="_blank"><style>${css}</style>${html}<script>new ResizeObserver(()=>parent.postMessage({rsH:document.documentElement.scrollHeight},'*')).observe(document.documentElement)<\/script>`;
}

async function rxEdAct(a) {
    const ed = rx.ed;
    if (!ed) return;
    if (a === 'close') return rxCloseEd();
    const s = rxEdValues();
    if (a === 'ok') {
        if (!String(s.scriptName).trim()) return toastr.warning('给正则起个名字');
        const i = rx.list.findIndex(x => x.id === ed.id);
        if (i >= 0 && JSON.stringify(rx.list[i]) === JSON.stringify(s)) return rxCloseEd();
        rxPush();
        if (i >= 0) rx.list[i] = structuredClone(s);
        else rx.list.push(structuredClone(s));
        rxCloseEd();
        rxChanged();
    } else if (a === 'dup') {
        const i = rx.list.findIndex(x => x.id === ed.id);
        rxPush();
        rx.list.splice(i + 1, 0, { ...structuredClone(s), id: pzUid(), scriptName: `${s.scriptName} 副本` });
        rxCloseEd();
        rxChanged();
    } else if (a === 'del') {
        if (!(await askConfirm(`删掉正则「${s.scriptName}」？保存前可以撤回`))) return;
        rxPush();
        rx.list = rx.list.filter(x => x.id !== ed.id);
        rxCloseEd();
        rxChanged();
    }
}

function rxReset() {
    clearTimeout(rxTestTimer);
    clearTimeout(rx.pvTimer);
    rx.ed = null;
    rx.pick = null;
    rx.dirty = false;
    rx.undo = [];
    rx.redo = [];
}

async function openRegex() {
    rxCloseEd();
    rxClosePick();
    const o = await rxScopes();
    const known = rx.scope === 'g' || [...o.presets, ...o.chars].some(x => x.id === rx.scope);
    await rxLoad(known ? rx.scope : 'g');
    rxFillScope();
    rxRender();
}

const DROPS = { pz: pzMove, rx: rxMove };

const bin = { type: '' };

function binAgo(t) {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 60) return `${Math.max(1, m)} 分钟前`;
    if (m < 1440) return `${Math.round(m / 60)} 小时前`;
    return `${Math.round(m / 1440)} 天前`;
}

async function binRender() {
    const all = await binAll();
    const types = [...new Set(all.map(x => x.type))];
    if (bin.type && !types.includes(bin.type)) bin.type = '';
    const list = bin.type ? all.filter(x => x.type === bin.type) : all;
    $('#rs_panel .rs_bin').html(`
<div class="rs_bin_bar">
  <span>${all.length ? `共 ${all.length} 项，保留 ${BIN_DAYS} 天` : ''}</span>
  ${all.length ? '<span class="rs_pz_card_btn rs_pz_card_del rs_bin_clear">清空回收站</span>' : ''}
</div>
${types.length > 1 ? `<div class="rs_pz_cats rs_on">${['', ...types].map(t => `<span class="rs_chip${bin.type === t ? ' rs_on' : ''}" data-t="${t}">${t ? BIN_TYPES[t] : '全部'}</span>`).join('')}</div>` : ''}
<div class="rs_pz_list rs_bin_list">${list.map(x => `<div class="rs_pz_row" data-id="${x.id}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(x.label || '（无名）')}</span><span class="rs_pz_cat_tag">${BIN_TYPES[x.type] || x.type}</span></div><div class="rs_pz_pv">${escapeHtml(`${x.sub || ''} · ${binAgo(x.time)}删除`)}</div></div><span class="rs_pz_card_btn" data-a="restore">恢复</span><span class="rs_pz_card_btn rs_pz_card_del" data-a="drop">删除</span></div>`).join('')
    || '<div class="rs_empty">回收站是空的。插件里删掉的聊天文件、预设和世界书条目、正则、楼层版本、存档都会先放在这里。</div>'}</div>`);
}

const EXT_CHECK_AT_ONCE = 3;
const EXT_NAME_MIN = 4;
const EXT_DATA_SHOW = 6;
const ext = { list: [], info: {}, busy: {}, q: '', reload: false, gen: 0, tab: 'list' };

function extRepo(url) {
    const u = String(url || '').trim().replace(/\.git\/?$/, '').replace(/\/$/, '');
    if (!u) return '';
    const m = u.match(/^(?:https?:\/\/|git@)[^/:]+[/:](.+)$/);
    return m ? m[1] : u;
}

function extWeb(url) {
    const u = String(url || '').trim().replace(/\.git\/?$/, '');
    const m = u.match(/^git@([^:]+):(.+)$/);
    if (m) return `https://${m[1]}/${m[2]}`;
    return /^https?:\/\//.test(u) ? u : '';
}

async function extLoad() {
    const gen = ++ext.gen;
    $('#rs_panel .rs_ext').html('<div class="rs_empty">正在读插件列表…</div>');
    let list = [];
    try {
        const r = await fetch('/api/extensions/discover', { headers: ctx().getRequestHeaders() });
        if (r.ok) list = await r.json();
    } catch { }
    const items = await Promise.all((Array.isArray(list) ? list : [])
        .filter(x => x && x.type !== 'system' && String(x.name || '').startsWith('third-party/'))
        .map(async x => {
            const folder = String(x.name).slice('third-party/'.length);
            let man = null;
            try { man = JSON.parse(await loText(`/scripts/extensions/${x.name}/manifest.json`)); } catch { }
            return { folder, key: `${x.type === 'global' ? 'g' : 'l'}:${folder}`, global: x.type === 'global', title: String(man?.display_name || folder), ver: String(man?.version || ''), author: String(man?.author || '') };
        }));
    if (gen !== ext.gen) return;
    ext.list = items.sort((a, b) => a.title.localeCompare(b.title, 'zh'));
    extRender();
    extCheck(false);
}

async function extCheck(force) {
    const gen = ext.gen;
    const todo = ext.list.filter(x => force || !ext.info[x.key]);
    todo.forEach(x => { ext.info[x.key] = { ...ext.info[x.key], checking: true }; });
    extRenderList();
    let i = 0;
    const one = async () => {
        while (i < todo.length) {
            const x = todo[i++];
            const r = await apiPost('/api/extensions/version', { extensionName: x.folder, global: x.global });
            let d = null;
            try { d = r?.ok ? await r.json() : null; } catch { }
            ext.info[x.key] = d ? { url: d.remoteUrl || '', branch: d.currentBranchName || '', hash: d.currentCommitHash || '', up: !!d.isUpToDate } : { failed: true };
            if (gen === ext.gen) extRenderList();
        }
    };
    await Promise.all(Array.from({ length: EXT_CHECK_AT_ONCE }, one));
}

function extRender() {
    const tabs = `<div class="rs_rx_tabs rs_ext_tabs"><span data-t="list" class="${ext.tab === 'list' ? 'rs_on' : ''}">已装插件</span><span data-t="lo" class="${ext.tab === 'lo' ? 'rs_on' : ''}">删掉的插件留下的数据</span></div>`;
    if (ext.tab === 'lo') {
        $('#rs_panel .rs_ext').html(`${tabs}<div class="rs_ext_lo"><div class="rs_set_note">找出酒馆设置和浏览器存储里，没有已装插件或酒馆助手脚本在用的数据。</div><div class="menu_button rs_lo_scan">${lo.scan ? '重新扫描' : '扫描'}</div><div class="rs_lo"></div></div>`);
        return loRender();
    }
    $('#rs_panel .rs_ext').html(`${tabs}
<div class="rs_bar rs_ext_head"><input type="search" class="text_pole rs_ext_q" placeholder="搜插件名或仓库名" value="${escapeHtml(ext.q)}"><span class="rs_icon rs_ext_check fa-solid fa-rotate" title="重新检查更新"></span></div>
<div class="rs_bar rs_ext_head"><input type="url" class="text_pole rs_ext_q rs_ext_url" placeholder="贴仓库地址装新插件" autocapitalize="off" autocorrect="off"><span class="rs_pz_card_btn rs_ext_add">安装</span></div>
<div class="rs_ext_top"></div>
<div class="rs_pz_list rs_ext_list"></div>`);
    extRenderList();
}

function extRenderList() {
    const $box = $('#rs_panel .rs_ext');
    if (!$box.length) return;
    const news = ext.list.filter(x => ext.info[x.key]?.up === false);
    $box.find('.rs_ext_top').html(`${ext.reload ? '<div class="rs_ext_reload">改动要刷新页面才生效<span class="rs_pz_card_btn rs_ext_reload_btn">刷新</span></div>' : ''}${news.length ? `<div class="rs_ext_reload">${news.length} 个插件有更新<span class="rs_pz_card_btn rs_ext_all">全部更新</span></div>` : ''}`);
    const q = ext.q.trim().toLowerCase();
    const shown = ext.list.filter(x => !q || [x.title, x.folder, extRepo(ext.info[x.key]?.url)].some(t => t.toLowerCase().includes(q)));
    $box.find('.rs_ext_list').html(shown.map(x => {
        const f = ext.info[x.key] || {};
        const repo = extRepo(f.url);
        const web = extWeb(f.url);
        const base = repo.split('/').pop();
        const state = ext.busy[x.key] || (f.checking ? '检查中…' : f.failed ? '查不到版本' : f.up === false ? '有更新' : f.up ? '已最新' : '');
        const sub = [
            repo ? (web ? `<a href="${escapeHtml(web)}" target="_blank" rel="noopener">${escapeHtml(repo)}</a>` : escapeHtml(repo)) : '',
            !repo || base !== x.folder ? `文件夹 ${escapeHtml(x.folder)}` : '',
            x.ver ? `v${escapeHtml(x.ver)}` : '',
            x.global ? '全局' : '',
        ].filter(Boolean).join(' · ');
        return `<div class="rs_pz_row rs_ext_row" data-n="${escapeHtml(x.key)}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(x.title)}</span>${state ? `<span class="rs_pz_cat_tag${f.up === false && !ext.busy[x.key] ? ' rs_ext_new' : ''}">${state}</span>` : ''}</div><div class="rs_pz_pv">${sub}</div></div>${f.up === true || ext.busy[x.key] ? '' : '<span class="rs_pz_card_btn" data-a="up">更新</span>'}<span class="rs_pz_card_btn rs_pz_card_del" data-a="del">删除</span></div>`;
    }).join('') || `<div class="rs_empty">${ext.list.length ? '没有搜到' : '没有装第三方插件，或者读不到插件列表'}</div>`);
}

async function extUpdate(x) {
    ext.busy[x.key] = '正在更新…';
    extRenderList();
    const r = await apiPost('/api/extensions/update', { extensionName: x.folder, global: x.global });
    let d = null;
    try { d = r?.ok ? await r.json() : null; } catch { }
    delete ext.busy[x.key];
    if (!d) {
        extRenderList();
        toastr.error(`「${x.title}」更新失败${r ? `（${r.status}）` : ''}`);
        return false;
    }
    ext.info[x.key] = { ...ext.info[x.key], up: true, hash: d.shortCommitHash || ext.info[x.key]?.hash };
    if (!d.isUpToDate) ext.reload = true;
    extRenderList();
    return true;
}

async function extUpdateAll() {
    const todo = ext.list.filter(x => ext.info[x.key]?.up === false && !ext.busy[x.key]);
    let n = 0;
    for (const x of todo) if (await extUpdate(x)) n++;
    if (n) toastr.success(`更新了 ${n} 个插件，刷新页面后生效`);
}

async function extAdd() {
    const input = document.querySelector('#rs_panel .rs_ext_url');
    const url = input?.value.trim();
    if (!url) return toastr.info('先贴仓库地址');
    if (!/^https?:\/\/[^\s/]+\/\S+/.test(url)) return toastr.warning('地址要以 https:// 开头');
    const $btn = $('#rs_panel .rs_ext_add');
    if ($btn.data('busy')) return;
    if (!(await askConfirm(`安装 ${extRepo(url)}？第三方插件能读写酒馆里的东西，只装信得过的。`))) return;
    $btn.data('busy', true).text('安装中…');
    const r = await apiPost('/api/extensions/install', { url, global: false });
    if (!r?.ok) {
        const why = r ? await r.text().catch(() => '') : '';
        toastr.error(why.slice(0, 200) || '请求没成功', '没装上');
        $btn.data('busy', false).text('安装');
        return;
    }
    ext.reload = true;
    toastr.success('装好了，刷新页面后生效');
    await extLoad();
}

async function extInstall(d) {
    if (!d?.url) return false;
    const r = await apiPost('/api/extensions/install', { url: d.url, global: !!d.global, branch: d.branch || undefined });
    if (!r?.ok) return false;
    ext.reload = true;
    toastr.info('装回来了，刷新页面后生效');
    return true;
}

function extOwnData(x) {
    const c = ctx();
    const names = [x.folder, x.title, extRepo(ext.info[x.key]?.url).split('/').pop()].map(loNorm).filter(n => n.length >= EXT_NAME_MIN);
    const hit = k => {
        const n = loNorm(k);
        return n.length >= EXT_NAME_MIN && names.some(m => n.includes(m));
    };
    const set = Object.keys(c.extensionSettings || {}).filter(k => (k !== MODULE || x.folder === 'st-regen-splice') && hit(k));
    const ls = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && hit(k)) ls.push(k);
        }
    } catch { }
    return { set, ls };
}

async function extAct(key, a) {
    const x = ext.list.find(y => y.key === key);
    if (!x || ext.busy[key]) return;
    if (a === 'up') {
        if (await extUpdate(x)) toastr.success(`「${x.title}」已更新，刷新页面后生效`);
        return;
    }
    const f = ext.info[key] || {};
    const data = extOwnData(x);
    const n = data.set.length + data.ls.length;
    const back = f.url ? '仓库地址会先放进回收站，在回收站点恢复会重新安装。' : '它读不到仓库地址，删了没法从回收站装回来。';
    if (!n) {
        if (await askConfirm(`删除插件「${x.title}」？${back}`)) extDelete(x, null);
        return;
    }
    const list = [...data.set.map(k => `设置 ${k}`), ...data.ls.map(k => `本地存储 ${k}`)];
    rsMenu(`删除「${x.title}」？${back}找到它留下的数据 ${n} 项：${list.slice(0, EXT_DATA_SHOW).join('、')}${n > EXT_DATA_SHOW ? ' 等' : ''}`, [
        { t: `删插件，也删它的数据（数据进回收站）`, danger: true, fn: () => extDelete(x, data) },
        { t: '只删插件，数据留着', fn: () => extDelete(x, null) },
    ]);
}

async function extDelete(x, data) {
    const key = x.key;
    const f = ext.info[key] || {};
    if (f.url && !(await binAdd({ type: 'ext', label: x.title, sub: extRepo(f.url), data: { url: f.url, branch: f.branch, global: x.global } }))) return toastr.error('没放进回收站，没删');
    ext.busy[key] = '正在删除…';
    extRenderList();
    const r = await apiPost('/api/extensions/delete', { extensionName: x.folder, global: x.global });
    let left = false;
    if (r?.ok) {
        try {
            const d = await fetch('/api/extensions/discover', { headers: ctx().getRequestHeaders() });
            const list = d.ok ? await d.json() : [];
            left = Array.isArray(list) && list.some(y => y?.name === `third-party/${x.folder}` && (y.type === 'global') === x.global);
        } catch { }
    }
    delete ext.busy[key];
    if (!r?.ok || left) {
        extRenderList();
        let why = '';
        try { why = r && !r.ok ? (await r.text()).slice(0, 120) : ''; } catch { }
        return toastr.error(left ? `酒馆回了「删好了」，但「${x.title}」的文件夹还在` : `「${x.title}」删除失败（${r ? r.status : '连不上酒馆'}）${why ? `：${why}` : ''}`);
    }
    let gone = 0;
    if (data) {
        const c = ctx();
        for (const k of data.set) {
            const value = useQuiet(() => structuredClone(c.extensionSettings[k]));
            if (!(await binAdd({ type: 'extset', label: k, sub: `「${x.title}」的设置`, data: { key: k, value } }))) continue;
            delete c.extensionSettings[k];
            gone++;
        }
        if (data.set.length) c.saveSettingsDebounced();
        for (const k of data.ls) {
            const value = useQuiet(() => localStorage.getItem(k));
            if (!(await binAdd({ type: 'ls', label: k, sub: `「${x.title}」的本地存储`, data: { key: k, value } }))) continue;
            localStorage.removeItem(k);
            gone++;
        }
    }
    ext.list = ext.list.filter(y => y !== x);
    delete ext.info[key];
    ext.reload = true;
    extRenderList();
    const more = data ? `，它的数据删了 ${gone} 项（回收站能找回）` : '';
    if (await askConfirm(`「${x.title}」已经从酒馆里删掉了${more}。酒馆要刷新页面才会把它卸下来，现在刷新吗？`)) location.reload();
}

async function binRestore(x) {
    const d = x.data;
    const c = ctx();
    if (x.type === 'theme') return thRestore(d);
    if (x.type === 'ext') return extInstall(d);
    if (x.type === 'preset') return presetRestore(d);
    if (x.type === 'extset') {
        if (Object.hasOwn(c.extensionSettings, d.key)) {
            toastr.warning(`「${d.key}」现在已经有了，没覆盖`);
            return false;
        }
        c.extensionSettings[d.key] = d.value;
        c.saveSettingsDebounced();
        return true;
    }
    if (x.type === 'ls') {
        try {
            if (localStorage.getItem(d.key) !== null) {
                toastr.warning(`「${d.key}」现在已经有了，没覆盖`);
                return false;
            }
            localStorage.setItem(d.key, d.value);
            return true;
        } catch {
            return false;
        }
    }
    if (x.type === 'api') {
        const list = apiList();
        if (!list.some(y => y.id === d.id)) list.push({ ...d, keyDirty: true });
        c.saveSettingsDebounced();
        apiRefresh();
        return true;
    }
    if (x.type === 'css') {
        const cur = bzLiveCss();
        if (cur && !(await binAdd({ type: 'css', label: '自定义 CSS', sub: `${cur.length} 字`, data: { css: cur } }))) return false;
        bzWrite(d.css);
        return true;
    }
    if (x.type === 'fav') {
        const list = await favAll();
        if (!list.some(y => y.id === d.id)) await idbPut(FAV_KEY, [d, ...list]);
        favMarksSoon();
        return true;
    }
    if (x.type === 'ver') {
        return !!await idbUpdate('ver:' + d.key, list => list.some(v => v.id === d.item.id) ? list : [...list, d.item]);
    }
    if (x.type === 'snap') {
        return !!await idbUpdate(d.key, list => {
            const have = new Set(list.map(item => JSON.stringify([item.time, item.text])));
            return [...list, ...d.items.filter(item => !have.has(JSON.stringify([item.time, item.text])))].sort((a, b) => a.time - b.time);
        });
    }
    if (x.type === 'mes') {
        if (c.getCurrentChatId?.() !== d.chat) {
            toastr.warning('先打开原来那个聊天再恢复');
            return false;
        }
        const before = c.chat.slice();
        for (const { i, m } of d.items) c.chat.splice(Math.min(i, c.chat.length), 0, structuredClone(m));
        if (await c.saveChat() === false) {
            c.chat.splice(0, c.chat.length, ...before);
            throw new Error('聊天保存失败');
        }
        await c.reloadCurrentChat?.();
        return true;
    }
    if (x.type === 'swipe') {
        const m = c.chat?.[d.mes];
        if (c.getCurrentChatId?.() !== d.chat || !m) {
            toastr.warning('先打开原来那个聊天再恢复');
            return false;
        }
        const previous = { swipes: m.swipes, swipe_info: m.swipe_info };
        const submitted = [...(Array.isArray(m.swipes) ? m.swipes : [m.mes]), d.text];
        m.swipes = submitted;
        if (Array.isArray(m.swipe_info)) m.swipe_info = [...m.swipe_info, d.info ?? {}];
        try {
            if (await c.saveChat() === false) throw new Error('聊天保存失败');
        } catch (error) {
            if (m.swipes === submitted) Object.assign(m, previous);
            throw error;
        }
        if (ctx().chat[d.mes] === m) refreshSwipeUI(d.mes, m);
        return true;
    }
    if (x.type === 'rx') {
        if (state.target?.kind === 'regex' && rx.scope === d.scope && rx.dirty) {
            toastr.warning('正则页还有没保存的改动，先保存或撤回');
            return false;
        }
        const cur = structuredClone(await rxStore(d.scope));
        if (!cur.some(y => y.id === d.item.id)) {
            cur.splice(Math.min(d.index, cur.length), 0, d.item);
            if (!(await rxWrite(d.scope, cur))) return false;
        }
        if (state.target?.kind === 'regex' && rx.scope === d.scope) {
            await rxLoad(d.scope);
            rxRender();
        }
        await rxRefreshChat();
        return true;
    }
    if (x.type === 'pz' || x.type === 'wi') {
        const type = x.type === 'wi' ? 'w' : 'p';
        if (pz.tgt?.type === type && pz.tgt.name === d.name && pz.tgt.dirty) {
            toastr.warning('缝合页里这一项还有没保存的改动，先保存或撤回');
            return false;
        }
        if (type === 'w') {
            const data = structuredClone(await c.loadWorldInfo(d.name));
            if (!data?.entries) {
                toastr.warning('找不到这本世界书');
                return false;
            }
            const item = structuredClone(d.item);
            const same = data.entries[item.uid];
            if (!same || same.comment !== item.comment || same.content !== item.content) {
                if (same) item.uid = Math.max(-1, ...Object.keys(data.entries).map(Number).filter(Number.isInteger)) + 1;
                const list = pzWorldList(data);
                const i = d.after == null ? 0 : list.findIndex(w => w.uid === d.after) + 1;
                list.splice(i > 0 ? i : 0, 0, item);
                data.entries[item.uid] = item;
                list.forEach((w, k) => { w.displayIndex = k; });
                if (!(await pzWriteWorld(d.name, data))) return false;
            }
        } else {
            const pm = await pzPM();
            const preset = await pzLoadPreset(d.name);
            if (!preset) {
                toastr.warning('找不到这个预设');
                return false;
            }
            if (!preset.prompts.some(y => y.identifier === d.item.identifier)) {
                preset.prompts.push(structuredClone(d.item));
                if (d.inOrder) {
                    const order = pzOrder(preset).order;
                    const i = d.after ? order.findIndex(o => o.identifier === d.after) + 1 : 0;
                    order.splice(i > 0 ? i : 0, 0, { identifier: d.item.identifier, enabled: d.enabled });
                }
                if (!(await pzWrite(pm, d.name, preset))) return false;
            }
        }
        if (pz.tgt?.type === type && pz.tgt.name === d.name) {
            await pzSetTarget(d.name);
            pzRender();
        }
        return true;
    }
    if (x.type === 'card') {
        const form = new FormData();
        form.append('avatar', d.blob, d.avatar);
        form.append('file_type', 'png');
        form.append('preserved_name', d.avatar);
        const res = await formPost('/api/characters/import', form);
        const data = res?.ok ? await res.json().catch(() => null) : null;
        if (!data?.file_name) return false;
        const avatar = `${data.file_name}.png`;
        if (d.tags?.length) c.tagMap[avatar] = [...d.tags];
        c.saveSettingsDebounced();
        await c.getCharacters();
        return true;
    }
    if (x.type === 'persona') {
        const { pu } = await personaInfo();
        if (!ctx().powerUserSettings || !d.blob || Object.hasOwn(pu.personas || {}, d.avatar)) {
            toastr.warning('头像备份缺失或同名人设已存在，原数据未更改');
            return false;
        }
        const response = await apiPost('/api/avatars/get', {});
        const avatars = response?.ok ? await response.json() : null;
        if (!Array.isArray(avatars) || avatars.includes(d.avatar)) {
            toastr.warning('无法确认头像文件名可用，没有恢复');
            return false;
        }
        const form = new FormData();
        form.append('avatar', d.blob, d.avatar);
        form.append('overwrite_name', d.avatar);
        if (!(await formPost('/api/avatars/upload', form))?.ok) return false;
        pu.personas ??= {};
        pu.personas[d.avatar] = d.name;
        if (d.desc) (pu.persona_descriptions = pu.persona_descriptions || {})[d.avatar] = d.desc;
        const meta = shelfPersonaMeta();
        if (d.fav && !meta.personaFav.includes(d.avatar)) meta.personaFav.push(d.avatar);
        c.saveSettingsDebounced();
        try { (await import('/scripts/personas.js')).getUserAvatars?.(true); } catch { }
        return true;
    }
    if (x.type === 'book') {
        const id = worldNames().includes(d.name) ? `${d.name} 恢复 ${humanStamp()}` : d.name;
        await c.saveWorldInfo(id, structuredClone(d.data), true);
        await syncLists(true);
        if (!worldNames().includes(id)) return false;
        if (id !== d.name) toastr.info(`原名已被占用，恢复成「${id}」`);
        return true;
    }
    if (x.type === 'chat') {
        const old = await chatGet(d);
        const id = Array.isArray(old) && old.length ? `${d.file_id} 恢复 ${humanStamp()}` : d.file_id;
        if (!(await chatApi('save', { ...d, file_id: id }, d.chat))?.ok) return false;
        const gr = d.group && (c.groups || []).find(y => y.id === d.group);
        if (gr && Array.isArray(gr.chats) && !gr.chats.includes(id)) {
            gr.chats.push(id);
            await apiPost('/api/groups/edit', gr);
        }
        if (id !== d.file_id) toastr.info(`原名已被占用，恢复成「${id}」`);
        return true;
    }
    return false;
}

function humanStamp() {
    const d = new Date();
    const z = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}-${z(d.getDate())} ${z(d.getHours())}${z(d.getMinutes())}`;
}

async function binAct(id, a) {
    const x = (await binAll()).find(y => y.id === id);
    if (!x) return;
    if (a === 'drop') {
        if (!(await askConfirm(`彻底删除「${x.label}」？之后就真的找不回来了`))) return;
    } else {
        let ok = false;
        try {
            ok = await binRestore(x);
        } catch (e) {
            console.error('[重生成拼接] 恢复失败', e);
        }
        if (!ok) return toastr.error('没能恢复');
        toastr.success(`「${x.label}」已恢复`);
    }
    if (!await binDrop([id])) toastr.warning('回收站条目未移除');
    binRender();
}

const FAV_KEY = 'favs';
const FAV_PREVIEW = 60;
const FAV_NOTE_MS = 500;
const fav = { q: '', open: null, timer: 0, qt: 0, nt: 0, groups: new Map() };

const favChatId = () => String(ctx().getCurrentChatId?.() || '');
const chatOwnerKey = (avatar, group) => group ? 'g:' + group : avatar ? 'c:' + avatar : '';
const currentChatOwner = () => chatOwnerKey(currentChar()?.avatar, ctx().groupId);
const favDate = m => String(m?.send_date ?? '');

async function favAll() {
    const v = await idbGet(FAV_KEY);
    return Array.isArray(v) ? v : [];
}

function favChatLabel() {
    const c = ctx();
    const who = c.groupId ? c.groups?.find(g => String(g.id) === String(c.groupId))?.name : c.characters?.[c.characterId]?.name;
    return [who || c.name2, favChatId()].filter(Boolean).join(' · ');
}

const favMatch = (f, m, i) => !!m && favDate(m) === f.date && (m.name || '') === f.name && (i === f.mesid || !!f.date);

function favLive(f) {
    const chat = ctx().chat || [];
    if (f.chat !== favChatId()) return null;
    if (favMatch(f, chat[f.mesid], f.mesid)) return { i: f.mesid, m: chat[f.mesid] };
    const i = f.date ? chat.findIndex((m, k) => favMatch(f, m, k)) : -1;
    return i >= 0 ? { i, m: chat[i] } : null;
}

async function favFind(id) {
    const m = ctx().chat?.[id];
    const chat = favChatId();
    return m ? (await favAll()).find(f => f.chat === chat && favMatch(f, m, id)) || null : null;
}

async function favRemove(f) {
    if (!(await binAdd({ type: 'fav', label: `${f.name || '（无名）'} · 第 ${f.mesid} 楼`, sub: f.chatLabel, data: f }))) {
        toastr.error('没能放进回收站，为了安全没有取消');
        return false;
    }
    await idbPut(FAV_KEY, (await favAll()).filter(y => y.id !== f.id));
    favMarksSoon();
    return true;
}

async function favToggle(id) {
    const c = ctx();
    const m = c.chat?.[id];
    if (!m) return;
    const hit = await favFind(id);
    if (hit) {
        if (await favRemove(hit)) toastr.info('取消收藏了，回收站里能找回');
        return;
    }
    const item = { id: pzUid(), chat: favChatId(), chatOwner: currentChatOwner(), chatLabel: favChatLabel(), mesid: id, date: favDate(m), name: m.name || '', user: !!m.is_user, mes: String(m.mes ?? ''), at: Date.now() };
    if (!(await idbPut(FAV_KEY, [item, ...(await favAll())]))) return toastr.error(`没能收藏（${idbWhy()}）`);
    toastr.success(`收藏了第 ${id} 楼，在插件的「收藏」里看`);
    favMarksSoon();
}

function favMarksSoon() {
    clearTimeout(fav.timer);
    fav.timer = setTimeout(favMarks, 100);
}

async function favMarks() {
    const chat = favChatId();
    const list = (await favAll()).filter(f => f.chat === chat);
    const c = ctx();
    document.querySelectorAll('#chat .mes[mesid]').forEach(el => {
        const i = Number(el.getAttribute('mesid'));
        const m = c.chat?.[i];
        const on = list.some(f => favMatch(f, m, i));
        el.classList.toggle('rs_faved', on);
        el.querySelectorAll('.rs_fav_btn').forEach(b => {
            b.classList.toggle('fa-solid', on);
            b.classList.toggle('fa-regular', !on);
            b.title = on ? '取消收藏' : '收藏这一楼';
        });
    });
}

function favPlain(text) {
    const source = String(text ?? '');
    if (!/<(?:html|body|div|span|p|br|strong|em|table|section|article|ul|ol|li|details|style|script|iframe|img|a|h[1-6])(?:\s|\/?>)/i.test(source)) return source;
    const template = document.createElement('template');
    template.innerHTML = source.replace(/^\s*```html\s*\n([\s\S]*?)\n```\s*$/i, '$1');
    const root = template.content;
    root.querySelectorAll('style,script,template,iframe,noscript').forEach(el => el.remove());
    root.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
    root.querySelectorAll('p,div,li,section,article,blockquote,tr,h1,h2,h3,h4,h5,h6').forEach(el => el.append('\n'));
    return root.textContent.replace(/\n{3,}/g, '\n\n').trim();
}

async function favRender() {
    const $box = $('#rs_panel .rs_fav');
    const list = await favAll();
    if (fav.open) {
        const f = list.find(y => y.id === fav.open);
        if (!f) {
            fav.open = null;
            return favRender();
        }
        const live = favLive(f);
        if (live && String(live.m.mes ?? '') !== f.mes) {
            f.mes = String(live.m.mes ?? '');
            f.mesid = live.i;
            await idbPut(FAV_KEY, list);
        }
        const here = f.chat === favChatId();
        const note = live ? (live.m.is_system ? '这楼现在是隐藏的，内容照样能看' : '') : here ? '原楼已经删掉了，显示的是收藏时的内容' : `在别的聊天（${f.chatLabel || f.chat}），显示的是最后看到的内容`;
        $box.html(`
<div class="rs_bar rs_fav_head"><span class="rs_icon rs_fav_back fa-solid fa-chevron-left" title="返回"></span><div class="rs_bar_title">${escapeHtml(f.name || '（无名）')} · 第 ${live ? live.i : f.mesid} 楼</div><div class="rs_bar_spacer"></div>

  <span class="rs_icon rs_fav_act fa-solid fa-copy" data-a="copy" title="复制"></span>
  ${live ? '<span class="rs_icon rs_fav_act fa-solid fa-location-arrow" data-a="jump" title="跳到聊天里这楼"></span>' : ''}
  <span class="rs_icon rs_fav_act fa-solid fa-star" data-a="del" title="取消收藏"></span>
</div>
${note ? `<div class="rs_fav_note">${escapeHtml(note)}</div>` : ''}
<div class="rs_fav_read"><textarea class="text_pole rs_fav_memo" rows="2" placeholder="备注：为什么收藏、想以后怎么用……">${escapeHtml(f.note || '')}</textarea><pre class="rs_fav_raw">${escapeHtml(favPlain(f.mes))}</pre></div>`);
        return;
    }
    if (!$box.find('.rs_fav_q').length) {
        $box.html(`<div class="rs_pz_filter"><input type="text" class="rs_fav_q" placeholder="搜收藏的内容、名字、聊天"></div><div class="rs_pz_list rs_fav_list"></div>`);
        $box.find('.rs_fav_q').val(fav.q);
    }
    const q = fav.q.toLowerCase();
    const chat = favChatId();
    const shown = list.filter(f => !q || `${f.name} ${f.chatLabel} ${f.note || ''} ${favPlain(f.mes)}`.toLowerCase().includes(q));
    const groups = new Map();
    for (const f of shown) {
        const key = f.chat || '';
        if (!groups.has(key)) groups.set(key, { key, title: f.chatLabel || f.chat || '未记录聊天', current: f.chat === chat, items: [] });
        groups.get(key).items.push(f);
    }
    const sorted = [...groups.values()].sort((a, b) => Number(b.current) - Number(a.current) || Math.max(...b.items.map(f => f.at)) - Math.max(...a.items.map(f => f.at)));
    const row = f => {
        const live = favLive(f);
        const tag = f.chat !== chat ? '' : !live ? '原楼已删' : live.m.is_system ? '已隐藏' : '';
        return `<div class="rs_pz_row rs_fav_row" data-id="${f.id}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(f.name || '（无名）')} · 第 ${live ? live.i : f.mesid} 楼</span>${tag ? `<span class="rs_pz_cat_tag">${tag}</span>` : ''}</div>${f.note ? `<div class="rs_pz_pv rs_fav_memo_pv">备注：${escapeHtml(previewText(f.note, FAV_PREVIEW))}</div>` : ''}<div class="rs_pz_pv">${escapeHtml(previewText(favPlain(live ? live.m.mes : f.mes), FAV_PREVIEW))}</div></div></div>`;
    };
    const html = sorted.map(g => {
        g.items.sort((a, b) => (favLive(a)?.i ?? a.mesid) - (favLive(b)?.i ?? b.mesid));
        const open = q || (fav.groups.get(g.key) ?? g.current);
        return `<details data-fav-group="${escapeHtml(g.key)}"${open ? ' open' : ''}><summary class="rs_pz_row">${escapeHtml(g.title)} · ${g.items.length} 条${g.current ? ' · 当前' : ''}</summary>${g.items.map(row).join('')}</details>`;
    }).join('');
    $box.find('.rs_fav_list').html(html || `<div class="rs_empty">${list.length ? '没找到' : '还没有收藏。点楼层的「…」菜单里的星星图标就能收藏，隐藏或删掉原楼以后这里照样能看。'}</div>`);
}

async function favSaveNote(id, note) {
    if (!id) return;
    const text = String(note ?? '').trim();
    const saved = await idbUpdate(FAV_KEY, list => list.map(f => f.id === id ? { ...f, note: text } : f));
    if (!saved) toastr.error(`备注没存上（${idbWhy()}）`);
}

async function favAct(a) {
    const f = (await favAll()).find(y => y.id === fav.open);
    if (!f) return;
    if (a === 'copy') return copyText(favPlain(favLive(f)?.m.mes ?? f.mes));
    if (a === 'jump') {
        const live = favLive(f);
        if (!live) return;
        await closePanel(true);
        return jumpTo(live.i);
    }
    if (a === 'del') {
        if (!(await favRemove(f))) return;
        toastr.info('取消收藏了，回收站里能找回');
        fav.open = null;
        favRender();
    }
}

const GEN_KEY = 'gens';
const GEN_KEEP = 100;
const GEN_TYPES = { normal: '新回复', regenerate: '重新生成', swipe: '换一版', continue: '继续', impersonate: '代写', quiet: '后台生成' };
const GEN_WI_POS = ['角色前', '角色后', '作者注释前', '作者注释后', '按深度插入', '示例前', '示例后', '出口'];
const GEN_NAMES = { main: '主提示', nsfw: '辅助提示', jailbreak: '后置指令', enhanceDefinitions: '增强定义', worldInfoBefore: '世界书（角色前）', worldInfoAfter: '世界书（角色后）', charDescription: '角色描述', charPersonality: '角色性格', scenario: '场景', personaDescription: '用户人设', dialogueExamples: '对话示例', chatHistory: '聊天记录', impersonate: '代写指令', quietPrompt: '后台指令', bias: '开头引导', groupNudge: '群聊提示', continueNudge: '继续提示', summary: '总结', authorsNote: '作者注释', vectorsMemory: '向量记忆', vectorsDataBank: '资料库', smartContext: '智能上下文', newMainChat: '新对话标记', newChat: '示例标记', continuePrefill: '继续的开头' };
const GEN_SRC = { main: '预设', nsfw: '预设', jailbreak: '预设', enhanceDefinitions: '预设', impersonate: '预设', continueNudge: '预设', groupNudge: '预设', bias: '预设', worldInfoBefore: '世界书', worldInfoAfter: '世界书', charDescription: '角色卡', charPersonality: '角色卡', scenario: '角色卡', dialogueExamples: '角色卡', personaDescription: '人设', chatHistory: '聊天', summary: '扩展', authorsNote: '扩展', vectorsMemory: '扩展', vectorsDataBank: '扩展', smartContext: '扩展', newMainChat: '预设', newChat: '预设', continuePrefill: '聊天' };
const GEN_TC = [['instruction', '系统提示', '预设'], ['charDescription', '角色描述', '角色卡'], ['charPersonality', '角色性格', '角色卡'], ['scenarioText', '场景', '角色卡'], ['userPersona', '用户人设', '人设'], ['worldInfoString', '世界书', '世界书'], ['examplesString', '对话示例', '角色卡'], ['summarizeString', '总结', '扩展'], ['authorsNoteString', '作者注释', '扩展'], ['chatVectorsString', '向量记忆', '扩展'], ['dataBankVectorsString', '资料库', '扩展'], ['mesSendString', '聊天记录', '聊天']];
const gen = { list: [], saved: null, cur: null, open: null, chatGroups: new Map(), keyword: '', view: 'group', presetPreview: null, groups: new Set(), searchClosed: new Set(), exp: new Set() };

async function genSaved() {
    if (!gen.saved) {
        const v = await idbGet(GEN_KEY);
        gen.saved ??= Array.isArray(v) ? v : [];
    }
    return gen.saved;
}

function genAll() {
    const ids = new Set(gen.list.map(x => x.id));
    return [...gen.list, ...(gen.saved || []).filter(x => !ids.has(x.id))]
        .filter(x => x.main || x.lite || x.type !== 'normal' || x.parts.filter(p => p.src === '预设').length > 4)
        .sort((a, b) => b.at - a.at);
}

async function genKeep(r) {
    const snapshot = structuredClone(r);
    const saved = await idbUpdate(GEN_KEY, list => [snapshot, ...list.filter(x => x.id !== r.id)]
        .sort((a, b) => b.at - a.at).slice(0, GEN_KEEP));
    if (saved) gen.saved = saved;
    else toastr.warning('生成记录暂时只保存在当前页面');
}

function genText(c) {
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map(x => typeof x === 'string' ? x : x?.text ?? (Array.isArray(x?.parts) ? genText(x.parts) : x?.type ? `[${x.type}]` : '')).join('\n');
    if (c && typeof c === 'object' && Array.isArray(c.parts)) return genText(c.parts);
    return c == null ? '' : String(c);
}

const genLastBefore = new WeakMap();

const GEN_EXT_NAMES = {
    '1_memory': ['总结', '插件注入'],
    '2_floating_prompt': ['作者注释', '插件注入'],
    '3_vectors': ['向量记忆', '插件注入'],
    '4_vectors_data_bank': ['资料库', '插件注入'],
    'smart_context': ['智能上下文', '插件注入'],
    'PERSONA_DESCRIPTION': ['用户人设', '人设'],
    'QUIET_PROMPT': ['后台指令', '酒馆内置'],
    '__STORY_STRING__': ['故事串', '酒馆内置'],
};

const GEN_MUTATES = /\{\{\s*(?:(?:set|add|inc|dec|delete|flush)(?:global|chat)?var|[.$][\w-]+\s*(?:\+\+|--|[-+|?]*=(?!=)))/i;

function genSub(text) {
    const raw = String(text ?? '');
    if (!raw || !raw.includes('{{')) return raw;
    if (GEN_MUTATES.test(raw)) {
        const c = ctx();
        return raw.replace(/\{\{user\}\}/gi, () => c.name1 || '').replace(/\{\{char\}\}/gi, () => c.name2 || '');
    }
    try { return String(ctx().substituteParams?.(raw) ?? raw); } catch { return raw; }
}

function genExtInfo(id) {
    if (GEN_EXT_NAMES[id]) return { id, name: GEN_EXT_NAMES[id][0], src: GEN_EXT_NAMES[id][1] };
    const depth = /^customDepthWI_(\d+)_(\d+)$/i.exec(id);
    if (depth) return { id, name: `世界书 @深度 ${depth[1]}`, src: '世界书' };
    const outlet = /^customWIOutlet_(.+)$/i.exec(id);
    if (outlet) return { id, name: `世界书出口 · ${outlet[1]}`, src: '世界书' };
    if (/^custom(?:DepthWI|WIOutlet)/i.test(id)) return { id, name: '世界书注入', src: '世界书' };
    if (/^DEPTH_PROMPT/i.test(id)) return { id, name: '角色卡深度提示', src: '角色卡' };
    return { id, name: id, src: '插件注入' };
}

function genSnapExt(cur) {
    if (!cur) return;
    const map = new Map((cur.ext || []).map(x => [x.id, x]));
    for (const [id, prompt] of Object.entries(ctx().extensionPrompts || {})) {
        if (typeof prompt?.value !== 'string' || !prompt.value.trim()) continue;
        const info = genExtInfo(id);
        const role = ['system', 'user', 'assistant'][prompt.role ?? 0] || 'system';
        map.set(id, { ...info, role, raw: prompt.value, value: genSub(prompt.value), depth: prompt.depth, position: prompt.position });
    }
    cur.ext = [...map.values()];
}

let genApi = null;

function genArm(data) {
    if (data?.dryRun || !gen.cur || gen.cur.parts) return;
    if (gen.quiet) {
        gen.quiet = false;
        return;
    }
    const cur = gen.cur;
    genArmed.add(cur);
    genWatch(genApi?.promptManager);
}

function genWatch(pm) {
    if (!pm || genWatched.has(pm) || typeof pm.setMessages !== 'function') return;
    genWatched.add(pm);
    const set = pm.setMessages;
    pm.setMessages = function (messages) {
        try {
            const cur = gen.cur;
            if (cur && !cur.parts && genArmed.has(cur) && !genTruth.has(cur)) {
                const list = genFlat(messages?.collection || []);
                if (list.length) genTruth.set(cur, list);
            }
        } catch { }
        return Reflect.apply(set, this, arguments);
    };
}

function genFlat(items, parent = '') {
    return items.flatMap(x => Array.isArray(x?.collection) ? genFlat(x.collection, x.identifier || parent) : x?.content == null ? [] : [{
        id: String(x.identifier || ''),
        parent,
        role: String(x.role || ''),
        text: lf(genText(x.content)),
        tokens: Number(x.tokens) || 0,
        pieces: Array.isArray(x.pieces) ? x.pieces.map(q => ({ type: q.type, id: String(q.identifier || ''), text: typeof q.text === 'string' ? lf(q.text) : null })) : null,
    }]).filter(x => x.text.trim());
}

function genStart(type, _opts, dryRun) {
    if (dryRun) return;
    gen.quiet = type === 'quiet';
    if (gen.quiet) return;
    fmtEngineLoad();
    if (!genApi) import('/scripts/openai.js').then(m => { genApi = m; }).catch(() => {});
    gen.cur = { id: pzUid(), main: true, ver: GEN_VER, at: Date.now(), type: String(type || 'normal'), chat: favChatId(), chatOwner: currentChatOwner(), chatLabel: favChatLabel(), wi: [], ext: [], parts: null, mesid: null };
    genSnapExt(gen.cur);
    const last = ctx().chat?.at(-1);
    if (last) genLastBefore.set(gen.cur, { last, text: last.mes, date: last.send_date, swipe: last.swipe_id });
}


function genKeyMatch(text, key, e) {
    const re = /^\/(.+)\/([a-z]*)$/s.exec(key);
    if (re) {
        try {
            const m = new RegExp(re[1], re[2].replace('g', '')).exec(text);
            if (m) return m[0];
            return null;
        } catch {
            return null;
        }
    }
    const exact = e?.caseSensitive ?? $('#world_info_case_sensitive').prop('checked');
    const hay = exact ? text : text.toLowerCase();
    const needle = exact ? key : key.toLowerCase();
    const whole = e?.matchWholeWords ?? $('#world_info_match_whole_words').prop('checked');
    const found = whole && !/\s/.test(needle)
        ? new RegExp(`(?:^|\\W)(${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?:$|\\W)`).test(hay)
        : hay.includes(needle);
    return found ? key : null;
}

function genWiChat(depth, cache) {
    if (depth <= 0) return [];
    if (cache.has(depth)) return cache.get(depth);
    const c = ctx();
    const names = $('#world_info_include_names').prop('checked') !== false;
    const chat = (c.chat || []).map((m, i) => ({ m, i })).filter(x => !x.m.is_system);
    if (gen.cur?.type === 'swipe' && chat.length && !chat[chat.length - 1].m.is_user) chat.pop();
    const sent = (m, back) => {
        try {
            const out = fmtEngine?.getRegexedString?.(m.mes || '', m.is_user ? 1 : 2, { isPrompt: true, depth: back });
            if (typeof out === 'string') return out;
        } catch { }
        return m.mes || '';
    };
    const out = chat.slice(-depth).reverse().map(({ m, i }, back) => ({ where: `第 ${i} 楼（${m.name || (m.is_user ? '用户' : '角色')}）`, text: `${names && m.name ? `${m.name}: ` : ''}${sent(m, back)}` }));
    cache.set(depth, out);
    return out;
}

function genWiSources(e, list, cache) {
    const c = ctx();
    const out = [...genWiChat(Number(e?.scanDepth ?? $('#world_info_depth').val() ?? 2), cache)];
    const d = currentChar()?.data || {};
    for (const [flag, where, text] of [
        ['matchPersonaDescription', '用户人设', c.powerUserSettings?.persona_description],
        ['matchCharacterDescription', '角色描述', d.description],
        ['matchCharacterPersonality', '角色性格', d.personality],
        ['matchCharacterDepthPrompt', '角色深度提示', d.extensions?.depth_prompt?.prompt],
        ['matchScenario', '场景', d.scenario],
        ['matchCreatorNotes', '创作者注释', d.creator_notes],
    ]) {
        if (e?.[flag] && text) out.push({ where, text: String(text) });
    }
    for (const [id, x] of Object.entries(c.extensionPrompts || {})) {
        if (x?.scan && typeof x.value === 'string' && x.value.trim()) out.push({ where: `注入「${genExtInfo(id).name}」`, text: x.value });
    }
    if (!e?.excludeRecursion && $('#world_info_recursive').prop('checked') !== false) {
        for (const o of list) {
            if (o !== e && !o?.preventRecursion && o?.content) out.push({ where: `条目「${o.comment || o.uid}」的正文`, text: String(o.content) });
        }
    }
    return out;
}

function genWiHit(e, list, cache = new Map()) {
    if (e?.constant) return '蓝灯常驻';
    const sources = genWiSources(e, list, cache);
    const sub = k => genSub(k).trim();
    const find = keys => {
        for (const src of sources) {
            for (const raw of keys || []) {
                const key = sub(raw);
                const got = key && genKeyMatch(src.text, key, e);
                if (got) return { key, got, src };
            }
        }
        return null;
    };
    const hit = find(e?.key);
    if (!hit) return e?.vectorized ? '向量匹配' : '没在楼层和设定里找到关键词（可能是黏性延续，或者插件强行开的）';
    const second = e?.selective && e?.keysecondary?.length ? find(e.keysecondary) : null;
    return `关键词「${hit.key}」← ${hit.src.where}：${wfindSnip(hit.src.text, hit.got.toLowerCase())}${second ? `；次要词「${second.key}」← ${second.src.where}` : ''}`;
}

function genWi(list) {
    if (!Array.isArray(list) || !gen.cur || gen.cur.parts || genArmed.has(gen.cur)) return;
    const cache = new Map();
    gen.cur.wi = list.map(e => ({
        world: String(e?.world ?? ''),
        uid: e?.uid,
        name: String(e?.comment || ''),
        keys: Array.isArray(e?.key) ? e.key.map(String).filter(Boolean) : [],
        constant: !!e?.constant,
        vec: !!e?.vectorized,
        pos: Number(e?.position),
        depth: e?.depth,
        order: e?.order,
        content: String(e?.content ?? ''),
        hit: genWiHit(e, list, cache),
    }));
}

function genSource(src) {
    return ({ '扩展': '插件注入', '聊天': '聊天记录', '其他': '来源不明' })[src] || src || '来源不明';
}

const genArmed = new WeakSet();
const genWatched = new WeakSet();
const genTruth = new WeakMap();
const genDrafts = new WeakMap();
const genReady = new WeakMap();
const genWrites = new WeakMap();

async function genParts(msgs, cur, replay = false) {
    const c = ctx();
    if (!replay) genSnapExt(cur);
    let pm;
    try { pm = (await import('/scripts/openai.js')).promptManager; } catch { }
    const prompts = pm?.serviceSettings?.prompts || [];
    const presets = new Map(prompts.map(p => [p.identifier, p.name]));
    const truth = genTruth.get(cur) || (replay || pm?.serviceSettings?.squash_system_messages ? null : genFlat(pm?.messages?.collection || []));
    const history = { id: 'chatHistory', name: '聊天记录', src: '聊天记录' };
    const unknown = genTruth.has(cur)
        ? { id: 'dynamic_inject', name: '酒馆拼好之后才加进来的', src: '插件注入' }
        : { id: '', name: '未归类注入 / 发送内容', src: '来源不明' };

    const exact = new Map();
    const candidates = [];
    const seen = new Set();
    const add = (raw, info, { priority = 0, tokens = 0, whole = true } = {}) => {
        const text = lf(raw).trim();
        if (text.length < 2) return;
        if (whole) {
            const old = exact.get(text);
            if (!old || old.priority < priority) exact.set(text, { info, priority, tokens });
        }
        const sig = `${info.id}|${text}`;
        if (seen.has(sig)) return;
        seen.add(sig);
        candidates.push({ text, info, tokens, priority });
    };

    const wiCands = [];
    for (const entry of cur?.wi || []) {
        if (!entry.content?.trim()) continue;
        const info = { id: `wi:${entry.world}:${entry.uid}`, name: [entry.world, entry.name || `条目 ${entry.uid ?? ''}`].filter(Boolean).join(' · '), src: '世界书' };
        const text = lf(genSub(entry.content)).trim();
        add(text, info, { priority: 8 });
        wiCands.push({ text, info, priority: 8 });
    }
    const wiLines = genLineIndex(wiCands);
    const holdsWi = info => (info.src === '世界书' && !info.id.startsWith('wi:')) || ['2_floating_prompt', 'authorsNote'].includes(info.id);
    const addAround = (raw, info, opt) => {
        if (!wiCands.length || !holdsWi(info)) return add(raw, info, opt);
        for (const x of genSplit(lf(raw), wiCands, new Set())) {
            if (x.item) continue;
            for (const y of genByLine(x.text, wiLines, info)) add(y.text, y.info, { ...opt, tokens: 0 });
        }
    };

    const ext = new Map();
    for (const x of cur?.ext || []) {
        const info = { id: x.id, name: x.name, src: x.src };
        ext.set(x.id, info);
        ext.set(x.id.replace(/\W/g, '_'), info);
        addAround(x.value, info, { priority: 5 });
    }
    const identify = (id, type) => {
        if (type === 'chat') return history;
        if (type === 'extensionPrompt') return ext.get(id) || genExtInfo(id);
        if (ext.has(id)) return ext.get(id);
        if (GEN_SRC[id]) return { id, name: (GEN_SRC[id] === '预设' && presets.get(id)) || GEN_NAMES[id] || id, src: genSource(GEN_SRC[id]) };
        if (presets.has(id)) return { id, name: presets.get(id) || id, src: '预设' };
        return null;
    };

    for (const m of c.chat || []) {
        if (typeof m?.mes === 'string' && !m.is_system) add(m.mes, history, { priority: 1 });
    }
    const ch = currentChar();
    for (const [id, val] of [
        ['charDescription', ch?.data?.description ?? ch?.description],
        ['charPersonality', ch?.data?.personality ?? ch?.personality],
        ['scenario', ch?.data?.scenario ?? ch?.scenario],
        ['dialogueExamples', ch?.data?.mes_example ?? ch?.mes_example],
        ['system_prompt', ch?.data?.system_prompt],
        ['post_history_instructions', ch?.data?.post_history_instructions],
    ]) {
        if (typeof val === 'string') add(genSub(val), { id, name: GEN_NAMES[id] || (id === 'system_prompt' ? '角色系统提示词' : '角色后置指令'), src: '角色卡' }, { priority: 2 });
    }
    const persona = c.powerUserSettings?.persona_description;
    if (typeof persona === 'string') add(genSub(persona), { id: 'personaDescription', name: '用户人设', src: '人设' }, { priority: 2 });

    for (const x of truth || []) {
        const inChat = x.parent === 'chatHistory' || /^(?:chatHistory|agentHistory)-/.test(x.id);
        if (x.pieces?.length > 1) {
            for (const q of x.pieces) {
                const info = identify(q.id, q.type);
                if (info && q.text) addAround(genSub(q.text), info, { priority: 9 });
            }
            continue;
        }
        const q = x.pieces?.[0];
        const info = (q && identify(q.id, q.type)) || identify(x.id) || identify(x.parent);
        if (!info || (inChat && info === history && q?.type !== 'chat') || (inChat && !q)) {
            if (inChat && !exact.has(x.text.trim())) add(x.text, history, { priority: 0.5 });
            continue;
        }
        addAround(x.text, info, { priority: 10, tokens: x.tokens });
    }
    const blind = !truth?.length;
    const joined = !blind && truth.some(x => x.parent === 'chatHistory' && !x.pieces);
    if (blind || joined) {
        const on = new Set((pm?.serviceSettings?.prompt_order || []).flatMap(o => (o.order || []).filter(x => x.enabled).map(x => x.identifier)));
        for (const x of prompts) {
            if (x?.marker || typeof x?.content !== 'string') continue;
            if (joined && !(on.has(x.identifier) && Number(x.injection_position) === 1)) continue;
            add(genSub(x.content), { id: x.identifier, name: x.name || x.identifier, src: '预设' }, { priority: on.has(x.identifier) ? 3 : 0 });
        }
    }

    const lines = genLineIndex(candidates);
    const parts = [];
    const pushPart = (info, role, text, tokens = 0) => {
        if (!text.trim()) return;
        if (!parts.length || parts.at(-1).id !== info.id || parts.at(-1).name !== info.name) parts.push({ ...info, msgs: [] });
        parts.at(-1).msgs.push({ role, text, tokens });
    };
    const used = new Set();
    for (const m of msgs) {
        const role = String(m?.role || '');
        const text = lf(genText(m?.content));
        if (!text.trim()) continue;
        const hit = exact.get(text.trim());
        if (hit && hit.priority > 0.5) {
            pushPart(hit.info, role, text, hit.tokens);
            continue;
        }
        for (const x of genSplit(text, candidates.filter(y => y.priority > 0.5), used)) {
            if (x.item) {
                pushPart(x.item.info, role, x.text, x.item.tokens);
                continue;
            }
            for (const y of genByLine(x.text, lines, hit ? hit.info : unknown)) pushPart(y.info, role, y.text);
        }
    }
    return parts;
}

const GEN_MIN_PIECE = 12;

const genLineKey = line => line
    .replace(/\{\{(?:set|add)(?:global)?var::[^:{}]*::/gi, '')
    .replace(/\{\{\/\/[^{}]*\}\}|\{\{(?:trim|noop|newline)\}\}/gi, '')
    .replace(/[\s*#_`~>|\\-]+/g, '')
    .replace(/\}\}$/, '')
    .toLowerCase();

function genLineIndex(candidates) {
    const lines = new Map();
    for (const { text, info, priority } of [...candidates].sort((a, b) => (b.priority || 0) - (a.priority || 0))) {
        const at = `${info.id}|${info.name}`;
        for (const line of text.split('\n')) {
            const k = genLineKey(line);
            if (k.length < 2) continue;
            if (priority < 1 && lines.has(k)) continue;
            if (!lines.has(k)) lines.set(k, new Map());
            const old = lines.get(k).get(at);
            if (!old || old.weight < 1 + priority / 5) lines.get(k).set(at, { info, weight: 1 + priority / 5 });
        }
    }
    return { lines, grams: null };
}

function* genGrams(k) {
    for (let i = 0; i + 8 <= k.length; i++) {
        if ((k.charCodeAt(i) + k.charCodeAt(i + 3) * 7 + k.charCodeAt(i + 7) * 13) % 3 === 0) yield k.slice(i, i + 8);
    }
}

function genGuess(k, index) {
    if (k.length < 12) return null;
    if (!index.grams) {
        index.grams = new Map();
        for (const [line, owners] of index.lines) {
            if (line.length < 8) continue;
            const [at, x] = [...owners].sort((a, b) => b[1].weight - a[1].weight)[0];
            for (const g of genGrams(line)) if (!index.grams.has(g)) index.grams.set(g, [at, x]);
        }
    }
    const votes = new Map();
    let all = 0;
    for (const g of genGrams(k)) {
        all++;
        const hit = index.grams.get(g);
        if (!hit) continue;
        const old = votes.get(hit[0]) || { x: hit[1], n: 0 };
        old.n++;
        votes.set(hit[0], old);
    }
    const [at, best] = [...votes].sort((a, b) => b[1].n - a[1].n)[0] || [];
    return best && best.n >= Math.max(2, all * 0.4) ? new Map([[at, best.x]]) : null;
}

function genByLine(text, index, fallback) {
    const rows = text.split('\n').map(line => {
        const k = genLineKey(line);
        return { line, k, found: index.lines.get(k) || genGuess(k, index), at: '' };
    });
    const score = new Map();
    for (const { k, found } of rows) {
        for (const [at, x] of found || []) {
            const old = score.get(at) || { info: x.info, n: 0 };
            old.n += k.length * x.weight / found.size;
            score.set(at, old);
        }
    }
    const least = Math.min(6, rows.reduce((n, x) => n + x.k.length, 0) * 0.8);
    for (const [at, x] of score) if (x.n < least) score.delete(at);
    for (const row of rows) {
        row.own = [...(row.found?.keys() || [])].filter(at => score.has(at));
        if (row.own.length === 1) row.at = row.own[0];
    }
    const near = (i, step) => {
        for (let j = i + step; rows[j]; j += step) {
            if (rows[j].at) return rows[j].at;
            if (rows[j].k && !rows[j].own.length) return '';
        }
        return '';
    };
    rows.forEach((row, i) => {
        if (row.at || !row.own.length) return;
        const sides = /^\s*<[^/!][^<>]*>\s*$/.test(row.line) ? [near(i, 1), near(i, -1)] : [near(i, -1), near(i, 1)];
        row.at = sides.find(at => row.own.includes(at)) || row.own.sort((x, y) => score.get(y).n - score.get(x).n)[0];
    });
    for (let i = 0; i < rows.length; i++) {
        if (rows[i].at) continue;
        let j = i;
        while (j < rows.length && !rows[j].at) j++;
        const before = rows[i - 1]?.at || '';
        const after = rows[j]?.at || '';
        const size = rows.slice(i, j).reduce((n, x) => n + x.k.length, 0);
        const fill = before && before === after && size <= 120 ? before : size <= 8 || rows.slice(i, j).every(x => !x.k || /^\s*<[^<>]*>\s*$/.test(x.line)) ? before || after : '';
        for (let n = i; n < j; n++) rows[n].at = fill;
        i = j - 1;
    }
    const out = [];
    let last = null;
    for (const { line, at } of rows) {
        if (last === null || at !== last) out.push({ info: at ? score.get(at).info : fallback, lines: [] });
        out.at(-1).lines.push(line);
        last = at;
    }
    return out.map(x => ({ info: x.info, text: x.lines.join('\n') })).filter(x => x.text.trim());
}

function genSplit(text, candidates, used) {
    const hits = [];
    for (const item of candidates) {
        if (used.has(item) || item.text.length < GEN_MIN_PIECE) continue;
        for (let at = text.indexOf(item.text), n = 0; at >= 0 && n < 4; at = text.indexOf(item.text, at + 1), n++) {
            hits.push({ at, end: at + item.text.length, item });
        }
    }
    hits.sort((a, b) => (b.end - b.at) - (a.end - a.at) || b.item.priority - a.item.priority || a.at - b.at);
    const taken = [];
    for (const h of hits) {
        if (used.has(h.item) || taken.some(t => h.at < t.end && t.at < h.end)) continue;
        taken.push(h);
        used.add(h.item);
    }
    taken.sort((a, b) => a.at - b.at);
    const out = [];
    let pos = 0;
    for (const h of taken) {
        if (h.at > pos) out.push({ text: text.slice(pos, h.at) });
        out.push({ text: h.item.text, item: h.item });
        pos = h.end;
    }
    if (pos < text.length) out.push({ text: text.slice(pos) });
    return out;
}

function genPromptOf(data) {
    if (!data) return null;
    const rawMsgs = data?.messages ?? data?.prompt?.messages ?? data?.contents ?? data?.prompt ?? data;
    if (typeof rawMsgs === 'string') return rawMsgs.trim() ? rawMsgs : null;
    if (Array.isArray(rawMsgs)) {
        const norm = rawMsgs
            .filter(m => m && (m.content != null || m.parts != null))
            .map(m => ({ role: String(m.role || 'user'), content: m.content ?? m.parts }));
        if (norm.length) {
            const sys = data?.system ?? data?.systemInstruction ?? data?.system_instruction;
            const sysText = genText(sys);
            if (sysText.trim() && !norm.some(m => m.role === 'system' && genText(m.content) === sysText)) {
                return [{ role: 'system', content: sysText }, ...norm];
            }
            return norm;
        }
    }
    return null;
}

function genData(data, dryRun) {
    const cur = gen.cur;
    if (dryRun || !cur || cur.parts || !genArmed.has(cur)) return;
    genSnapExt(cur);
    const prompt = genPromptOf(data);
    if (prompt) genDrafts.set(cur, structuredClone(prompt));
}

function genChatRequest(data) {
    const cur = gen.cur;
    if (!cur || cur.parts || !genArmed.has(cur) || data?.type === 'quiet' || cur.chat !== favChatId()) return;
    genSnapExt(cur);
    const prompt = genPromptOf(data);
    if (Array.isArray(prompt)) genReady.set(cur, structuredClone(prompt));
}

function genPromptReady(data) {
    const cur = gen.cur;
    if (!cur || cur.parts || data?.dryRun || !genArmed.has(cur) || cur.chat !== favChatId()) return;
    genSnapExt(cur);
    const prompt = genPromptOf(data?.chat ?? data);
    if (Array.isArray(prompt)) {
        if (!genReady.has(cur)) genDrafts.set(cur, structuredClone(prompt));
    }
}

function genRequestPrompt(input, init) {
    if (String(init?.method || input?.method || 'GET').toUpperCase() !== 'POST' || typeof init?.body !== 'string') return null;
    const url = new URL(input?.url ?? input, location.href);
    if (url.origin !== location.origin ||
        !/\/api\/(?:backends\/(?:chat-completions|text-completions)|openai|anthropic|google|kobold|novelai)\/generate\/?$/.test(url.pathname)) return null;
    return genPromptOf(JSON.parse(init.body));
}

function bindGenRequestCapture() {
    const fetch = window.fetch;
    if (typeof fetch !== 'function') return;
    window.fetch = function (input, init) {
        try {
            const prompt = genRequestPrompt(input, init);
            if (prompt) {
                const cur = gen.cur;
                const chatApi = /chat-completions/.test(String(input?.url ?? input));
                const own = cur && !genWrites.has(cur) && genArmed.has(cur) && cur.chat === favChatId() && (!chatApi || genReady.has(cur));
                if (own) {
                    genWrites.set(cur, genRecordPrompt(cur, prompt).catch(error => {
                        console.warn('[重生成拼接] 请求正文记录失败', error);
                    }));
                }
            }
        } catch { }
        return Reflect.apply(fetch, this, arguments);
    };
}

async function genRecordPrompt(cur, prompt) {
    const captured = structuredClone(prompt);
    if (Array.isArray(captured)) {
        cur.rawMsgs = captured.map(m => ({ role: String(m?.role || ''), text: genText(m?.content) }));
        try {
            cur.parts = await genParts(captured, cur);
        } catch (error) {
            console.warn('[重生成拼接] 提示词来源识别失败', error);
            cur.parts = [{ id: '', name: '发送的消息', src: '来源不明', msgs: cur.rawMsgs.map(m => ({ ...m, tokens: 0 })) }];
        }
    } else {
        cur.rawMsgs = [{ role: '', text: String(captured) }];
        cur.parts = [{ id: '', name: '整个提示词', src: '其他', msgs: [{ role: '', text: captured, tokens: 0 }] }];
    }
    genDrafts.delete(cur);
    if (!gen.list.includes(cur)) gen.list.unshift(cur);
    if (gen.list.length > GEN_KEEP) gen.list.length = GEN_KEEP;
    await genKeep(cur);
    genRefresh();
    genCount(cur).then(async ok => {
        if (!ok || !gen.list.includes(cur)) return;
        await genKeep(cur);
        genRefresh();
    });
}

async function genCount(cur) {
    const c = ctx();
    const count = typeof c.getTokenCountAsync === 'function' ? t => c.getTokenCountAsync(t) : typeof c.getTokenCount === 'function' ? async t => c.getTokenCount(t) : null;
    if (!count || !cur?.parts) return false;
    const cache = new Map();
    const of = async text => {
        if (!cache.has(text)) {
            let n = 0;
            try { n = Number(await count(text)) || 0; } catch { }
            cache.set(text, n);
        }
        return cache.get(text);
    };
    for (const p of cur.parts) for (const m of p.msgs) if (typeof m.text === 'string' && m.text) m.tokens = await of(m.text);
    for (const e of cur.wi || []) if (e?.content) e.tokens = await of(e.content);
    let total = 0;
    for (const m of cur.rawMsgs || []) if (m.text) total += await of(m.text);
    cur.tokTotal = total || null;
    cur.counted = true;
    return true;
}

async function genEnd() {
    const cur = gen.cur;
    if (!cur) return;
    if (!cur.parts && !genWrites.has(cur) && !genReady.has(cur) && !genDrafts.has(cur) && $('#mes_stop').is(':visible')) return;
    await genWrites.get(cur);
    const ready = genReady.get(cur);
    const draft = genDrafts.get(cur);
    genReady.delete(cur);
    genDrafts.delete(cur);
    if (!cur.parts && (ready || draft)) {
        cur.captureStage = ready ? 'ready' : 'assembled';
        await genRecordPrompt(cur, ready || draft);
    }
    if (!gen.list.includes(cur) || cur.type === 'impersonate' || cur.type === 'quiet' || cur.chat !== favChatId()) return;
    const chat = ctx().chat;
    const i = chat.length - 1;
    const latest = chat[i];
    if (!latest || latest.is_user) return;
    const before = genLastBefore.get(cur);
    if (before?.last === latest && before.text === latest.mes && before.date === latest.send_date && before.swipe === latest.swipe_id) return;
    if (gen.cur === cur) gen.cur = null;
    cur.mesid = i;
    cur.date = String(chat[i].send_date ?? '');
    if (cur.parts.length === 1 && cur.parts[0].name === '整个提示词') {
        try {
            const set = (await import('/script.js')).itemizedPrompts?.find(x => Number(x.mesId) === i);
            const extra = set ? GEN_TC.filter(([k]) => String(set[k] ?? '').trim()).map(([k, name, src]) => ({ id: k, name, src, msgs: [{ role: '', text: String(set[k]), tokens: 0 }] })) : [];
            if (extra.length) cur.parts = [...extra, ...cur.parts];
        } catch { }
    }
    await genKeep(cur);
    genRefresh();
}

function genRefresh() {
    if (state.target?.kind === 'gen' && $('#rs_overlay').length) genRender();
}

const genTime = t => new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const genTok = ms => ms.reduce((sum, m) => sum + (Number(m.tokens) || 0), 0);
const genLen = ms => ms.reduce((a, m) => a + (m.text?.length ?? m.len ?? 0), 0);
const genSize = (ms, total) => total ? `约 ${total} token` : genTok(ms) ? `约 ${genTok(ms)} token` : `${genLen(ms)} 字`;

function genWiTag(e) {
    const tags = [];
    tags.push(e.constant ? '常驻' : e.vec ? '向量' : '关键词');
    const pos = GEN_WI_POS[e.pos];
    tags.push(pos || '插入位置未记录');
    if (Number(e.pos) === 4 && e.depth != null) tags.push(`深度 ${e.depth}`);
    return tags.map(t => `<span class="rs_pz_cat_tag">${escapeHtml(t)}</span>`).join('');
}

const GEN_STATS_TOP = 10;
const GEN_SOURCE_ORDER = ['世界书', '预设', '插件注入', '聊天记录', '人设', '角色卡', '酒馆内置', '来源不明'];

function genWorldEntryMatches(record) {
    const normalize = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
    const bodies = record.wi.map(entry => normalize(entry.content));
    const counts = new Map();
    for (const body of bodies) counts.set(body, (counts.get(body) || 0) + 1);
    const raw = (record.rawMsgs || []).map(message => normalize(message.text));
    const partById = new Map();
    record.parts.forEach((part, index) => {
        if (genSource(part.src) !== '世界书' || !part.id?.startsWith('wi:')) return;
        const messages = part.msgs.filter(message => typeof message.text === 'string' && message.text.trim());
        if (!messages.length) return;
        if (!partById.has(part.id)) partById.set(part.id, []);
        partById.get(part.id).push({ index, text: messages.map(message => message.text).join('\n\n') });
    });
    return record.wi.map((entry, index) => {
        const parts = entry.uid != null && partById.get(`wi:${entry.world}:${entry.uid}`);
        if (parts) return { parts, matchingText: false };
        const body = bodies[index];
        if (body.length < 24 || counts.get(body) !== 1) return { parts: [], matchingText: false };
        let hits = 0;
        for (const message of raw) {
            const at = message.indexOf(body);
            if (at < 0) continue;
            hits += message.indexOf(body, at + 1) < 0 ? 1 : 2;
            if (hits > 1) break;
        }
        return { parts: [], matchingText: hits === 1 };
    });
}

function genGroupHtml(r) {
    const groups = new Map(GEN_SOURCE_ORDER.map(src => [src, []]));
    const query = gen.keyword.trim().toLowerCase();
    const match = value => typeof value === 'string' && value.toLowerCase().includes(query);
    const matches = genWorldEntryMatches(r);
    const assigned = new Set(matches.flatMap(match => match.parts.map(part => part.index)));
    const books = new Map();
    r.wi.forEach((entry, index) => {
        const name = entry.world || '未识别世界书';
        const found = matches[index];
        const fields = [name, '世界书', entry.name, entry.content, entry.hit, ...(entry.keys || []), ...found.parts.map(part => part.text)];
        if (query && !fields.some(match)) return;
        if (!books.has(name)) books.set(name, []);
        books.get(name).push([entry, index, found]);
    });
    r.parts.forEach((p, i) => {
        const src = genSource(p.src);
        if (src === '世界书' && (assigned.has(i) || (r.wi.length && !p.msgs.some(m => typeof m.text === 'string')))) return;
        if (query && !match(src) && !match(p.name) && !p.msgs.some(m => match(m.text)) && !match((src === '预设' ? gen.presetPreview?.get(p.id)?.content : undefined))) return;
        if (!groups.has(src)) groups.set(src, []);
        groups.get(src).push([i, p]);
    });
    const sections = [];
    for (const [src, parts] of groups) {
        const isWorld = src === '世界书';
        if (!parts.length && (!isWorld || !books.size)) continue;
        const open = query ? !gen.searchClosed.has(src) : gen.groups.has(src);
        let rows = '';
        if (open && isWorld) {
            for (const [book, entries] of books) {
                rows += `<div class="rs_fav_note">${escapeHtml(book)}</div>`;
                rows += entries.map(([entry, index, found]) => {
                    const id = `${r.id}:w${index}`;
                    const text = found.parts.length ? found.parts.map(part => part.text).join('\n\n') : entry.content;
                    const tok = wiTok(entry, found);
                    const status = (tok ? `约 ${tok} token · ` : '') + (found.parts.length ? '已对应发送原文' : found.matchingText ? '发送中找到相同正文' : '未定位发送原文');
                    const inner = gen.exp.has(id) ? `<pre class="rs_fav_raw">${escapeHtml(text)}</pre>` : '';
                    return `<div class="rs_pz_row rs_gen_item" data-k="${id}"><div class="rs_pz_main"><div class="rs_pz_name">${escapeHtml(entry.name || ('条目 ' + (entry.uid ?? index + 1)))} ${genWiTag(entry)}</div><div class="rs_pz_pv">${status}</div>${entry.hit ? `<div class="rs_pz_pv rs_gen_hit">触发：${escapeHtml(entry.hit)}</div>` : ''}${expanded(id, inner)}</div></div>`;
                }).join('');
            }
            if (parts.length && books.size) rows += '<div class="rs_fav_note">未对应到具体条目的发送片段</div>';
        }
        if (open && src === '插件注入') {
            const plugs = new Map();
            for (const x of parts) {
                const plug = x[1].plug || (GEN_EXT_NAMES[x[1].id] ? '酒馆自带' : '没认出是哪个插件');
                if (!plugs.has(plug)) plugs.set(plug, []);
                plugs.get(plug).push(x);
            }
            for (const [plug, list] of plugs) {
                const tok = list.reduce((sum, [, p]) => sum + genTok(p.msgs), 0);
                rows += `<div class="rs_fav_note">${escapeHtml(plug)}${tok ? ` · 约 ${tok} token` : ''}</div>${list.map(([i, p]) => renderPart(src, i, p)).join('')}`;
            }
        } else if (open) rows += parts.map(([i, p]) => renderPart(src, i, p)).join('');
        const total = [...books.values()].reduce((sum, entries) => sum + entries.length, 0);
        const count = isWorld && total ? `${total} 条` : `${parts.length} 段`;
        const tokens = parts.reduce((sum, [, p]) => sum + genTok(p.msgs), 0)
            + (isWorld ? [...books.values()].flat().reduce((sum, [entry, , found]) => sum + wiTok(entry, found), 0) : 0);
        sections.push(`<section><button type="button" class="rs_pz_row rs_gen_group" aria-expanded="${open}" data-source="${escapeHtml(src)}"><span aria-hidden="true" class="fa-solid fa-chevron-${open ? 'down' : 'right'}"></span> <strong>${escapeHtml(src)}</strong> · ${count}${tokens ? ` · 约 ${tokens} token` : ''}</button>${rows}</section>`);
    }
    return sections.join('') || '<div class="rs_empty">没有匹配的提示词</div>';

    function wiTok(entry, found) {
        return found.parts.length ? found.parts.reduce((sum, part) => sum + genTok(r.parts[part.index]?.msgs || []), 0) : Number(entry.tokens) || 0;
    }

    function renderPart(src, i, p) {
        const k = `${r.id}:p${i}`;
        const roles = [...new Set(p.msgs.map(m => m.role).filter(Boolean))].join('/');
        const preview = (src === '预设' ? gen.presetPreview?.get(p.id)?.content : undefined);
        const inner = !gen.exp.has(k) ? '' : !p.msgs.some(m => typeof m.text === 'string') ? (typeof preview === 'string'
            ? `<div class="rs_fav_note">当前预设对照</div><pre class="rs_fav_raw">${escapeHtml(preview)}</pre>`
            : '<div class="rs_fav_note">没有保存这段正文</div>') : p.msgs.filter(m => typeof m.text === 'string').map(m => `${m.role && p.msgs.length > 1 ? `<div class="rs_gen_role">${escapeHtml(m.role)}</div>` : ''}<pre class="rs_fav_raw">${escapeHtml(m.text)}</pre>`).join('');
        return `<div class="rs_pz_row rs_gen_item" data-k="${k}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(p.sub || p.name)}</span>${roles ? `<span class="rs_pz_cat_tag">${escapeHtml(roles)}</span>` : ''}</div><div class="rs_pz_pv">${p.msgs.length > 1 ? `${p.msgs.length} 条 · ` : ''}${genSize(p.msgs)}</div>${expanded(k, inner)}</div></div>`;
    }

    function expanded(k, html) {
        return gen.exp.has(k) ? `<div class="rs_gen_body">${html}</div>` : '';
    }
}

function genOrderedHtml(record) {
    const whole = record.parts.find(part => part.name === '整个提示词' && part.msgs.some(m => typeof m.text === 'string'));
    const parts = whole ? [{ part: whole, index: 0 }] : record.parts.map((part, index) => ({ part, index }));
    const query = gen.keyword.toLowerCase().trim();
    const rows = parts.flatMap(({ part, index }) => part.msgs.filter(m => typeof m.text === 'string').map(m => {
        if (query && ![part.name, genSource(part.src), m.role, m.text].some(x => String(x ?? '').toLowerCase().includes(query))) return '';
        return `<section class="rs_gen_order_item"><header><b>${index + 1} · ${escapeHtml(part.name)}</b>
            <span>${escapeHtml([genSource(part.src), m.role].filter(Boolean).join(' · '))}</span></header>
            <pre class="rs_fav_raw">${escapeHtml(m.text)}</pre></section>`;
    }));
    return rows.filter(Boolean).join('') || '<div class="rs_empty">没有匹配的正文</div>';
}

function genRawHtml(record) {
    const list = Array.isArray(record.rawMsgs) && record.rawMsgs.length
        ? record.rawMsgs
        : record.parts.flatMap(p => p.msgs.filter(m => typeof m.text === 'string').map(m => ({ role: m.role, text: m.text })));
    const query = gen.keyword.toLowerCase().trim();
    const rows = list.map((m, idx) => {
        if (query && ![m.role, m.text].some(x => String(x ?? '').toLowerCase().includes(query))) return '';
        return `<section class="rs_gen_order_item"><header><b>#${idx + 1} · ${escapeHtml(m.role || 'raw')}</b><span>${m.text.length} 字</span></header><pre class="rs_fav_raw">${escapeHtml(m.text)}</pre></section>`;
    });
    return rows.filter(Boolean).join('') || '<div class="rs_empty">没有匹配的原始消息</div>';
}

function genStatsHtml(r) {
    const tokMode = r.parts.some(p => genTok(p.msgs)) || r.wi.some(e => Number(e.tokens));
    const size = ms => tokMode ? genTok(ms) : genLen(ms);
    const unit = tokMode ? 'token' : '字';
    const matches = genWorldEntryMatches(r);
    const assigned = new Set(matches.flatMap(m => m.parts.map(x => x.index)));
    const items = [];
    r.wi.forEach((e, i) => {
        const f = matches[i];
        const n = f.parts.length ? f.parts.reduce((sum, x) => sum + size(r.parts[x.index]?.msgs || []), 0) : tokMode ? Number(e.tokens) || 0 : e.content?.length || 0;
        if (n) items.push({ src: '世界书', name: e.name || `条目 ${e.uid ?? i + 1}`, sub: e.world || '', n, k: `${r.id}:w${i}` });
    });
    r.parts.forEach((p, i) => {
        const src = genSource(p.src);
        if (src === '世界书' && (assigned.has(i) || (r.wi.length && !p.msgs.some(m => typeof m.text === 'string')))) return;
        const n = size(p.msgs);
        if (n) items.push({ src, name: p.name, sub: p.msgs.length > 1 ? `${p.msgs.length} 条` : '', n, k: `${r.id}:p${i}` });
    });
    const total = items.reduce((sum, x) => sum + x.n, 0);
    if (!total) return `<div class="rs_empty">${r.counted || r.lite ? '这条记录没有可统计的内容' : '还在数 token，等一下再看'}</div>`;
    const by = new Map();
    items.forEach(x => {
        const g = by.get(x.src) || { src: x.src, n: 0, c: 0 };
        g.n += x.n;
        g.c++;
        by.set(x.src, g);
    });
    const pct = n => Math.round((n / total) * 1000) / 10;
    const bar = (n, max) => `<div class="rs_gen_bar"><i style="width:${Math.max(1, (n / max) * 100)}%"></i></div>`;
    const srcs = [...by.values()].sort((a, b) => b.n - a.n);
    const top = items.sort((a, b) => b.n - a.n).slice(0, GEN_STATS_TOP);
    const other = r.tokTotal && tokMode && r.tokTotal > total ? `<div class="rs_fav_note">整次请求约 ${r.tokTotal} token，比各项加起来多的 ${r.tokTotal - total} 是消息格式等开销。</div>` : '';
    return `<div class="rs_gen_stats">
  <div class="rs_gen_st_h">按来源 · 共约 ${total} ${unit}</div>
  ${srcs.map(g => `<div class="rs_gen_st_row" data-src="${escapeHtml(g.src)}"><div class="rs_gen_st_top"><b>${escapeHtml(g.src)}</b><span>${g.c} 项</span><em>${g.n} · ${pct(g.n)}%</em></div>${bar(g.n, srcs[0].n)}</div>`).join('')}
  ${other}
  <div class="rs_gen_st_h">最大的 ${top.length} 项</div>
  ${top.map(x => `<div class="rs_gen_st_row" data-src="${escapeHtml(x.src)}" data-k="${escapeHtml(x.k)}"><div class="rs_gen_st_top"><b>${escapeHtml(x.name)}</b><span>${escapeHtml([x.src, x.sub].filter(Boolean).join(' · '))}</span><em>${x.n} · ${pct(x.n)}%</em></div>${bar(x.n, top[0].n)}</div>`).join('')}
</div>`;
}

function genDetailHtml(record) {
    if (gen.view === 'stats') return genStatsHtml(record);
    if (gen.view === 'raw') return genRawHtml(record);
    return gen.view === 'order' ? genOrderedHtml(record) : genGroupHtml(record);
}

function genChatGroups(records, currentChat, currentLabel) {
    const groups = new Map();
    for (const record of records) {
        const chat = record.chat || '';
        const label = record.chatLabel || '';
        const key = JSON.stringify([chat, label]);
        if (!groups.has(key)) {
            const current = !!currentChat && chat === currentChat && (!label || label === currentLabel);
            groups.set(key, { key, title: label || chat || '未记录聊天', current, records: [] });
        }
        groups.get(key).records.push(record);
    }
    return [...groups.values()].sort((a, b) => Number(b.current) - Number(a.current));
}

const GEN_ROOT_NAMES = { tavern_helper: '酒馆助手', TavernHelper: '酒馆助手', note: '作者注释', memory: '总结', variables: '变量' };
const GEN_VER = 2;
const genAttrBusy = new Set();

function genNeedle(line) {
    const best = line.split(/[`'"\\{}$*#<>|\d]+/).map(x => x.trim()).sort((a, b) => b.length - a.length)[0] || '';
    return best.length >= 8 ? best.slice(0, 40) : '';
}

function genWalk(value, sub, visit, depth = 0) {
    if (typeof value === 'string') {
        if (value.length >= 8) visit(value, sub);
        return;
    }
    if (!value || typeof value !== 'object' || depth > 8) return;
    const name = typeof value.name === 'string' && value.name.trim() ? value.name.trim() : sub;
    for (const x of Object.values(value)) genWalk(x, name, visit, depth + 1);
}

async function genPluginFiles() {
    let list = [];
    try {
        const r = await fetch('/api/extensions/discover', { headers: ctx().getRequestHeaders() });
        if (r.ok) list = await r.json();
    } catch { }
    const off = ctx().extensionSettings?.disabledExtensions || [];
    return (Array.isArray(list) ? list : []).map(x => String(x?.name || ''))
        .filter(n => n.startsWith('third-party/') && !off.includes(n) && !n.endsWith('/st-regen-splice'));
}

async function genReplay(r) {
    if (r.ver === GEN_VER || !r.rawMsgs?.length || r.chat !== favChatId() || r.parts.some(p => p.name === '整个提示词')) return false;
    const loose = parts => parts.filter(p => !p.id || p.id === 'dynamic_inject').reduce((n, p) => n + genLen(p.msgs), 0);
    const parts = await genParts(r.rawMsgs.map(m => ({ role: m.role, content: m.text })), r, true);
    r.ver = GEN_VER;
    if (!parts.length || loose(parts) > loose(r.parts) + 200) return false;
    r.parts = parts;
    r.attr = 0;
    for (const k of [...gen.exp]) if (k.startsWith(`${r.id}:p`)) gen.exp.delete(k);
    await genCount(r);
    return true;
}

async function genAttr(r) {
    if (!r || r.lite || (r.attr && r.ver === GEN_VER) || genAttrBusy.has(r.id) || (!r.counted && Date.now() - r.at < 60000)) return;
    genAttrBusy.add(r.id);
    try {
        if (await genReplay(r)) {
            await genKeep(r);
            genRefresh();
        }
        if (r.attr) return;
        const loose = r.parts.filter(p => (!p.id || p.id === 'dynamic_inject') && p.name !== '整个提示词');
        const named = r.parts.filter(p => genSource(p.src) === '插件注入' && p.id && p.id !== 'dynamic_inject' && !GEN_EXT_NAMES[p.id] && !p.plug);
        const needles = new Map();
        for (const p of loose) {
            const own = new Map();
            for (const m of p.msgs) {
                for (const line of String(m.text ?? '').split('\n')) {
                    const k = genNeedle(line);
                    if (k && !own.has(k)) own.set(k, line);
                }
            }
            for (const [k, line] of [...own].sort((a, b) => b[0].length - a[0].length).slice(0, 24)) {
                if (needles.size < 80 && !needles.has(k)) needles.set(k, { line, at: null });
            }
        }
        const ids = new Map(named.map(p => [p.id, { at: null, owners: [] }]));
        if (!needles.size && !ids.size) {
            r.attr = 1;
            return;
        }
        const c = ctx();
        const roots = [];
        const add = (obj, skip = []) => {
            for (const [k, v] of Object.entries(obj || {})) if (!skip.includes(k)) roots.push([k, v]);
        };
        add(c.extensionSettings, [MODULE, 'regex', 'disabledExtensions']);
        add(currentChar()?.data?.extensions, ['regex_scripts', 'depth_prompt', 'world']);
        add(c.chatCompletionSettings?.extensions, ['regex_scripts']);
        add(c.chatMetadata);
        const keys = new Map();
        for (const [root, value] of roots) {
            genWalk(value, '', (text, sub) => {
                for (const [k, x] of needles) {
                    if (!x.at && text.includes(k)) x.at = { root, sub };
                }
                for (const [id, x] of ids) {
                    if (!x.at && id.length >= 4 && [`'${id}'`, `"${id}"`, `\`${id}\``].some(q => text.includes(q))) x.at = { root, sub };
                }
            });
            await new Promise(resolve => setTimeout(resolve));
        }
        for (const x of [...needles.values(), ...ids.values()]) {
            if (x.at && !GEN_ROOT_NAMES[x.at.root]) keys.set(x.at.root, []);
        }
        const left = [...needles.values()].some(x => !x.at) || [...ids.values()].some(x => !x.at) || keys.size;
        for (const name of left ? await genPluginFiles() : []) {
            let man = null;
            try { man = JSON.parse(await loText(`/scripts/extensions/${name}/manifest.json`)); } catch { }
            if (!man?.js) continue;
            const code = await loText(`/scripts/extensions/${name}/${man.js}`);
            if (!code) continue;
            const plug = { title: String(man.display_name || name.slice(12)), folder: name.slice(12) };
            const quoted = k => [`'${k}'`, `"${k}"`, `\`${k}\``].some(q => code.includes(q));
            for (const [k, x] of needles) if (!x.at && code.includes(k)) x.at = { plug: plug.title, sub: '' };
            for (const [id, x] of ids) if (!x.at && quoted(id)) x.owners.push(plug);
            for (const [k, owners] of keys) if (quoted(k) || code.includes(`.${k}`)) owners.push(plug);
        }
        const flat = t => String(t).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
        const pick = (owners, k) => (owners.length === 1 ? owners[0] : owners.find(o => flat(k) && [o.folder, o.title].some(t => flat(t).includes(flat(k)))))?.title || '';
        const plugOf = at => at.plug || GEN_ROOT_NAMES[at.root] || pick(keys.get(at.root) || [], at.root) || at.root;
        for (const p of named) {
            const x = ids.get(p.id);
            const plug = x.at ? plugOf(x.at) : pick(x.owners, p.id);
            if (!plug) continue;
            Object.assign(p, { plug, sub: [x.at?.sub, p.id].filter(Boolean).join(' · ') });
            p.name = `${plug} · ${p.sub}`;
        }
        const lines = genLineIndex([...needles.values()].filter(x => x.at).map(x => {
            const plug = plugOf(x.at);
            const sub = x.at.sub || '注入内容';
            return { text: x.line, priority: 1, info: { id: `plug:${plug}:${sub}`, name: `${plug} · ${sub}`, src: '插件注入', plug, sub } };
        }));
        let moved = false;
        if (lines.lines.size) {
            const parts = [];
            for (const p of r.parts) {
                if (!loose.includes(p)) {
                    parts.push(p);
                    continue;
                }
                const { msgs, ...info } = p;
                for (const m of msgs) {
                    const runs = typeof m.text === 'string' ? genByLine(m.text, lines, info) : [{ info, text: m.text }];
                    if (runs.some(x => x.info !== info)) moved = true;
                    for (const x of runs) {
                        if (!parts.length || parts.at(-1).id !== x.info.id || parts.at(-1).name !== x.info.name) parts.push({ ...x.info, msgs: [] });
                        parts.at(-1).msgs.push({ ...m, text: x.text, tokens: runs.length === 1 ? m.tokens : 0 });
                    }
                }
            }
            if (moved) {
                r.parts = parts;
                for (const k of [...gen.exp]) if (k.startsWith(`${r.id}:p`)) gen.exp.delete(k);
                await genCount(r);
            }
        }
        r.attr = 1;
        await genKeep(r);
        if (moved || named.some(p => p.plug)) genRefresh();
    } catch (error) {
        r.attr = 1;
        console.warn('[重生成拼接] 插件来源识别失败', error);
    } finally {
        genAttrBusy.delete(r.id);
    }
}

async function genRender() {
    await genSaved();
    const $box = $('#rs_panel .rs_gen');
    const allList = genAll();
    const chats = genChatGroups(allList, favChatId(), favChatLabel());
    const isWide = $('#rs_panel').hasClass('rs_pz_wide');
    if (isWide && !gen.open && chats.length) gen.open = chats[0].records[0].id;
    const r = allList.find(x => x.id === gen.open) || null;
    if (!r) gen.open = null;

    const listTop = $box.find('.rs_gen_list_pane .rs_pz_list').scrollTop() || 0;
    const detailTop = $box.find('.rs_gen_scroll').scrollTop() || 0;

    const row = x => {
        const where = x.mesid != null ? `第 ${x.mesid} 楼` : GEN_TYPES[x.type] || x.type;
        const all = x.parts.flatMap(p => p.msgs);
        const sel = r && x.id === r.id ? ' rs_pz_sel' : '';
        return `<div class="rs_pz_row rs_gen_row${sel}" data-id="${escapeHtml(x.id)}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(where)} · ${genTime(x.at)}</span><span class="rs_pz_cat_tag">${escapeHtml(GEN_TYPES[x.type] || x.type)}</span></div><div class="rs_pz_pv">世界书触发记录 ${x.wi.length} 条 · 提示词 ${x.parts.length} 段 · ${x.counted || Date.now() - x.at > 60000 ? genSize(all, x.tokTotal) : '正在数 token…'}</div></div></div>`;
    };
    const chatList = chats.map(({ key, title, current, records }, i) => {
        const open = gen.chatGroups.get(key) ?? (i === 0 || records.some(record => record.id === gen.open));
        return `<details data-chat-group="${escapeHtml(key)}"${open ? ' open' : ''}>
            <summary class="rs_pz_row" style="cursor:pointer;overflow-wrap:anywhere">${escapeHtml(title)} · ${records.length} 次${current ? ' · 当前' : ''}</summary>
            ${records.map(row).join('')}
        </details>`;
    }).join('');
    const listHtml = `<div class="rs_gen_list_pane"><div class="rs_fav_note">新生成的正文保留最近 ${GEN_KEEP} 次</div><div class="rs_pz_list">${chatList || '<div class="rs_empty">暂无生成记录</div>'}</div></div>`;

    let detailHtml = '<div class="rs_gen_detail_pane"><div class="rs_empty">在左侧选择一条生成记录查看具体内容</div></div>';
    if (r) {
        const live = r.mesid != null && r.chat === favChatId() && r.mesid < ctx().chat.length;
        const head = `<div class="rs_bar rs_fav_head"><span class="rs_icon rs_gen_back fa-solid fa-chevron-left" title="返回"></span><div class="rs_bar_title">${escapeHtml(r.mesid != null ? `第 ${r.mesid} 楼` : GEN_TYPES[r.type] || r.type)} · ${genTime(r.at)}</div>${live ? '<span class="rs_icon rs_gen_jump fa-solid fa-location-arrow" title="跳到聊天里这楼"></span>' : ''}${r.lite ? '' : '<span class="rs_icon rs_gen_copy fa-solid fa-copy" title="复制整个提示词"></span>'}</div>`;
        const expandAll = !r.lite && gen.view === 'group'
            ? `<button type="button" class="rs_pz_card_btn rs_gen_expall">${gen.exp.size ? '全部收起' : '全部展开'}</button>`
            : '';
        const nextViewLabel = gen.view === 'group' ? '发送顺序' : gen.view === 'order' ? '原始发送' : '按来源';
        const stats = `<button type="button" class="rs_pz_card_btn rs_gen_stats_btn${gen.view === 'stats' ? ' rs_on' : ''}">${gen.view === 'stats' ? '看内容' : '占比'}</button>`;
        const action = r.lite
            ? `${stats}<button type="button" class="rs_pz_card_btn rs_gen_compare">对照当前预设</button>`
            : `${gen.view === 'stats' ? '' : expandAll}${stats}${gen.view === 'stats' ? '' : `<button type="button" class="rs_pz_card_btn rs_gen_order">${nextViewLabel}</button>`}`;
        const note = r.lite ? '<div class="rs_fav_note">这条旧记录只保存了名称和统计，当时发送的原文无法补回。</div>'
            : r.captureStage === 'ready' ? '<div class="rs_fav_note">以下是酒馆发送事件提供的提示词。</div>'
            : r.preDispatch || r.captureStage === 'assembled' ? '<div class="rs_fav_note">这次仅抓到组装阶段的提示词。</div>' : '';
        detailHtml = `<div class="rs_gen_detail_pane">${head}<div class="rs_gen_scroll"><div class="rs_gen_controls"><input class="rs_gen_search text_pole" type="search" aria-label="搜索生成记录" placeholder="搜索">${action}</div>${note}<div class="rs_gen_groups"></div></div></div>`;
    }

    $box.toggleClass('rs_gen_has_open', !!r).html(listHtml + detailHtml);
    $box.find('.rs_gen_list_pane .rs_pz_list').scrollTop(listTop);
    if (r) {
        $box.find('.rs_gen_search').val(gen.keyword);
        $box.find('.rs_gen_groups').html(genDetailHtml(r));
        $box.find('.rs_gen_scroll').scrollTop(detailTop);
        genAttr(r);
    }
}

async function genAct(a) {
    const r = genAll().find(x => x.id === gen.open);
    if (!r) return;
    if (a === 'copy' && !r.lite) return copyText(r.parts.flatMap(p => p.msgs).map(m => m.role ? `[${m.role}]\n${m.text}` : m.text).join('\n\n'));
    if (a === 'jump' && r.mesid != null) {
        await closePanel(true);
        return jumpTo(r.mesid);
    }
}

const API_LABEL = '重生成拼接';
const API_NUMERIC_PARAMS = [
    ['openai_max_tokens', '最大输出 Token', 1, null, 1],
    ['openai_max_context', '上下文 Token', 1, null, 1],
    ['temp_openai', '温度', 0, 2, 'any'],
    ['top_p_openai', 'Top P', 0, 1, 'any'],
    ['top_k_openai', 'Top K', 0, null, 1],
    ['freq_pen_openai', '频率惩罚', -2, 2, 'any'],
    ['pres_pen_openai', '存在惩罚', -2, 2, 'any'],
];
const API_ADVANCED_PARAMS = [
    ['custom_include_body', '包括主体参数'],
    ['custom_exclude_body', '排除主体参数'],
    ['custom_include_headers', '包括请求头'],
];

function apiParamsHtml(config) {
    const params = config.params || {};
    const extra = config.extra;
    const number = ([key, label, min, max, step]) => `<label>${label}<input type="number" class="text_pole" data-param="${key}" min="${min}" ${max === null ? '' : `max="${max}"`} step="${step}" placeholder="沿用酒馆" value="${escapeHtml(params[key] ?? '')}"></label>`;
    return `<fieldset class="rs_api_params"><legend>生成参数</legend>
      <label>输出方式<select class="text_pole" data-param="stream_openai">
        <option value="" ${params.stream_openai == null ? 'selected' : ''}>沿用酒馆</option>
        <option value="true" ${params.stream_openai === true ? 'selected' : ''}>流式</option>
        <option value="false" ${params.stream_openai === false ? 'selected' : ''}>非流式</option>
      </select></label>
      <div class="rs_api_param_grid">${API_NUMERIC_PARAMS.map(number).join('')}</div>
    </fieldset>
    <details class="rs_api_extra"><summary>附加参数</summary>
      <label>设置方式<select class="text_pole" data-f="extraMode"><option value="">沿用酒馆</option><option value="set" ${extra ? 'selected' : ''}>使用以下配置</option></select></label>
      ${API_ADVANCED_PARAMS.map(([key, label]) => `<label>${label}<textarea class="text_pole" data-extra="${key}" rows="3" spellcheck="false" autocomplete="off" placeholder="YAML">${escapeHtml(extra?.[key] ?? '')}</textarea></label>`).join('')}
    </details>`;
}

function apiApplyParams(config, live) {
    const params = config.params || {};
    const stream = params.stream_openai;
    if (typeof stream === 'boolean') {
        live.stream_openai = stream;
        $('#stream_toggle').prop('checked', stream).trigger('change');
    }
    for (const [key] of API_NUMERIC_PARAMS) {
        if (!Number.isFinite(params[key])) continue;
        const field = $(`#${key}`).val(params[key]);
        live[key] = field.length && Number.isFinite(Number(field.val())) ? Number(field.val()) : params[key];
        field.trigger('input');
    }
    if (config.extra) {
        for (const [key] of API_ADVANCED_PARAMS) live[key] = config.extra[key] ?? '';
    }
}

function apiReadParams(form) {
    const params = {};
    for (const [key] of API_NUMERIC_PARAMS) {
        const value = form.find(`[data-param="${key}"]`).val();
        if (value !== '' && value != null && Number.isFinite(Number(value))) params[key] = Number(value);
    }
    const stream = form.find('[data-param="stream_openai"]').val();
    if (stream === 'true' || stream === 'false') params.stream_openai = stream === 'true';
    const extra = form.find('[data-f="extraMode"]').val() === 'set'
        ? Object.fromEntries(API_ADVANCED_PARAMS.map(([key]) => [key, String(form.find(`[data-extra="${key}"]`).val() ?? '')]))
        : null;
    return { params, extra };
}
const API_WAIT_MS = 15000;
const API_POLL_MS = 300;
const RETRY_CHECK_MS = 300;
const RETRY_MAX = 5;
const RETRY_DELAY_MAX = 60;
const RETRY_MINE_MS = 5000;
const api = { activeId: null, ed: null, draft: null, busy: false, models: null };
const rty = { epoch: 0, chat: null, chatId: '', mine: 0, n: 0, swapped: 0, type: '', stopped: false, timer: 0 };
const wait = ms => new Promise(r => setTimeout(r, ms));
const apiList = () => {
    const s = settings();
    if (!Array.isArray(s.apiList)) s.apiList = [];
    return s.apiList;
};
const apiSources = () => [...($('#chat_completion_source')[0]?.options || [])].map(o => [o.value, o.textContent.trim()]);
const apiSrcName = v => apiSources().find(x => x[0] === v)?.[1] || v || '（没选）';
const apiModelSel = src => src === 'custom' ? '#model_custom_select' : src === 'makersuite' ? '#model_google_select' : `#model_${src}_select`;
const apiVx = src => src === 'vertexai';
const apiSecretKey = p => apiVx(p.src) ? (p.auth === 'express' ? 'api_key_vertexai' : 'vertexai_service_account_json') : `api_key_${p.src}`;
const apiSa = p => {
    try { return JSON.parse(p.key); } catch { return null; }
};
const apiJsonTag = key => {
    if (!String(key || '').trim()) return '还没填';
    const j = apiSa({ key });
    return j?.project_id ? `已填（${j.project_id}）` : j?.private_key ? '已填' : '内容不像服务账号 JSON';
};
const apiNorm = u => String(u || '').trim().replace(/\/+$/, '');
const apiHost = u => {
    try { return new URL(u).host; } catch { return String(u || ''); }
};

function apiCurrent() {
    const src = String($('#chat_completion_source').val() || '');
    const custom = src === 'custom';
    return {
        on: $('#main_api').val() === 'openai',
        src,
        auth: String($('#vertexai_auth_mode').val() || 'express'),
        region: String($('#vertexai_region').val() || ''),
        url: String((custom ? $('#custom_api_url_text').val() : $('#openai_reverse_proxy').val()) || ''),
        model: String((custom ? $('#custom_model_id').val() || $('#model_custom_select').val() : $(apiModelSel(src)).val()) || ''),
    };
}

function apiMatchesConnection(p, cur) {
    if (!cur.on || cur.src !== p.src || (p.model && cur.model !== p.model)) return false;
    return apiVx(p.src)
        ? cur.auth === (p.auth || 'full') && (!p.region || cur.region === p.region)
        : apiNorm(cur.url) === apiNorm(p.url);
}

function apiActiveId(cur = apiCurrent()) {
    const matches = apiList().filter(p => apiMatchesConnection(p, cur));
    if (matches.some(p => p.id === api.activeId)) return api.activeId;
    return matches.length === 1 ? matches[0].id : null;
}

async function apiConnect() {
    const button = $('#api_button_openai');
    if (!apiCurrent().on || !button.length) {
        toastr.warning('请先选用聊天补全接口');
        return null;
    }
    button.trigger('click');
    await wait(800);
    const end = Date.now() + API_WAIT_MS;
    while (ctx().onlineStatus === 'no_connection' && Date.now() < end) await wait(API_POLL_MS);
    return ctx().onlineStatus !== 'no_connection';
}

async function apiReconnect() {
    if (api.busy) return;
    api.busy = true;
    apiRefresh();
    try {
        const ok = await apiConnect();
        if (ok !== null) toastr[ok ? 'success' : 'warning'](ok ? '接口已连接' : '接口未连上');
    } finally {
        api.busy = false;
        apiRefresh();
    }
}

async function apiSetSecret(p) {
    const key = apiSecretKey(p);
    const r = await apiPost('/api/secrets/read', {});
    const state = r?.ok ? await r.json().catch(() => null) : null;
    const list = Array.isArray(state?.[key]) ? state[key] : null;
    let ok;
    if (list) {
        const mine = list.filter(x => x && (x.id === p.secretId || x.label === `${API_LABEL}·${p.id}`));
        if (mine.length && !p.keyDirty) ok = (await apiPost('/api/secrets/rotate', { key, id: (mine.find(x => x.id === p.secretId) || mine[0]).id }))?.ok;
        else {
            const w = await apiPost('/api/secrets/write', { key, value: p.key, label: `${p.name || apiSrcName(p.src)}（${API_LABEL}）` });
            ok = w?.ok;
            const id = ok ? (await w.json().catch(() => null))?.id : null;
            if (id) {
                p.secretId = id;
                for (const x of mine) {
                    if (x.id !== id) await apiPost('/api/secrets/delete', { key, id: x.id });
                }
            }
        }
    } else ok = (await apiPost('/api/secrets/write', { key, value: p.key }))?.ok;
    if (!ok) return false;
    p.keyDirty = false;
    ctx().saveSettingsDebounced();
    try { await (await import('/scripts/secrets.js')).readSecretState?.(); } catch { }
    return true;
}

function apiSetModel(p) {
    if (!p.model) return;
    if (p.src === 'custom') $('#custom_model_id').val(p.model).trigger('input');
    const sel = $(apiModelSel(p.src));
    if (!sel.length) return;
    if (![...sel[0].options].some(o => o.value === p.model)) sel.append(new Option(p.model, p.model));
    sel.val(p.model).trigger('change');
}

async function apiUse(p, quiet) {
    if (api.busy) return false;
    if (!$('#chat_completion_source').length) {
        toastr.warning('这个酒馆版本找不到 API 设置');
        return false;
    }
    if (!$('#chat_completion_source option').filter((_, o) => o.value === p.src).length) {
        toastr.warning(`这个酒馆版本没有「${apiSrcName(p.src)}」这种 API`);
        return false;
    }
    api.busy = true;
    apiRefresh();
    try {
        const pm = await pzPM();
        if (p.preset && (!pm || (pm.getSelectedPresetName() !== p.preset &&
            (pm.findPreset?.(p.preset) == null || !pm.selectPreset)))) {
            toastr.warning(`切不到预设「${p.preset}」`);
            return false;
        }
        const custom = p.src === 'custom';
        const vx = apiVx(p.src);
        const live = await pzLive(pm);
        if (!live && (Object.keys(p.params || {}).length || p.extra)) {
            toastr.warning('这个酒馆版本读不到聊天补全参数');
            return false;
        }
        if (p.key && (custom || vx || !p.url) && !(await apiSetSecret(p))) {
            toastr.error('密钥没写进酒馆，没切换成功');
            return false;
        }
        if (p.preset && !await presetSwitch(p.preset)) return false;
        if ($('#main_api').val() !== 'openai') {
            $('#main_api').val('openai').trigger('change');
            await wait(300);
        }
        if ($('#chat_completion_source').val() !== p.src) {
            $('#chat_completion_source').val(p.src).trigger('change');
            await wait(500);
        }
        api.activeId = null;
        if (vx) {
            $('#vertexai_auth_mode').val(p.auth || 'full').trigger('change');
            if (p.region) $('#vertexai_region').val(p.region).trigger('input');
        } else if (custom) $('#custom_api_url_text').val(p.url).trigger('input');
        else {
            $('#openai_reverse_proxy').val(p.url).trigger('input');
            $('#openai_proxy_password').val(p.url ? p.key : '').trigger('input');
        }
        apiSetModel(p);
        if (live) apiApplyParams(p, live);
        ctx().saveSettingsDebounced();
        const ok = await apiConnect();
        apiSetModel(p);
        if (live) apiApplyParams(p, live);
        ctx().saveSettingsDebounced();
        api.activeId = p.id;
        if (ok) {
            if (!quiet) toastr.success(`切到「${p.name || apiSrcName(p.src)}」了${p.model ? ` · ${p.model}` : ''}${p.preset ? ` · 预设「${p.preset}」` : ''}`);
        } else toastr.warning(`已经切到「${p.name || apiSrcName(p.src)}」，但是没连上，看看地址和密钥对不对`);
        return ok;
    } finally {
        api.busy = false;
        apiRefresh();
    }
}

function apiRefresh() {
    if (state.target?.kind === 'api' && $('#rs_overlay').length) apiRender();
}

async function apiRender() {
    const pm = await pzPM();
    const presets = pm ? pzNames(pm) : [];
    const curPreset = pm?.getSelectedPresetName() || '';
    const $box = $('#rs_panel .rs_api');
    const list = apiList();
    if (api.ed) {
        const p = api.ed === 'new' ? null : list.find(x => x.id === api.ed);
        if (api.ed !== 'new' && !p) {
            api.ed = null;
            return apiRender();
        }
        const d = api.draft || p || { name: '', src: 'custom', url: '', key: '', model: '', auth: 'full', region: '', preset: '' };
        const vx = apiVx(d.src);
        const sa = vx && d.auth !== 'express';
        const canFetch = !vx && (d.src === 'custom' || !!d.url);
        const got = api.models;
        const models = canFetch ? got?.list || [] : [...($(apiModelSel(d.src))[0]?.options || [])].map(o => o.value).filter(Boolean);
        $box.html(`
<div class="rs_bar rs_fav_head"><span class="rs_icon rs_api_back fa-solid fa-chevron-left" title="返回"></span></div>
<div class="rs_api_form">
  <label>名字<input type="text" class="text_pole rs_api_f" data-f="name" placeholder="比如 主力、备用、便宜的" value="${escapeHtml(d.name)}"></label>
  <label>类型<select class="text_pole rs_api_f" data-f="src">${apiSources().map(([v, t]) => `<option value="${escapeHtml(v)}"${v === d.src ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select></label>
  ${vx ? `<label>认证方式<select class="text_pole rs_api_f" data-f="auth"><option value="full"${sa ? ' selected' : ''}>服务账号 JSON</option><option value="express"${sa ? '' : ' selected'}>Express（API 密钥）</option></select></label>
  <label>区域<input type="text" class="text_pole rs_api_f" data-f="region" autocapitalize="off" value="${escapeHtml(d.region || '')}"></label>` : `<label>${d.src === 'custom' ? '接口地址' : '反代地址'}<input type="text" class="text_pole rs_api_f" data-f="url" placeholder="https://..." autocapitalize="off" value="${escapeHtml(d.url)}"></label>`}
  ${sa ? `<details class="rs_api_lbl"${d.key ? '' : ' open'}><summary>服务账号 JSON · <span class="rs_api_jsontag">${escapeHtml(apiJsonTag(d.key))}</span></summary><span class="rs_api_keyrow"><span class="rs_bar_spacer"></span><span class="rs_pz_card_btn rs_api_filebtn">从文件读</span></span><textarea class="text_pole rs_api_f rs_api_json" data-f="key" rows="7" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="把下载的 .json 文件内容整个贴进来，或者点「从文件读」。要用 API 密钥的话，上面认证方式选 Express">${escapeHtml(d.key)}</textarea><input type="file" class="rs_api_file" accept=".json,application/json" hidden></details>` : `<label>密钥<span class="rs_api_keyrow"><input type="text" class="text_pole rs_api_f rs_api_secret" data-f="key" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" value="${escapeHtml(d.key)}"><span class="rs_icon rs_api_eye fa-solid fa-eye" title="显示 / 隐藏"></span></span></label>`}
  <label>模型<input type="text" class="text_pole rs_api_f" data-f="model" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="空着就用切过去时酒馆自己选的" value="${escapeHtml(d.model)}"></label>
  ${canFetch ? `<div class="rs_api_keyrow"><span class="rs_pz_card_btn rs_api_fetch">${got?.busy ? '正在连…' : '测试连接并拉取模型'}</span><span class="rs_api_msg">${escapeHtml(got?.msg || '')}</span></div>` : ''}
  ${models.length ? `<select class="text_pole rs_api_mlist"><option value="">从 ${models.length} 个模型里选…</option>${models.map(m => `<option value="${escapeHtml(m)}"${m === d.model ? ' selected' : ''}>${escapeHtml(m)}</option>`).join('')}</select>` : ''}
  <label>同时切到预设<select class="text_pole rs_api_f" data-f="preset"><option value="">不切预设</option>${[...new Set([...presets, d.preset].filter(Boolean))].map(n => `<option value="${escapeHtml(n)}"${n === d.preset ? ' selected' : ''}>${escapeHtml(n)}${presets.includes(n) ? '' : '（找不到了）'}</option>`).join('')}</select></label>
  ${apiParamsHtml(d)}
</div>
<div class="rs_bz_acts">
  <span class="rs_pz_card_btn" data-a="save">保存</span>
  <span class="rs_pz_card_btn" data-a="saveuse">保存并切换</span>
  ${p ? '<span class="rs_pz_card_btn" data-a="up">排到最前</span><span class="rs_pz_card_btn rs_pz_card_del" data-a="del">删除</span>' : ''}
</div>`);
        return;
    }
    const cur = apiCurrent();
    const activeId = apiActiveId(cur);
    const row = p => `<div class="rs_pz_row rs_api_row${p.id === activeId ? ' rs_on' : ''}" data-id="${p.id}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(p.name || '（没名字）')}</span>${p.id === activeId ? '<span class="rs_pz_cat_tag rs_api_now">正在用</span>' : ''}</div><div class="rs_pz_pv">${escapeHtml(apiSrcName(p.src))}${apiVx(p.src) ? ` · ${p.auth === 'express' ? 'Express' : escapeHtml(apiSa(p)?.project_id || '服务账号')}` : ''}${p.model ? ` · ${escapeHtml(p.model)}` : ''}</div>${p.preset ? `<div class="rs_pz_pv">预设：${escapeHtml(p.preset)}</div>` : ''}${p.url ? `<div class="rs_pz_pv">${escapeHtml(apiHost(p.url))}</div>` : ''}</div><span class="rs_icon rs_api_edit fa-solid fa-pen" title="修改"></span></div>`;
    const now = cur.on ? `现在：${apiSrcName(cur.src)}${cur.model ? ` · ${cur.model}` : ''}${cur.url ? ` · ${apiHost(cur.url)}` : ''}` : '现在用的不是聊天补全接口';
    $box.html(`
<div class="rs_fav_note">${escapeHtml(now)}${api.busy ? ' · 正在切换…' : ''}</div>
${presets.length ? `<div class="rs_bar rs_api_pre"><span>预设</span><select class="text_pole rs_api_psel">${presets.map(n => `<option value="${escapeHtml(n)}"${n === curPreset ? ' selected' : ''}>${escapeHtml(n)}</option>`).join('')}</select></div>` : ''}
<div class="rs_pz_list">${list.map(row).join('') || '<div class="rs_empty">还没有存 API。点下面「新加」自己填，或者「存下现在的」把酒馆现在连着的存成一条。</div>'}</div>
<div class="rs_bz_acts rs_api_actions"><button type="button" class="rs_pz_card_btn rs_api_connect" data-a="connect"${api.busy || !cur.on ? ' disabled' : ''}>连接</button><span class="rs_pz_card_btn" data-a="new">新加</span><span class="rs_pz_card_btn" data-a="grab">存下现在的</span></div>`);
}

async function apiFetchModels() {
    if (api.models?.busy) return;
    const d = apiFormData();
    api.draft = d;
    const url = apiNorm(d.url);
    if (!url) return toastr.warning('先填地址');
    api.models = { busy: true, list: [], msg: '' };
    apiRender();
    const pick = j => {
        const raw = Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.data) ? j.data.data : Array.isArray(j?.models) ? j.models : Array.isArray(j) ? j : [];
        return [...new Set(raw.map(m => String(m?.id ?? m?.name ?? m ?? '').replace(/^models\//, '')).filter(Boolean))].sort();
    };
    const tries = [
        { chat_completion_source: 'custom', custom_url: url, custom_include_headers: d.key ? `Authorization: ${JSON.stringify(`Bearer ${d.key}`)}` : '' },
        { chat_completion_source: 'openai', reverse_proxy: url, proxy_password: d.key },
    ];
    let reached = false;
    let list = [];
    for (const body of tries) {
        const r = await apiPost('/api/backends/chat-completions/status', body);
        const j = r?.ok ? await r.json().catch(() => null) : null;
        if (j && !j.error) reached = true;
        list = pick(j);
        if (list.length) break;
    }
    api.models = { list, msg: list.length ? `连上了，有 ${list.length} 个模型` : reached ? '连上了，但没拿到模型列表' : '连不上，看看地址和密钥' };
    apiRender();
}

function apiFormData() {
    const $f = $('#rs_panel .rs_api_form');
    const val = f => String($f.find(`[data-f="${f}"]`).val() ?? '').trim();
    const src = val('src');
    const vx = apiVx(src);
    return { name: val('name'), src, url: vx ? '' : val('url'), key: val('key'), model: val('model'), auth: vx ? val('auth') || 'full' : '', region: vx ? val('region') : '', preset: val('preset'), ...apiReadParams($f) };
}

async function apiAct(a) {
    const list = apiList();
    if (a === 'connect') return apiReconnect();
    if (a === 'new') {
        api.draft = null;
        api.models = null;
        api.ed = 'new';
        return apiRender();
    }
    if (a === 'grab') {
        const cur = apiCurrent();
        if (!cur.on) return toastr.warning('酒馆现在用的不是聊天补全接口');
        const vx = apiVx(cur.src);
        let key = !vx && cur.src !== 'custom' && cur.url ? String($('#openai_proxy_password').val() || '') : '';
        if (!key) {
            const r = await apiPost('/api/secrets/find', { key: apiSecretKey({ src: cur.src, auth: cur.auth }) });
            if (r?.ok) key = String((await r.json().catch(() => null))?.value || '');
        }
        api.models = null;
        const live = await pzLive(await pzPM());
        const params = Object.fromEntries(API_NUMERIC_PARAMS.filter(([k]) => Number.isFinite(live?.[k])).map(([k]) => [k, live[k]]));
        if (typeof live?.stream_openai === 'boolean') params.stream_openai = live.stream_openai;
        const extra = live ? Object.fromEntries(API_ADVANCED_PARAMS.map(([k]) => [k, String(live[k] ?? '')])) : null;
        api.draft = { name: apiSrcName(cur.src), src: cur.src, url: vx ? '' : cur.url, key, model: cur.model, auth: cur.auth, region: cur.region, params, extra };
        api.ed = 'new';
        apiRender();
        if (!key) toastr.info('酒馆不让读已经存的密钥，密钥要你自己填一下');
        return;
    }
    const p = list.find(x => x.id === api.ed);
    if (a === 'save' || a === 'saveuse') {
        const invalid = $('#rs_panel .rs_api_form [data-param]:invalid')[0];
        if (invalid) {
            invalid.reportValidity?.();
            return toastr.warning('请检查生成参数的数值范围');
        }
        const d = apiFormData();
        if (d.src === 'custom' && !d.url) return toastr.warning('自定义接口要填地址');
        if (apiVx(d.src) && d.auth === 'full' && d.key) {
            const j = apiSa(d);
            if (!j?.private_key || !j?.client_email) return toastr.warning('这不像服务账号 JSON，要把下载的 .json 文件内容整个贴进来');
        }
        let x = p;
        if (x) {
            if (x.key !== d.key || x.src !== d.src || x.auth !== d.auth) d.keyDirty = true;
            Object.assign(x, d);
        } else {
            x = { id: pzUid(), ...d, keyDirty: true };
            list.push(x);
        }
        ctx().saveSettingsDebounced();
        api.ed = null;
        api.draft = null;
        apiRender();
        if (a === 'saveuse') await apiUse(x);
        return;
    }
    if (!p) return;
    if (a === 'up') {
        list.splice(list.indexOf(p), 1);
        list.unshift(p);
        ctx().saveSettingsDebounced();
        api.ed = null;
        return apiRender();
    }
    if (a === 'del') {
        if (!(await binAdd({ type: 'api', label: p.name || apiSrcName(p.src), sub: apiSrcName(p.src), data: p }))) return toastr.error('没放进回收站，没删');
        list.splice(list.indexOf(p), 1);
        ctx().saveSettingsDebounced();
        api.ed = null;
        toastr.info('删了，回收站里能找回');
        apiRender();
    }
}

const TRC_TYPES = ['normal', 'regenerate', 'swipe'];
const trc = { live: null };

function trcTagList() {
    return [...new Set(String(settings().trcTags || '').split('\n').map(t => t.trim()).filter(Boolean))];
}

function trcStart(type, _opts, dryRun) {
    if (dryRun || type === 'quiet') return;
    const tags = trcTagList();
    trc.live = settings().trcOn && tags.length && TRC_TYPES.includes(String(type || 'normal'))
        ? { tags, chat: ctx().chat, cut: false } : null;
}

function trcRequest(data) {
    const live = trc.live;
    if (!live || !settings().trcHard || !TRC_TYPES.includes(String(data?.type || 'normal'))) return;
    if (/(^|\/)(o\d|gpt-5|grok-3-mini|grok-4)/i.test(String(data.model || ''))) return;
    const src = String(data.chat_completion_source || '');
    const limit = src === 'claude' ? Infinity : ['makersuite', 'vertexai', 'cohere'].includes(src) ? 5 : 4;
    const tags = ['makersuite', 'vertexai'].includes(src) ? live.tags.filter(t => t.length <= 16) : live.tags;
    data.stop = [...new Set([...tags, ...(Array.isArray(data.stop) ? data.stop : [])])].slice(0, limit);
}

function trcFind(text, tags) {
    const blank = m => ' '.repeat(m.length);
    const masked = text
        .replace(/<(think|thinking)>[\s\S]*?(<\/\1>|$)/gi, blank)
        .replace(/^[\s\S]*<\/think(ing)?>/i, blank);
    let hit = null;
    for (const tag of tags) {
        const at = (/think/i.test(tag) ? text : masked).indexOf(tag);
        if (at >= 0 && (!hit || at < hit.at)) hit = { at, tag };
    }
    return hit;
}

function trcToken(text) {
    const live = trc.live;
    if (!live || live.cut || !trcFind(String(text || ''), live.tags)) return;
    live.cut = true;
    ctx().stopGeneration?.();
    toastr.info('碰到截断标签，已停止生成');
}

function trcTrim(text, tags) {
    const hit = trcFind(text, tags);
    if (hit) return text.slice(0, hit.at + (hit.tag.startsWith('</') ? hit.tag.length : 0)).trimEnd();
    for (const tag of tags) {
        const name = /^<\/([^\s<>\/]+)>$/.exec(tag)?.[1];
        if (!name || text.includes(tag)) continue;
        const open = text.lastIndexOf(`<${name}>`);
        if (open >= 0 && trcFind(text.slice(open), [`<${name}>`])) return `${text.trimEnd()}\n${tag}`;
    }
    return text;
}

function trcEnd() {
    const live = trc.live;
    if (!live) return;
    let tries = 0;
    const finish = async () => {
        if (trc.live !== live || ctx().chat !== live.chat) return;
        if (rtyBusy() && tries++ < 20) return void setTimeout(finish, 300);
        trc.live = null;
        const id = live.chat.length - 1;
        const msg = live.chat[id];
        if (!msg || msg.is_user || msg.is_system) return;
        const next = trcTrim(String(msg.mes ?? ''), live.tags);
        if (next === msg.mes) return;
        msg.mes = next;
        if (Array.isArray(msg.swipes)) msg.swipes[msg.swipe_id ?? 0] = next;
        ctx().updateMessageBlock?.(id, msg);
        await ctx().saveChat();
    };
    setTimeout(finish, 600);
}

function rtyStart(type, _opts, dryRun) {
    if (dryRun) return;
    rty.epoch++;
    rty.chat = ctx().chat;
    rty.chatId = favChatId();
    clearTimeout(rty.timer);
    if (Date.now() - rty.mine > RETRY_MINE_MS) {
        rty.n = 0;
        rty.swapped = 0;
    }
    rty.mine = 0;
    rty.stopped = false;
    rty.type = String(type || 'normal');
}

function rtyStop() {
    rty.epoch++;
    rty.stopped = true;
    clearTimeout(rty.timer);
}

function rtyFailed() {
    const chat = ctx().chat;
    const last = chat[chat.length - 1];
    if (!last) return false;
    if (last.is_user) return true;
    const t = String(last.mes ?? '').trim();
    return !t || t === '...';
}

function rtyBusy() {
    return $('#mes_stop').is(':visible');
}

function rtyCurrent(epoch) {
    return epoch === rty.epoch && !rty.stopped && settings().retryOn
        && rty.chat === ctx().chat && rty.chatId === favChatId();
}

function rtyGo(type, epoch) {
    if (!rtyCurrent(epoch) || rtyBusy() || !rtyFailed()) return;
    rty.mine = Date.now();
    const last = ctx().chat.at(-1);
    if (type === 'swipe' && last && !last.is_user) ctx().generate('swipe');
    else $('#option_regenerate').trigger('click');
}

function rtyCancel() {
    rtyStop();
    rty.n = 0;
    rty.swapped = 0;
    toastr.info('不重试了');
}

function rtyEnded() {
    const s = settings();
    const { type, epoch } = rty;
    if (!rtyCurrent(epoch) || !['normal', 'regenerate', 'swipe'].includes(type)) return;
    clearTimeout(rty.timer);
    rty.timer = setTimeout(() => {
        if (!rtyCurrent(epoch)) return;
        if (rtyBusy() || !rtyFailed()) {
            rty.n = 0;
            return;
        }
        const times = Math.min(RETRY_MAX, Math.max(1, Number(s.retryTimes) || 1));
        const sec = Math.min(RETRY_DELAY_MAX, Math.max(1, Number(s.retryDelay) || 1));
        if (rty.n < times) {
            rty.n++;
            toastr.info(`生成失败，${sec} 秒后第 ${rty.n} 次重试（点这条取消）`, '', { timeOut: sec * 1000, onclick: rtyCancel });
            rty.timer = setTimeout(() => rtyGo(type, epoch), sec * 1000);
            return;
        }
        const list = apiList();
        const at = list.findIndex(p => p.id === apiActiveId());
        if (s.retryNextApi && list.length > 1 && rty.swapped < list.length - 1) {
            const next = list[(at + 1) % list.length];
            rty.swapped++;
            rty.n = 0;
            toastr.info(`重试 ${times} 次都失败，换到「${next.name || apiSrcName(next.src)}」再试（点这条取消）`, '', { timeOut: sec * 1000, onclick: rtyCancel });
            rty.timer = setTimeout(async () => {
                if (!rtyCurrent(epoch)) return;
                if (await apiUse(next, true)) rtyGo(type, epoch);
            }, sec * 1000);
            return;
        }
        rty.n = 0;
        rty.swapped = 0;
        toastr.warning('自动重试都失败了');
    }, RETRY_CHECK_MS);
}

const SHELF_TABS = { char: [['all', '全部'], ['tag', '标签'], ['fav', '收藏'], ['recent', '最近']], persona: [['all', '全部'], ['tag', '标题'], ['fav', '收藏']] };
const SHELF_RECENT = 30;
const SHELF_STACK = 3;
const SHELF_UNTAGGED = '@none';
const SHELF_DOTS = '<span class="rs_shelf_dots" title="更多操作">···</span>';
const SHELF_HOLD = 450;

const shelf = { kind: '', tab: 'all', folder: null, view: 'grid', selMode: false, sel: new Set(), tagFor: [], moveFrom: null, menuFolder: null, chatsOf: null, chats: null, menuChat: null, bust: {} };

function shelfThumb(kind, id) {
    const c = ctx();
    let url;
    try { url = c.getThumbnailUrl(kind === 'char' ? 'avatar' : 'persona', id); } catch { url = kind === 'char' ? `/characters/${encodeURIComponent(id)}` : `/User Avatars/${encodeURIComponent(id)}`; }
    const t = shelf.bust?.[id];
    return t && !url.startsWith('data:') ? `${url}${url.includes('?') ? '&' : '?'}t=${t}` : url;
}

function shelfPersonaMeta() {
    const s = settings();
    if (!Array.isArray(s.personaFav)) s.personaFav = [];
    return s;
}

function personaTitle(pu, id) {
    return String(pu.persona_descriptions?.[id]?.title ?? '').trim();
}

async function personaSetTitle(id, title) {
    const { pu } = await personaInfo();
    pu.persona_descriptions = pu.persona_descriptions || {};
    pu.persona_descriptions[id] = { ...(pu.persona_descriptions[id] || {}), title };
}

async function personaRefresh() {
    ctx().saveSettingsDebounced();
    try { (await import('/scripts/personas.js')).getUserAvatars?.(true); } catch { }
}

function shelfTags() {
    if (shelf.kind === 'char') return (ctx().tags || []).map(t => ({ id: t.id, name: String(t.name) }));
    const pu = ctx().powerUserSettings || {};
    const names = [...new Set(Object.keys(pu.personas || {}).map(id => personaTitle(pu, id)).filter(Boolean))];
    return names.sort((a, b) => a.localeCompare(b, 'zh')).map(n => ({ id: n, name: n }));
}

async function shelfItems() {
    const c = ctx();
    if (shelf.kind === 'char') {
        const cur = currentChar()?.avatar;
        const map = c.tagMap || {};
        return (c.characters || []).filter(x => x?.avatar).map(x => ({
            id: x.avatar,
            name: String(x.name ?? x.avatar),
            fav: x.fav === true || x.fav === 'true' || x.data?.extensions?.fav === true,
            tags: map[x.avatar] || [],
            last: Number(x.date_last_chat) || 0,
            cur: x.avatar === cur,
        }));
    }
    const { pu, cur } = await personaInfo();
    const meta = shelfPersonaMeta();
    return Object.entries(pu.personas || {}).map(([id, name]) => ({
        id,
        name: String(name ?? id),
        fav: meta.personaFav.includes(id),
        tags: personaTitle(pu, id) ? [personaTitle(pu, id)] : [],
        last: 0,
        cur: id === cur,
    }));
}

function shelfFilter(items) {
    const q = String($('#rs_panel .rs_shelf_q').val() || '').trim().toLowerCase();
    let list = items.filter(x => !q || x.name.toLowerCase().includes(q));
    if (shelf.tab === 'fav') list = list.filter(x => x.fav);
    if (shelf.tab === 'tag' && shelf.folder) list = list.filter(x => shelf.folder === SHELF_UNTAGGED ? !x.tags.length : x.tags.includes(shelf.folder));
    if (shelf.tab === 'recent') return list.filter(x => x.last).sort((a, b) => b.last - a.last).slice(0, SHELF_RECENT);
    return list.sort((a, b) => b.fav - a.fav || a.name.localeCompare(b.name, 'zh'));
}

function shelfCover(x, labels) {
    const sel = shelf.sel.has(x.id);
    const label = labels.get(x.id) || x.name;
    const badge = `${x.fav ? '<span class="rs_shelf_fav fa-solid fa-star"></span>' : ''}${x.cur ? '<span class="rs_shelf_cur">当前</span>' : ''}`;
    const cb = shelf.selMode ? `<span class="rs_cb${sel ? ' rs_cb_on' : ''}"></span>` : '';
    if (shelf.view === 'list') {
        return `<div class="rs_shelf_row${sel ? ' rs_pz_sel' : ''}" data-id="${escapeHtml(x.id)}">${cb}<img class="rs_shelf_avatar" loading="lazy" src="${escapeHtml(shelfThumb(shelf.kind, x.id))}" alt=""><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(label)}</span>${badge}</div><div class="rs_pz_pv">${escapeHtml(shelfTagNames(x).join('、') || '未分类')}</div></div>${SHELF_DOTS}</div>`;
    }
    return `<div class="rs_shelf_book${sel ? ' rs_pz_sel' : ''}" data-id="${escapeHtml(x.id)}"><div class="rs_shelf_img"><img loading="lazy" src="${escapeHtml(shelfThumb(shelf.kind, x.id))}" alt="">${badge}${cb}${shelf.selMode ? '' : SHELF_DOTS}</div><div class="rs_shelf_name">${escapeHtml(label)}</div></div>`;
}

function shelfTagNames(x) {
    const tags = new Map(shelfTags().map(t => [t.id, t.name]));
    return x.tags.map(id => tags.get(id)).filter(Boolean);
}

function shelfFolder(id, name, members) {
    const covers = members.slice(0, SHELF_STACK).map((x, i) => `<img loading="lazy" style="--i:${i}" src="${escapeHtml(shelfThumb(shelf.kind, x.id))}" alt="">`).reverse().join('');
    return `<div class="rs_shelf_book rs_shelf_folder" data-folder="${escapeHtml(id)}"><div class="rs_shelf_img rs_shelf_stack">${covers || '<span class="rs_shelf_empty_cover fa-solid fa-tag"></span>'}<span class="rs_shelf_count">×${members.length}</span>${id === SHELF_UNTAGGED ? '' : SHELF_DOTS}</div><div class="rs_shelf_name rs_shelf_tab_label">${escapeHtml(name)}</div></div>`;
}

const CHAT_PREVIEW = 60;

function chatTime(v) {
    const t = typeof v === 'number' ? v : Date.parse(String(v || '').replace(/@(\d+)h(\d+)m(\d+)s(\d*)ms/, ' $1:$2:$3'));
    if (!Number.isFinite(t) || !t) return '';
    const d = new Date(t);
    const z = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
}

async function shelfLoadChats() {
    const res = await apiPost('/api/characters/chats', { avatar_url: shelf.chatsOf });
    const data = res?.ok ? await res.json().catch(() => null) : null;
    const list = Array.isArray(data) ? data : Object.values(data && !data.error ? data : {});
    shelf.chats = list.filter(x => x?.file_name).map(x => ({ ...x, file_id: String(x.file_id ?? x.file_name).replace(/\.jsonl$/, '') }))
        .sort((a, b) => (Date.parse(b.last_mes) || Number(b.last_mes) || 0) - (Date.parse(a.last_mes) || Number(a.last_mes) || 0));
}

async function shelfOpenChats(avatar) {
    shelf.chatsOf = avatar;
    shelf.chats = null;
    shelf.selMode = false;
    shelf.sel.clear();
    shelfCloseSheet();
    $('#rs_panel .rs_shelf_q').val('');
    await shelfRender();
    await shelfLoadChats();
    await shelfRender();
}

function shelfChatsHtml() {
    const c = ctx();
    const ch = c.characters.find(x => x.avatar === shelf.chatsOf);
    const curId = ch === currentChar() ? c.getCurrentChatId?.() : null;
    const q = String($('#rs_panel .rs_shelf_q').val() || '').trim().toLowerCase();
    $('#rs_panel .rs_shelf_head').html(`<div class="rs_shelf_crumb rs_shelf_chatcrumb"><span class="rs_icon rs_shelf_chatsback fa-solid fa-chevron-left"></span><b>${escapeHtml(ch?.name ?? '')} 的聊天</b><div class="rs_bar_spacer"></div><span class="rs_pz_pv">${shelf.chats ? `${shelf.chats.length} 个` : ''}</span></div>`);
    if (!shelf.chats) return '<div class="rs_empty">正在读取……</div>';
    const rows = shelf.chats.filter(x => !q || [x.file_id, x.mes].some(v => String(v || '').toLowerCase().includes(q)));
    return rows.map(x => {
        const tags = [x.file_id === curId && '正在打开', x.file_id === ch?.chat && x.file_id !== curId && '上次用的'].filter(Boolean).map(t => `<span class="rs_pz_tag rs_pz_same">${t}</span>`).join('');
        const pv = [chatTime(x.last_mes), `${x.chat_items || 0} 条`, x.file_size].filter(Boolean).join(' · ');
        return `<div class="rs_shelf_row rs_shelf_chat" data-chat="${escapeHtml(x.file_id)}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(x.file_id)}</span>${tags}</div><div class="rs_pz_pv">${escapeHtml(pv)}</div><div class="rs_pz_pv">${escapeHtml(String(x.mes || '').replace(/\s+/g, ' ').slice(0, CHAT_PREVIEW))}</div></div>${SHELF_DOTS}</div>`;
    }).join('') || `<div class="rs_empty">${q ? '没有符合的聊天' : '还没有聊天'}</div>`;
}

function shelfChatMenu(fid) {
    const x = shelf.chats?.find(y => y.file_id === fid);
    if (!x) return;
    shelf.menuChat = fid;
    $('#rs_panel .rs_shelf_sheet').addClass('rs_on').html(`
<div class="rs_shelf_sheet_in">
  <div class="rs_shelf_sheet_top"><div><b>${escapeHtml(fid)}</b><div class="rs_pz_pv">${escapeHtml(chatTime(x.last_mes))} · ${x.chat_items || 0} 条</div></div></div>
  <div class="rs_shelf_acts">
    <div class="rs_shelf_act" data-c="open">打开</div>
    <div class="rs_shelf_act" data-c="ren">改名</div>
    <div class="rs_shelf_act rs_shelf_danger" data-c="del">删除</div>
    <div class="rs_shelf_act rs_shelf_cancel" data-a="close">取消</div>
  </div>
</div>`);
}

async function shelfChatAct(a, fid) {
    shelfCloseSheet();
    const c = ctx();
    const avatar = shelf.chatsOf;
    const chid = c.characters.findIndex(x => x.avatar === avatar);
    const ch = c.characters[chid];
    if (!ch) return;
    const isCurChar = ch === currentChar();
    const isOpen = isCurChar && c.getCurrentChatId?.() === fid;
    if (a === 'open') {
        shelfClose();
        await closePanel();
        if ($('#rs_overlay').length) return;
        try {
            if (!isCurChar) await c.selectCharacterById(chid);
            const open = await chatOpener();
            if (!open) throw new Error('这个版本的酒馆不支持直接打开');
            if (c.getCurrentChatId?.() !== fid) await open(fid);
            if (c.getCurrentChatId?.() !== fid) toastr.warning(`「${fid}」没打开，酒馆可能还在保存上一个聊天，等一下再点`);
        } catch (err) {
            console.error('[重生成拼接] 打开聊天失败', err);
            toastr.error(`打开「${fid}」失败：${err?.message || err}`);
        }
        return;
    }
    if (a === 'ren') {
        if (!await renameChatFile({ avatar, file_id: fid, owner: ch.name }, shelf.chats)) return;
    }
    if (a === 'del') {
        if (isOpen) return toastr.warning('这个聊天正开着，先切到别的聊天再删');
        if (!(await askConfirm(`删除聊天「${fid}」？可以在回收站找回`))) return;
        const ok = await ccRemove({ file_id: fid, file_name: `${fid}.jsonl`, avatar, owner: ch.name });
        if (!ok) return toastr.error('删除失败');
        toastr.success('删掉了');
    }
    await shelfLoadChats();
    await shelfRender();
}

async function shelfRender() {
    if (shelf.chatsOf) {
        $('#rs_panel .rs_shelf_grid').addClass('rs_shelf_list').html(shelfChatsHtml());
        $('#rs_panel .rs_shelf_bulk').removeClass('rs_on');
        $('#rs_panel .rs_shelf_tabs').hide();
        $('#rs_panel .rs_shelf_q').attr('placeholder', '搜索聊天名或内容');
        return;
    }
    $('#rs_panel .rs_shelf_tabs').show();
    $('#rs_panel .rs_shelf_q').attr('placeholder', '搜索名字');
    const items = await shelfItems();
    const tabs = SHELF_TABS[shelf.kind];
    if (!tabs.some(([t]) => t === shelf.tab)) shelf.tab = 'all';
    $('#rs_panel .rs_shelf_tabs').html(tabs.map(([t, n]) => `<span class="${shelf.tab === t ? 'rs_on' : ''}" data-t="${t}">${n}</span>`).join(''));
    $('#rs_panel .rs_shelf_title').text('书架');
    $('#rs_panel .rs_shelf_view').toggleClass('fa-list', shelf.view === 'grid').toggleClass('fa-table-cells-large', shelf.view === 'list');
    $('#rs_panel .rs_shelf_selbtn').toggleClass('rs_on', shelf.selMode).text(shelf.selMode ? '完成' : '选择');
    const labels = nameLabels(items, null);
    let html = '';
    let head = '';
    if (shelf.tab === 'tag' && !shelf.folder && !$('#rs_panel .rs_shelf_q').val()) {
        const tags = shelfTags();
        const folders = tags.map(t => [t.id, t.name, items.filter(x => x.tags.includes(t.id))]).filter(([, , m]) => m.length);
        const none = items.filter(x => !x.tags.length);
        html = folders.map(([id, name, m]) => shelfFolder(id, name, m)).join('') + (none.length ? shelfFolder(SHELF_UNTAGGED, shelf.kind === 'char' ? '未分类' : '没有标题', none) : '');
        if (!html) html = `<div class="rs_empty">${shelf.kind === 'char' ? '还没有标签。点一个角色，在“标签”里加上就会出现在这里。' : '还没有标题。点一个人设，在“标题”里设一个就会出现在这里。'}</div>`;
    } else {
        if (shelf.tab === 'tag' && shelf.folder) {
            const name = shelf.folder === SHELF_UNTAGGED ? (shelf.kind === 'char' ? '未分类' : '没有标题') : shelfTags().find(t => t.id === shelf.folder)?.name ?? '';
            head = `<div class="rs_shelf_crumb" data-folder="${escapeHtml(shelf.folder)}"><span class="rs_icon rs_shelf_up fa-solid fa-chevron-left"></span><b>${escapeHtml(name)}</b><div class="rs_bar_spacer"></div>${shelf.folder === SHELF_UNTAGGED ? '' : SHELF_DOTS}</div>`;
        }
        const list = shelfFilter(items);
        html = list.map(x => shelfCover(x, labels)).join('') || `<div class="rs_empty">${shelf.tab === 'fav' ? '还没有收藏' : shelf.tab === 'recent' ? '没有最近聊过的' : '没有符合的'}</div>`;
    }
    $('#rs_panel .rs_shelf_head').html(head);
    $('#rs_panel .rs_shelf_grid').toggleClass('rs_shelf_list', shelf.view === 'list' && !(shelf.tab === 'tag' && !shelf.folder)).html(html);
    $('#rs_panel .rs_shelf_bulk').toggleClass('rs_on', shelf.selMode).find('.rs_shelf_bcount').text(`已选 ${shelf.sel.size}`);
}

async function shelfOpen(kind) {
    shelf.chatsOf = null;
    if (shelf.kind !== kind) {
        shelf.tab = 'all';
        shelf.folder = null;
        $('#rs_panel .rs_shelf_q').val('');
    }
    shelf.kind = kind;
    shelf.sel.clear();
    shelf.selMode = false;
    shelfCloseSheet();
    $('#rs_panel').addClass('rs_shelf_on');
    await shelfRender();
}
function shelfClose() {
    shelf.chatsOf = null;
    shelfCloseSheet();
    $('#rs_panel').removeClass('rs_shelf_on');
}

function shelfCloseSheet() {
    $('#rs_panel .rs_shelf_sheet').removeClass('rs_on').empty();
}

async function shelfMore(solo) {
    const items = (await shelfItems()).filter(y => shelf.sel.has(y.id));
    if (!items.length) return toastr.info('先选几个');
    const ch = shelf.kind === 'char';
    const one = items.length === 1 ? items[0] : null;
    const allFav = items.every(x => x.fav);
    const btn = (a, t, cls = '') => `<div class="rs_shelf_act${cls}" data-a="${a}">${t}</div>`;
    const top = one
        ? `<img src="${escapeHtml(shelfThumb(shelf.kind, one.id))}" alt=""><div><b>${escapeHtml(one.name)}</b><div class="rs_pz_pv">${escapeHtml(shelfTagNames(one).join('、') || (ch ? '未分类' : '没有标题'))}</div></div>`
        : `<div><b>已选 ${items.length} 个</b></div>`;
    $('#rs_panel .rs_shelf_sheet').addClass('rs_on').html(`
<div class="rs_shelf_sheet_in">
  <div class="rs_shelf_sheet_top">${top}</div>
  <div class="rs_shelf_acts">
    ${one ? btn('edit', '编辑') : ''}
    ${one ? (ch ? btn('chat', '开始聊天') : btn('use', one.cur ? '已是当前' : '设为当前')) : ''}
    ${one && ch ? btn('chats', '聊天记录') : ''}
    ${btn('move', ch ? '移到标签' : '移到标题')}
    ${btn('dup', '复制一份')}
    ${btn('fav', allFav ? '取消收藏' : '收藏')}
    ${one ? btn('ren', '改名') : ''}
    ${one ? btn('avatar', '换头像') : ''}
    ${ch ? btn('tags', '加减标签') : ''}
    ${solo ? btn('multi', '多选') : ''}
    ${btn('del', '删除', ' rs_shelf_danger')}
    ${btn('close', '取消', ' rs_shelf_cancel')}
  </div>
</div>`);
}

async function shelfFolderMenu(fid) {
    const name = shelfTags().find(t => t.id === fid)?.name;
    if (!name) return;
    const ch = shelf.kind === 'char';
    shelf.menuFolder = fid;
    $('#rs_panel .rs_shelf_sheet').addClass('rs_on').html(`
<div class="rs_shelf_sheet_in">
  <div class="rs_shelf_sheet_top"><div><b>${escapeHtml(name)}</b><div class="rs_pz_pv">${ch ? '酒馆标签' : '用户设定标题'}</div></div></div>
  <div class="rs_shelf_acts">
    <div class="rs_shelf_act" data-f="tagren">改名</div>
    <div class="rs_shelf_act rs_shelf_danger" data-f="tagdel">${ch ? '删除标签' : '清掉标题'}</div>
    <div class="rs_shelf_act rs_shelf_cancel" data-a="close">取消</div>
  </div>
</div>`);
}
async function shelfMoveSheet() {
    const items = (await shelfItems()).filter(y => shelf.sel.has(y.id));
    if (!items.length) return toastr.info('先选几个');
    const ch = shelf.kind === 'char';
    const inTag = ch && shelf.tab === 'tag' && shelf.folder && shelf.folder !== SHELF_UNTAGGED ? shelf.folder : null;
    const cur = inTag ? shelfTags().find(t => t.id === inTag)?.name : null;
    const rows = shelfTags().filter(t => t.id !== inTag)
        .map(t => `<div class="rs_shelf_act" data-move="${escapeHtml(t.id)}">${escapeHtml(t.name)}</div>`).join('');
    const out = ch ? (inTag ? `移出「${escapeHtml(cur)}」` : '清空标签') : '清掉标题';
    $('#rs_panel .rs_shelf_sheet').addClass('rs_on').html(`
<div class="rs_shelf_sheet_in">
  <div class="rs_shelf_sheet_top"><div><b>把 ${items.length} 个移到</b><div class="rs_pz_pv">${ch ? (inTag ? `会从「${escapeHtml(cur)}」移到选的标签，其他标签不动` : '会加上选的标签，原来的标签不动') : '会换成选的标题'}</div></div></div>
  <div class="rs_shelf_acts">${rows}<div class="rs_shelf_act" data-move="">${out}</div></div>
  <div class="rs_pz_filter"><input type="text" class="rs_shelf_newmove" placeholder="${ch ? '新标签' : '新标题'}，回车移过去"></div>
  <div class="rs_shelf_acts"><div class="rs_shelf_act rs_shelf_cancel" data-a="close">取消</div></div>
</div>`);
    shelf.moveFrom = inTag;
}

async function shelfSnap() {
    const c = ctx();
    if (shelf.kind === 'char') return { kind: 'char', tags: structuredClone(c.tags), map: structuredClone(c.tagMap) };
    const { pu } = await personaInfo();
    return { kind: 'persona', titles: Object.fromEntries(Object.keys(pu.personas || {}).map(id => [id, personaTitle(pu, id)])) };
}

function shelfUndoToast(text, snap) {
    toastr.success(`${text}，点这里撤回`, '', {
        onclick: async () => {
            const c = ctx();
            if (snap.kind === 'char') {
                c.tags.splice(0, c.tags.length, ...snap.tags);
                Object.keys(c.tagMap).forEach(k => delete c.tagMap[k]);
                Object.assign(c.tagMap, snap.map);
            } else {
                for (const [id, t] of Object.entries(snap.titles)) await personaSetTitle(id, t);
            }
            c.saveSettingsDebounced();
            const kind = shelf.kind;
            shelf.kind = snap.kind;
            await shelfAfterTags();
            shelf.kind = kind;
            if (kind !== snap.kind) await shelfRender();
            toastr.info('已撤回');
        },
    });
}

async function shelfMoveTo(target) {
    const snap = await shelfSnap();
    const ch = shelf.kind === 'char';
    const from = shelf.moveFrom;
    let id = target;
    if (target && ch && !shelfTags().some(t => t.id === target)) {
        const c = ctx();
        const have = c.tags.find(t => t.name === target);
        if (have) id = have.id;
        else {
            id = pzUid();
            c.tags.push({ id, name: target, folder_type: 'NONE', filter_state: 'UNDEFINED', sort_order: c.tags.length, color: '', color2: '', create_date: Date.now() });
        }
    }
    const items = (await shelfItems()).filter(y => shelf.sel.has(y.id));
    for (const x of items) {
        if (!ch) await shelfSaveTags(x.id, id ? [id] : []);
        else if (!id) await shelfSaveTags(x.id, from ? x.tags.filter(t => t !== from) : []);
        else await shelfSaveTags(x.id, [...new Set([...x.tags.filter(t => t !== from), id])]);
    }
    shelfCloseSheet();
    shelf.sel.clear();
    shelf.selMode = false;
    await shelfAfterTags();
    shelfUndoToast(`移好了 ${items.length} 个`, snap);
}
async function shelfTagSheet(ids) {
    const items = (await shelfItems()).filter(x => ids.includes(x.id));
    if (!items.length) return;
    const tags = shelfTags();
    const chip = t => {
        const n = items.filter(x => x.tags.includes(t.id)).length;
        return `<span class="rs_chip${n === items.length ? ' rs_on' : n ? ' rs_part' : ''}" data-tag="${escapeHtml(t.id)}">${escapeHtml(t.name)}</span>`;
    };
    shelf.tagFor = ids;
    $('#rs_panel .rs_shelf_sheet').addClass('rs_on').html(`
<div class="rs_shelf_sheet_in">
  <div class="rs_shelf_sheet_top"><div><b>${items.length === 1 ? `「${escapeHtml(items[0].name)}」的${shelf.kind === 'char' ? '标签' : '标题'}` : `给 ${items.length} 个${shelf.kind === 'char' ? '加减标签' : '设标题'}`}</b><div class="rs_pz_pv">${shelf.kind === 'char' ? '用的是酒馆自己的标签，点一下加上或去掉' : '用的是酒馆里的“用户设定标题”，每个人设只有一个，点一下换成它或去掉'}</div></div></div>
  <div class="rs_chips rs_shelf_tagchips">${tags.map(chip).join('') || '<span class="rs_pz_pv">还没有标签</span>'}</div>
  <div class="rs_pz_filter"><input type="text" class="rs_shelf_newtag" placeholder="${shelf.kind === 'char' ? '新标签名字' : '新标题'}，回车添加"><div class="menu_button rs_shelf_addtag">添加</div></div>
  <div class="rs_shelf_acts">${'<div class="rs_shelf_act rs_shelf_cancel" data-a="close">完成</div>'}</div>
</div>`);
}

async function shelfSaveTags(id, next) {
    const c = ctx();
    if (shelf.kind === 'char') c.tagMap[id] = next;
    else await personaSetTitle(id, next[next.length - 1] || '');
    c.saveSettingsDebounced();
}

async function shelfToggleTag(tagId) {
    const ids = shelf.tagFor || [];
    const items = (await shelfItems()).filter(x => ids.includes(x.id));
    const all = items.every(x => x.tags.includes(tagId));
    for (const x of items) await shelfSaveTags(x.id, all ? x.tags.filter(t => t !== tagId) : [...new Set([...x.tags, tagId])]);
    await shelfAfterTags();
    await shelfTagSheet(ids);
}

async function shelfAddTag() {
    const name = String($('#rs_panel .rs_shelf_newtag').val() || '').trim();
    if (!name) return;
    let id = name;
    if (shelf.kind === 'char') {
        const c = ctx();
        const have = c.tags.find(t => t.name === name);
        if (have) id = have.id;
        else {
            id = pzUid();
            c.tags.push({ id, name, folder_type: 'NONE', filter_state: 'UNDEFINED', sort_order: c.tags.length, color: '', color2: '', create_date: Date.now() });
        }
    }
    const items = (await shelfItems()).filter(x => (shelf.tagFor || []).includes(x.id));
    for (const x of items) await shelfSaveTags(x.id, [...new Set([...x.tags, id])]);
    await shelfAfterTags();
    await shelfTagSheet(shelf.tagFor);
}

async function shelfAfterTags() {
    if (shelf.kind === 'char') {
        try {
            const tags = await import('/scripts/tags.js');
            tags.printTagFilters?.();
            const chid = ctx().characterId;
            if (chid !== undefined && chid !== null) tags.applyTagsOnCharacterSelect?.(chid);
            (await import('/script.js')).printCharactersDebounced?.();
        } catch { }
    } else await personaRefresh();
    await shelfRender();
}

async function shelfTagManage(a, id = shelf.folder) {
    if (!id || id === SHELF_UNTAGGED) return;
    const snap = await shelfSnap();
    const c = ctx();
    const name = shelfTags().find(t => t.id === id)?.name ?? id;
    if (a === 'tagren') {
        const next = await pzAskText('标签新名字', name);
        if (!next || next === name) return;
        if (shelf.kind === 'char') c.tags.find(t => t.id === id).name = next;
        else {
            for (const x of (await shelfItems()).filter(y => y.tags.includes(id))) await personaSetTitle(x.id, next);
            if (shelf.folder === id) shelf.folder = next;
        }
    } else {
        if (!(await askConfirm(shelf.kind === 'char' ? `删除标签「${name}」？只是去掉标签，角色本身不会删` : `清掉标题「${name}」？这些人设的标题会变成空的，人设本身不会删`))) return;
        if (shelf.kind === 'char') {
            c.tags.splice(c.tags.findIndex(t => t.id === id), 1);
            Object.keys(c.tagMap).forEach(k => { c.tagMap[k] = c.tagMap[k].filter(t => t !== id); });
        } else {
            for (const x of (await shelfItems()).filter(y => y.tags.includes(id))) await personaSetTitle(x.id, '');
        }
        if (shelf.folder === id) shelf.folder = null;
    }
    c.saveSettingsDebounced();
    await shelfAfterTags();
    shelfUndoToast(a === 'tagren' ? '改好了' : '清掉了', snap);
}

async function shelfSetFav(ids, on) {
    const c = ctx();
    if (shelf.kind === 'persona') {
        const meta = shelfPersonaMeta();
        meta.personaFav = on ? [...new Set([...meta.personaFav, ...ids])] : meta.personaFav.filter(x => !ids.includes(x));
        c.saveSettingsDebounced();
        return;
    }
    for (const id of ids) {
        const ch = c.characters.find(x => x.avatar === id);
        if (!ch) continue;
        if (await postCharUpdate({ avatar: id, fav: on, data: { extensions: { fav: on } } })) {
            ch.fav = on;
            if (ch.data?.extensions) ch.data.extensions.fav = on;
        }
    }
    try { (await import('/script.js')).printCharactersDebounced?.(); } catch { }
}

async function shelfRename(id) {
    const c = ctx();
    const x = (await shelfItems()).find(y => y.id === id);
    const name = await pzAskText('新名字', x?.name || '');
    if (!name || name === x?.name) return;
    if (shelf.kind === 'char') {
        if (!(await postCharUpdate({ avatar: id, name, data: { name } }))) return;
        const ch = c.characters.find(y => y.avatar === id);
        if (ch) {
            ch.name = name;
            if (ch.data) ch.data.name = name;
        }
        try { (await import('/script.js')).printCharactersDebounced?.(); } catch { }
    } else {
        const { pu, cur } = await personaInfo();
        pu.personas[id] = name;
        c.saveSettingsDebounced();
        if (id === cur) {
            try { (await import('/script.js')).setUserName?.(name); } catch { }
        }
        try { (await import('/scripts/personas.js')).getUserAvatars?.(true); } catch { }
    }
    toastr.success('改好了');
}

async function shelfDuplicate(id, quiet) {
    const c = ctx();
    if (shelf.kind === 'char') {
        const res = await apiPost('/api/characters/duplicate', { avatar_url: id });
        const data = res?.ok ? await res.json().catch(() => null) : null;
        if (!data?.path) return toastr.error('复制失败');
        if (c.tagMap[id]) c.tagMap[data.path] = [...c.tagMap[id]];
        c.saveSettingsDebounced();
        await c.getCharacters();
        if (!quiet) toastr.success('复制好了');
        return;
    }
    try {
        const blob = await (await fetch(`/User Avatars/${encodeURIComponent(id)}`)).blob();
        const form = new FormData();
        form.append('avatar', blob, 'avatar.png');
        const res = await formPost('/api/avatars/upload', form);
        const data = res?.ok ? await res.json() : null;
        if (!data?.path) throw new Error('upload');
        const { pu } = await personaInfo();
        pu.personas[data.path] = `${pu.personas[id] ?? id} 副本`;
        pu.persona_descriptions = pu.persona_descriptions || {};
        if (pu.persona_descriptions[id]) pu.persona_descriptions[data.path] = structuredClone(pu.persona_descriptions[id]);
        await personaRefresh();
        if (!quiet) toastr.success('复制好了');
    } catch (e) {
        console.error('[重生成拼接] 复制人设失败', e);
        toastr.error('复制失败');
    }
}

async function shelfDelete(ids) {
    const c = ctx();
    const kind = shelf.kind;
    const items = (await shelfItems()).filter(x => ids.includes(x.id));
    if (!items.length) return;
    const cur = items.find(x => x.cur);
    if (cur) return toastr.warning(`「${cur.name}」正在用，先换成别的再删`);
    const what = kind === 'char' ? '角色' : '人设';
    const tip = kind === 'char' ? '角色卡会放进回收站。下一步会问你聊天记录要不要一起删，专用世界书也会另外确认' : '人设会放进回收站';
    if (!(await askConfirm(`删除${items.length === 1 ? `「${items[0].name}」` : `${items.length} 个${what}`}？${tip}`))) return;
    const dropChats = kind === 'char' && await askConfirm('聊天记录也一起删掉吗？\n聊天记录不进回收站，删了就找不回来。\n选「取消」只删角色卡，聊天记录留着，以后从回收站恢复角色卡还能接着聊。');
    let n = 0;
    const gone = [];
    for (const x of items) {
        if (kind === 'char') {
            const card = await apiPost('/api/characters/export', { format: 'png', avatar_url: x.id });
            const blob = card?.ok ? await card.blob() : null;
            if (!blob || !(await binAdd({ type: 'card', label: x.name, sub: '角色卡', data: { avatar: x.id, blob, tags: c.tagMap[x.id] || [] } }))) {
                toastr.error(`「${x.name}」没能备份进回收站，为了安全没有删`);
                continue;
            }
            if (currentChar()?.avatar === x.id || !ctx().characters.some(ch => ch.avatar === x.id)) continue;
            const world = ctx().characters.find(ch => ch.avatar === x.id)?.data?.extensions?.world || '';
            const res = await apiPost('/api/characters/delete', { avatar_url: x.id, delete_chats: !!dropChats });
            if (!res?.ok) continue;
            delete c.tagMap[x.id];
            gone.push({ avatar: x.id, world });
            n++;
        } else {
            const { pu, cur: activeId } = await personaInfo();
            if (!activeId || activeId === x.id || !Object.hasOwn(pu.personas || {}, x.id)) continue;
            const img = await fetch(`/User Avatars/${encodeURIComponent(x.id)}`).then(r => (r.ok ? r.blob() : null)).catch(() => null);
            const meta = shelfPersonaMeta();
            if (!img || !(await binAdd({ type: 'persona', label: x.name, sub: '用户人设', data: { avatar: x.id, blob: img, name: x.name, desc: pu.persona_descriptions?.[x.id] ?? null, fav: meta.personaFav.includes(x.id) } }))) {
                toastr.error(`「${x.name}」没能备份进回收站，为了安全没有删`);
                continue;
            }
            const live = await personaInfo();
            if (!live.cur || live.cur === x.id || live.pu !== pu) continue;
            const res = await apiPost('/api/avatars/delete', { avatar: x.id });
            if (!res?.ok) continue;
            delete pu.personas[x.id];
            if (pu.persona_descriptions) delete pu.persona_descriptions[x.id];
            meta.personaFav = meta.personaFav.filter(y => y !== x.id);
            n++;
        }
    }
    c.saveSettingsDebounced();
    if (kind === 'char') await c.getCharacters();
    else {
        try { (await import('/scripts/personas.js')).getUserAvatars?.(true); } catch { }
    }
    ids.forEach(id => shelf.sel.delete(id));
    toastr[n === items.length ? 'success' : 'warning'](`删掉了 ${n} 个${n < items.length ? `，${items.length - n} 个没删成` : ''}`);
    if (gone.length) await shelfDropBooks(gone);
}

async function shelfDropBooks(gone) {
    const books = await wiOrphanBooks(gone);
    if (!books.length) return;
    if (!(await askConfirm(`${books.map(b => `「${b}」`).join('')}只给刚删的卡用，要一起删掉吗？会放进回收站，${BIN_DAYS} 天内能恢复`))) return;
    let n = 0;
    for (const b of books) if (await wiRemoveBook(b)) n++;
    await syncLists(true);
    toastr[n === books.length ? 'success' : 'warning'](`删掉了 ${n} 本世界书${n < books.length ? `，${books.length - n} 本没删成` : ''}`);
}

const CROP_W = 200;
const CROP_H = 300;
const CROP_ZOOM_MAX = 4;
const crop = { id: null, file: null, url: '', nw: 0, nh: 0, zoom: 1, ox: 0, oy: 0, drag: null };

function cropScale() {
    return Math.max(CROP_W / crop.nw, CROP_H / crop.nh) * crop.zoom;
}

function cropClamp() {
    const s = cropScale();
    crop.ox = Math.min(0, Math.max(CROP_W - crop.nw * s, crop.ox));
    crop.oy = Math.min(0, Math.max(CROP_H - crop.nh * s, crop.oy));
}

function cropPaint() {
    const s = cropScale();
    cropClamp();
    $('#rs_panel .rs_crop_img').css({ width: crop.nw * s + 'px', height: crop.nh * s + 'px', transform: `translate(${crop.ox}px, ${crop.oy}px)` });
}

function cropZoom(z) {
    const s0 = cropScale();
    const cx = (CROP_W / 2 - crop.ox) / s0;
    const cy = (CROP_H / 2 - crop.oy) / s0;
    crop.zoom = Math.min(CROP_ZOOM_MAX, Math.max(1, z));
    const s = cropScale();
    crop.ox = CROP_W / 2 - cx * s;
    crop.oy = CROP_H / 2 - cy * s;
    cropPaint();
}

async function cropStart(file) {
    if (!file || !shelf.sel.size) return;
    URL.revokeObjectURL(crop.url);
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
        await new Promise((ok, bad) => {
            img.onload = ok;
            img.onerror = bad;
            img.src = url;
        });
    } catch {
        return toastr.error('这张图读不出来');
    }
    Object.assign(crop, { id: [...shelf.sel][0], file, url, nw: img.naturalWidth, nh: img.naturalHeight, zoom: 1 });
    const s = cropScale();
    crop.ox = (CROP_W - crop.nw * s) / 2;
    crop.oy = (CROP_H - crop.nh * s) / 2;
    $('#rs_panel .rs_shelf_sheet').addClass('rs_on').html(`
<div class="rs_shelf_sheet_in">
  <div class="rs_shelf_sheet_top"><div><b>换头像</b><div class="rs_pz_pv">拖动图片调整位置，滑块放大缩小</div></div></div>
  <div class="rs_crop_frame" style="width:${CROP_W}px;height:${CROP_H}px"><img class="rs_crop_img" src="${url}" alt=""></div>
  <input type="range" class="rs_crop_zoom" min="1" max="${CROP_ZOOM_MAX}" step="0.01" value="1">
  <div class="rs_shelf_acts">
    <div class="rs_shelf_act" data-crop="again">换一张图</div>
    <div class="rs_shelf_act" data-crop="ok">确定</div>
    <div class="rs_shelf_act rs_shelf_cancel" data-a="close">取消</div>
  </div>
</div>`);
    cropPaint();
}

async function cropSave() {
    const c = ctx();
    const s = cropScale();
    const box = { x: Math.round(-crop.ox / s), y: Math.round(-crop.oy / s), width: Math.round(CROP_W / s), height: Math.round(CROP_H / s) };
    const q = `?crop=${encodeURIComponent(JSON.stringify(box))}`;
    const form = new FormData();
    form.append('avatar', crop.file, crop.file.name || 'avatar.png');
    let res;
    if (shelf.kind === 'char') {
        form.append('avatar_url', crop.id);
        res = await formPost(`/api/characters/edit-avatar${q}`, form);
    } else {
        form.append('overwrite_name', crop.id);
        res = await formPost(`/api/avatars/upload${q}`, form);
    }
    if (!res?.ok) return toastr.error('换头像失败');
    const urls = [shelfThumb(shelf.kind, crop.id), shelf.kind === 'char' ? `/characters/${encodeURIComponent(crop.id)}` : `/User Avatars/${encodeURIComponent(crop.id)}`];
    await Promise.all(urls.map(u => fetch(u, { cache: 'reload' }).catch(() => null)));
    shelf.bust[crop.id] = Date.now();
    if (shelf.kind === 'char') {
        await c.getCharacters();
        const enc = encodeURIComponent(crop.id);
        $('img').filter(function () { return this.src.includes(enc) || this.src.includes(crop.id); }).each(function () {
            const u = new URL(this.src, location.href);
            u.searchParams.set('t', String(Date.now()));
            this.src = u.href;
        });
    } else await personaRefresh();
    URL.revokeObjectURL(crop.url);
    shelfCloseSheet();
    if (!shelf.selMode) shelf.sel.clear();
    await shelfRender();
    toastr.success('头像换好了');
}

async function shelfEdit(id) {
    shelfClose();
    await switchTarget(() => (shelf.kind === 'char' ? charTarget('description', id) : personaTarget(id)));
}

async function shelfAct(a) {
    const ids = [...shelf.sel];
    const id = ids[0];
    const c = ctx();
    const done = () => {
        if (!shelf.selMode) shelf.sel.clear();
    };
    const finish = () => {
        shelf.selMode = false;
        shelf.sel.clear();
    };
    if (a === 'avatar') return $('#rs_panel .rs_shelf_file').val('').trigger('click');
    if (a === 'close' || !id) {
        const tagging = $('#rs_panel .rs_shelf_tagchips').length > 0;
        shelfCloseSheet();
        shelf.tagFor = [];
        if (tagging) finish();
        else done();
        return shelfRender();
    }
    if (a === 'edit') return shelfEdit(id);
    if (a === 'move') return shelfMoveSheet();
    if (a === 'chats') return shelfOpenChats(id);
    if (a === 'tags') return shelfTagSheet(ids);
    if (a === 'multi') {
        shelf.selMode = true;
        shelfCloseSheet();
        return shelfRender();
    }
    if (a === 'chat') {
        const chid = c.characters.findIndex(x => x.avatar === id);
        if (chid < 0) return;
        shelfClose();
        await closePanel();
        return c.selectCharacterById(chid);
    }
    shelfCloseSheet();
    if (a === 'use') {
        try {
            await (await import('/scripts/personas.js')).setUserAvatar?.(id);
        } catch (e) {
            console.error('[重生成拼接] 切换人设失败', e);
        }
    }
    if (a === 'fav') await shelfSetFav(ids, !(await shelfItems()).filter(x => shelf.sel.has(x.id)).every(x => x.fav));
    if (a === 'ren') await shelfRename(id);
    if (a === 'dup') {
        for (const x of ids) await shelfDuplicate(x, ids.length > 1);
        if (ids.length > 1) toastr.success(`复制了 ${ids.length} 个`);
        shelf.sel.clear();
    }
    if (a === 'del') await shelfDelete(ids);
    finish();
    await shelfRender();
}async function shelfBulk(a) {
    if (a === 'all') {
        const all = (await shelfItems()).filter(x => $(`#rs_panel .rs_shelf_grid [data-id="${CSS.escape(x.id)}"]`).length);
        const every = all.length && all.every(x => shelf.sel.has(x.id));
        all.forEach(x => (every ? shelf.sel.delete(x.id) : shelf.sel.add(x.id)));
        return shelfRender();
    }
    if (!shelf.sel.size) return toastr.info('先选几个');
    if (a === 'more') return shelfMore(false);
    return shelfAct(a);
}

let shelfHold = null;

function shelfHoldStart(el, e) {
    clearTimeout(shelfHold?.t);
    shelfHold = {
        x: e.clientX,
        y: e.clientY,
        fired: false,
        t: setTimeout(() => {
            shelfHold.fired = true;
            shelf.selMode = true;
            shelf.sel.add(el.dataset.id);
            shelfRender();
        }, SHELF_HOLD),
    };
}

function shelfHoldMove(e) {
    if (shelfHold && Math.hypot(e.clientX - shelfHold.x, e.clientY - shelfHold.y) > 10) clearTimeout(shelfHold.t);
}async function shelfTap(el, target) {
    if (shelfHold?.fired) {
        shelfHold = null;
        return;
    }
    clearTimeout(shelfHold?.t);
    const folder = el.dataset.folder;
    const dots = target.closest('.rs_shelf_dots');
    if (folder) {
        if (dots) return shelfFolderMenu(folder);
        if (el.classList.contains('rs_shelf_crumb')) return;
        shelf.folder = folder;
        return shelfRender();
    }
    const id = el.dataset.id;
    if (!id) return;
    if (shelf.selMode) {
        flip(shelf.sel, id);
        return shelfRender();
    }
    if (dots) {
        shelf.sel = new Set([id]);
        return shelfMore(true);
    }
    return shelfEdit(id);
}

const LOADERS = {
    msg: async () => {
        const id = lastAiIndex();
        if (id < 0) {
            toastr.warning('当前聊天里还没有 AI 回复');
            return null;
        }
        return msgTarget(id);
    },
    char: () => charTarget(),
    persona: () => personaTarget(),
    world: () => worldTarget(),
    preset: async () => {
        if (!(await pzPM())) {
            toastr.warning('这个版本的酒馆读不到预设');
            return null;
        }
        return { kind: 'preset', subtitle: '', initial: '' };
    },
    regex: async () => ({ kind: 'regex', subtitle: '正则脚本', initial: '' }),
    css: async () => ({ kind: 'css', subtitle: '自定义 CSS', initial: '' }),
    set: async () => ({ kind: 'set', subtitle: '插件设置', initial: '' }),
    fav: async () => ({ kind: 'fav', subtitle: '收藏的楼层', initial: '' }),
    gen: async () => ({ kind: 'gen', subtitle: '每次生成用了什么', initial: '' }),
    tree: async () => {
        const character = currentChar();
        const c = ctx();
        const cur = c.getCurrentChatId?.();
        if (!character || c.groupId || !cur) {
            toastr.info('先打开一条单人角色聊天');
            return null;
        }
        return { kind: 'tree', subtitle: character.name, character, avatar: character.avatar, cur, initial: '' };
    },
    api: async () => ({ kind: 'api', subtitle: '一键切换', initial: '' }),
    home: async () => ({ kind: 'home', subtitle: '当前角色和人设', initial: '' }),
    cut: async () => {
        if (!ctx().chat?.length) {
            toastr.info('先打开一个聊天');
            return null;
        }
        return { kind: 'cut', subtitle: '点楼层或输入楼号', initial: '' };
    },
    toc: async () => ({ kind: 'toc', subtitle: '按状态栏或首句列出楼层', initial: '' }),
    ext: async () => ({ kind: 'ext', subtitle: '安装、更新、删除插件，清理残留', initial: '' }),
    bin: async () => ({ kind: 'bin', subtitle: '删掉的东西先放这里', initial: '' }),
};

let listSyncAt = 0;

async function syncLists(force) {
    if (!force && Date.now() - listSyncAt < 20000) return;
    listSyncAt = Date.now();
    const wi = await pzWorldApi();
    await Promise.allSettled([ctx().getCharacters?.(), wi?.updateWorldInfoList?.()]);
}

let openingFromBall = false;

async function openFromBall(kind) {
    if (openingFromBall || $('#rs_overlay').length) return;
    openingFromBall = true;
    try {
        await syncLists();
        if ($('#rs_overlay').length) return;
        if (kind) {
            await switchTarget(LOADERS[kind]);
            return;
        }
        const first = Object.hasOwn(LOADERS, settings().lastKind) ? settings().lastKind : 'msg';
        for (const k of [first, ...Object.keys(LOADERS).filter(k => k !== first)]) {
            if (await switchTarget(LOADERS[k])) return;
        }
    } catch (error) {
        console.warn('[重生成拼接] 打开面板失败', error);
        toastr.error('暂时打开不了这个面板');
    } finally {
        openingFromBall = false;
    }
}

const QUICK_FORMATS = [
    ['<></>', '<>{selection}</>'],
    ['标签', '<{tag}>\n{selection}\n</{tag}>'],
    ['Markdown 标题', '## {selection}', 'Markdown'],
    ['粗体', '**{selection}**', 'Markdown'],
    ['斜体', '*{selection}*', 'Markdown'],
    ['引用', '{quote}', 'Markdown'],
    ['无序列表', '{bullet}', 'Markdown'],
    ['有序列表', '{ordered}', 'Markdown'],
    ['任务列表', '{task}', 'Markdown'],
    ['代码块', '\x60\x60\x60\n{selection}\n\x60\x60\x60', 'Markdown'],
    ['链接', '[{selection}](https://)', 'Markdown'],
    ['表格', '| 列一 | 列二 |\n| --- | --- |\n| {selection} |  |', 'Markdown'],
    ['键值', 'key: {yamlValue}', 'YAML'],
    ['列表', '{bullet}', 'YAML'],
    ['内联列表', '[{yamlArray}]', 'YAML'],
    ['多行文本', 'key: |\n{indent}', 'YAML'],
    ['折叠文本', 'key: >\n{indent}', 'YAML'],
    ['嵌套对象', 'parent:\n  child: {yamlValue}', 'YAML'],
    ['文档分隔', '---\n{selection}', 'YAML'],
];
const QUICK_MACROS = ['{{user}}', '{{char}}', '{{getvar::name}}', '{{setvar::name::value}}'];

function quickInsert(selector, values, summary = '快捷插入') {
    const groups = new Map();
    for (const item of values) {
        const [label, value, group = '符号与变量'] = Array.isArray(item) ? item : [item, item];
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(`<option value="${encodeURIComponent(value)}">${escapeHtml(label)}</option>`);
    }
    const icons = { '符号与变量': 'fa-quote-right', Markdown: 'fa-hashtag', YAML: 'fa-list-ul' };
    const menus = [...groups].map(([label, options]) => `<span class="rs_qi" title="${label}"><i class="fa-solid ${icons[label] || 'fa-plus'}"></i><select class="text_pole rs_quick_format" aria-label="${label}"><option value="">${label}</option>${options.join('')}</select></span>`);
    return `<div class="rs_editor_tools" data-field="${escapeHtml(selector)}"><details class="rs_quick_tools"><summary>${summary}</summary><div class="rs_quick_choices">${menus.join('')}</div></details><button type="button" class="rs_icon rs_editor_full fa-solid fa-expand" aria-pressed="false" title="放大" aria-label="放大"></button></div>`;
}

function quickField(control) {
    const tools = control.closest('.rs_editor_tools');
    if (!tools) return null;
    if (tools.classList.contains('rs_in_bar')) return bodyEl();
    const head = tools.closest('.rs_pz_edit_head');
    if (head) return head.nextElementSibling?.querySelector(tools.dataset.field) || null;
    for (let el = tools.nextElementSibling; el; el = el.nextElementSibling) {
        if (el.matches(tools.dataset.field)) return el;
        const field = el.querySelector(tools.dataset.field);
        if (field) return field;
    }
    return null;
}

function insertSnippet(field, encoded) {
    if (!field || field.readOnly || field.disabled || !encoded) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const selection = field.value.slice(start, end);
    const snippet = decodeURIComponent(encoded);
    const tag = snippet.includes('{tag}') ? window.prompt('标签名', 'content') : '';
    if (tag == null || (snippet.includes('{tag}') && !/^[\p{L}_][\p{L}\p{N}_:-]*$/u.test(tag))) return;
    const lines = selection.split('\n');
    const yamlLines = selection ? lines.map(line => JSON.stringify(line.trim())) : [];
    const values = { tag, selection, indent: lines.map(line => '  ' + line).join('\n'),
        quote: lines.map(line => '> ' + line).join('\n'), bullet: lines.map(line => '- ' + line).join('\n'),
        ordered: lines.map((line, i) => (i + 1) + '. ' + line).join('\n'),
        task: lines.map(line => '- [ ] ' + line).join('\n'),
        yamlValue: selection ? JSON.stringify(selection) : '', yamlArray: yamlLines.join(', ') };
    const insert = snippet.replace(/\{(tag|selection|indent|quote|bullet|ordered|task|yamlValue|yamlArray)\}/g, (_, key) => values[key]);
    field.setRangeText(insert, start, end, 'end');
    field.focus();
    field.dispatchEvent(new Event('input', { bubbles: true }));
}

let focusedEditor = null;
let expandedEditor = null;

function fullBtn(button, on) {
    button.classList.toggle('fa-expand', !on);
    button.classList.toggle('fa-compress', on);
    button.title = on ? '还原' : '放大';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(on));
}

function shrinkEditor() {
    if (!expandedEditor) return;
    const { panel, field, button, path, keep, observer } = expandedEditor;
    expandedEditor = null;
    observer.disconnect();
    panel.classList.remove('rs_editor_zoom');
    for (const node of path) node.classList.remove('rs_editor_branch');
    for (const node of keep) node?.classList.remove('rs_editor_keep');
    field.classList.remove('rs_editor_large');
    fullBtn(button, false);
}

function toggleEditorSize(field, button) {
    if (expandedEditor?.field === field) return shrinkEditor();
    if (!field?.isConnected || field.readOnly || field.disabled) return;
    const panel = field.closest('#rs_panel');
    if (!panel) return;
    shrinkEditor();

    const path = [];
    for (let node = field; node && node !== panel; node = node.parentElement) path.push(node);
    const keep = [panel.querySelector('.rs_top'), button.closest('.rs_pz_edit_head'), button.closest('.rs_editor_tools')];
    if (field.matches('.rs_body_text')) {
        keep.push(panel.querySelector('.rs_save')?.closest('.rs_bar'), field.parentElement.querySelector('.rs_body_back'));
    }
    if (field.matches('.rs_pz_ct')) keep.push(field.parentElement.querySelector('.rs_pz_text_marks'));
    if (field.matches('.rs_rx_reptext')) keep.push(field.parentElement.querySelector('.rs_rx_hl'));
    for (const node of path) node.classList.add('rs_editor_branch');
    for (const node of keep) node?.classList.add('rs_editor_keep');
    field.classList.add('rs_editor_large');
    panel.classList.add('rs_editor_zoom');
    fullBtn(button, true);
    const observer = new MutationObserver(() => {
        if (!panel.contains(field) || !panel.contains(button)) shrinkEditor();
    });
    observer.observe(panel, { childList: true, subtree: true });
    expandedEditor = { panel, field, button, path, keep, observer };
}

function bindPanelEvents() {
    for (const type of ['touchstart', 'touchmove', 'touchend']) {
        window.addEventListener(type, event => {
            if (event.target.matches?.('#rs_panel input[type="range"]')) event.stopPropagation();
        }, { capture: true, passive: true });
    }
    document.addEventListener('toggle', event => {
        if (event.target.matches?.('#rs_panel .rs_ty_assets') && !event.target.querySelector('.rs_ty_asset_list')?.childElementCount) {
            tyCssAssetsRender(event.target);
        }
    }, true);
    $(document)
        .on('focusin', '#rs_panel textarea', function () {
            if (expandedEditor || this.readOnly || this.disabled) return;
            focusedEditor = this;
            const hasLocal = Array.from(document.querySelectorAll('#rs_panel .rs_editor_tools')).some(tools => quickField(tools) === this);
            $('#rs_panel .rs_active_full').prop('hidden', hasLocal);
        })
        .on('change', '#rs_panel .rs_quick_format', function () {
            insertSnippet(quickField(this), this.value);
            this.value = '';
        })
        .on('click', '#rs_panel .rs_editor_full', function () {
            toggleEditorSize(this.matches('.rs_active_full') ? focusedEditor : quickField(this), this);
        })
        .on('click', '#rs_panel .rs_wi_depth_toggle', function () { wiDepthToggle(this); })
        .on('click', '#rs_panel .rs_wi_depth_entry', function () {
            const { book } = state.target;
            switchTarget(() => worldTarget(book, this.dataset.uid));
        })
        .on('click', '#rs_panel .rs_wi_sort', function () {
            const select = $('#rs_panel [data-pick="entry"]')[0];
            if (!select) return;
            const selected = select.value;
            const byDepth = settings().wiByDepth = !settings().wiByDepth;
            const depth = option => option.dataset.depth === '' ? Infinity : Number(option.dataset.depth);
            const order = (a, b) => Number(a.dataset.order) - Number(b.dataset.order);
            select.append(...Array.from(select.options).sort((a, b) => (byDepth ? depth(a) - depth(b) : 0) || order(a, b)));
            select.value = selected;
            $(this).toggleClass('rs_on', byDepth).attr('title', byDepth ? '现在按深度排，点一下回到原顺序' : '条目按深度排序');
            toastr.info(byDepth ? '条目按深度排了' : '条目回到原顺序');
            ctx().saveSettingsDebounced();
        })
        .on('click', '#rs_panel .rs_wi_light', function (e) {
            e.preventDefault();
            toggleWorldLight();
        })
        .on('input change', '#rs_panel .rs_wi_fields input, #rs_panel .rs_wi_fields select, #rs_panel .rs_wi_fields textarea', function () {
            if (state.target?.kind !== 'world') return;
            state.target.metaDirty = true;
            if (!saving) $('#rs_panel .rs_save').text(state.target.saveLabel);
        })
        .on('change', '#rs_panel .rs_pz_rule', function () {
            const box = this.closest('.rs_pz_rules');
            const name = box?.dataset.preset;
            if (!name) return;
            const one = String($(box).find('.rs_pz_rule[data-lv="1"]').val() || '').split('\n').map(x => x.trim()).filter(Boolean);
            const two = String($(box).find('.rs_pz_rule[data-lv="2"]').val() || '').split('\n').map(x => x.trim()).filter(Boolean).map(x => '>' + x);
            const cfg = settings();
            cfg.pzRulesByPreset = { ...cfg.pzRulesByPreset, [name]: [...one, ...two].join('\n') };
            ctx().saveSettingsDebounced();
            if (pz.src?.ruleName === name) pzClassify(pz.src.entries, name);
            pzRender();
        })
        .on('change', '#rs_panel .rs_pz_kind', function () { pzSetKind(this.value); })
        .on('change', '#rs_panel .rs_pz_src', async function () {
            if (!this.value) return;
            await pzSetSource(this.value);
            pzRender();
        })
        .on('change', '#rs_panel .rs_pz_file', function () {
            const f = this.files?.[0];
            this.value = '';
            if (f) pzLoadFile(f);
        })
        .on('input', '#rs_panel .rs_pz_q', function () {
            const side = this.dataset.side;
            if (side === 'pick') return pzRenderPick();
            pzRenderList(side);
            pzFitCards();
        })
        .on('click', '#rs_panel .rs_pz_all', pzSelectAll)
        .on('click', '#rs_panel .rs_pz_libnew', () => pzLibNew())
        .on('click', '#rs_panel .rs_shelf_open', function () { shelfOpen(this.dataset.kind); })
        .on('click', '#rs_panel .rs_io_more', () => ioMore(state.target?.kind))
        .on('touchstart', '#rs_panel .rs_body_text, #rs_panel .rs_pz_ct', function (e) {
            const t = e.originalEvent.touches[0];
            noteTouch = t ? { x: t.clientX, y: t.clientY } : null;
        })
        .on('touchend', '#rs_panel .rs_body_text, #rs_panel .rs_pz_ct', function (e) {
            const t = e.originalEvent.changedTouches[0];
            if (noteEditing || !t || !noteTouch || Math.hypot(t.clientX - noteTouch.x, t.clientY - noteTouch.y) > 10) return;
            const el = noteHit(this, t.clientX, t.clientY);
            if (!el) return;
            if (noteWas === el.dataset.h) {
                noteWas = null;
                noteSkip = Date.now();
                return;
            }
            if (document.activeElement !== this) e.preventDefault();
            noteSkip = Date.now();
            noteShow(el);
        })
        .on('click', '#rs_panel .rs_body_text, #rs_panel .rs_pz_ct', function (e) {
            if (noteEditing || Date.now() - noteSkip < 700) return;
            const el = noteHit(this, e.clientX, e.clientY);
            if (el && noteWas === el.dataset.h) noteWas = null;
            else if (el) noteShow(el);
        })
        .on('pointerdown', function (e) {
            if ($(e.target).closest('#rs_note').length) return;
            const up = noteKeyboardUp();
            noteEditing = up && e.target === document.activeElement;
            noteWas = $('#rs_panel > #rs_note').data('h') ?? null;
            noteHide();
        })
        .on('input', '#rs_panel .rs_body_text, #rs_panel .rs_pz_ct', noteHide)
        .on('click', '#rs_panel .rs_go_use', goUse)
        .on('click', '#rs_panel .rs_shelf_io', shelfIo)
        .on('click', '#rs_panel .rs_shelf_back', shelfClose)
        .on('click', '#rs_panel .rs_shelf_tabs span', function () {
            shelf.tab = this.dataset.t;
            shelf.folder = null;
            shelfRender();
        })
        .on('input', '#rs_panel .rs_shelf_q', () => shelfRender())
        .on('click', '#rs_panel .rs_shelf_view', () => {
            shelf.view = shelf.view === 'grid' ? 'list' : 'grid';
            shelfRender();
        })
        .on('click', '#rs_panel .rs_shelf_selbtn', () => {
            shelf.selMode = !shelf.selMode;
            shelf.sel.clear();
            shelfRender();
        })
        .on('click', '#rs_panel .rs_shelf_grid [data-id], #rs_panel .rs_shelf_grid [data-folder], #rs_panel .rs_shelf_crumb', function (e) { shelfTap(this, e.target); })
        .on('pointerdown', '#rs_panel .rs_shelf_grid [data-id]', function (e) { if (!$(e.target).closest('.rs_shelf_dots').length) shelfHoldStart(this, e.originalEvent); })
        .on('pointermove', '#rs_panel .rs_shelf_grid', e => shelfHoldMove(e.originalEvent))
        .on('pointerup pointercancel', '#rs_panel .rs_shelf_grid', () => clearTimeout(shelfHold?.t))
        .on('contextmenu', '#rs_panel .rs_shelf_grid', e => e.preventDefault())
        .on('click', '#rs_panel .rs_shelf_grid [data-chat]', function (e) {
            const fid = this.dataset.chat;
            if ($(e.target).closest('.rs_shelf_dots').length) shelfChatMenu(fid);
            else shelfChatAct('open', fid);
        })
        .on('click', '#rs_panel .rs_shelf_act[data-c]', function () { shelfChatAct(this.dataset.c, shelf.menuChat); })
        .on('change', '#rs_panel .rs_shelf_file', function () { cropStart(this.files?.[0]); })
        .on('click', '#rs_panel .rs_shelf_act[data-crop]', function () {
            if (this.dataset.crop === 'again') $('#rs_panel .rs_shelf_file').val('').trigger('click');
            else cropSave();
        })
        .on('input', '#rs_panel .rs_crop_zoom', function () { cropZoom(Number(this.value)); })
        .on('pointerdown', '#rs_panel .rs_crop_frame', function (e) {
            e.preventDefault();
            crop.drag = { x: e.originalEvent.clientX, y: e.originalEvent.clientY, ox: crop.ox, oy: crop.oy };
            this.setPointerCapture?.(e.originalEvent.pointerId);
        })
        .on('pointermove', '#rs_panel .rs_crop_frame', e => {
            if (!crop.drag) return;
            crop.ox = crop.drag.ox + e.originalEvent.clientX - crop.drag.x;
            crop.oy = crop.drag.oy + e.originalEvent.clientY - crop.drag.y;
            cropPaint();
        })
        .on('pointerup pointercancel', '#rs_panel .rs_crop_frame', () => { crop.drag = null; })
        .on('click', '#rs_panel .rs_shelf_chatsback', async () => {
            shelf.chatsOf = null;
            $('#rs_panel .rs_shelf_q').val('');
            await shelfRender();
        })
        .on('click', '#rs_panel .rs_shelf_act[data-f]', function () {
            const f = shelf.menuFolder;
            shelfCloseSheet();
            shelfTagManage(this.dataset.f, f);
        })
        .on('click', '#rs_panel .rs_shelf_up', () => {
            shelf.folder = null;
            shelfRender();
        })
        .on('click', '#rs_panel .rs_shelf_bulk [data-b]', function () { shelfBulk(this.dataset.b); })
        .on('click', '#rs_panel .rs_shelf_act[data-a]', function () { shelfAct(this.dataset.a); })
        .on('click', '#rs_panel .rs_shelf_act[data-move]', function () { shelfMoveTo(this.dataset.move); })
        .on('keydown', '#rs_panel .rs_shelf_newmove', function (e) { if (e.key === 'Enter' && this.value.trim()) shelfMoveTo(this.value.trim()); })
        .on('click', '#rs_panel .rs_shelf_sheet', function (e) {
            if (e.target === this) shelfAct('close');
        })
        .on('click', '#rs_panel .rs_shelf_tagchips .rs_chip', function () { shelfToggleTag(this.dataset.tag); })
        .on('click', '#rs_panel .rs_shelf_addtag', shelfAddTag)
        .on('keydown', '#rs_panel .rs_shelf_newtag', e => { if (e.key === 'Enter') shelfAddTag(); })
        .on('click', '#rs_panel .rs_bin_list .rs_pz_card_btn', function () { binAct(this.closest('[data-id]').dataset.id, this.dataset.a); })
        .on('click', '#rs_panel .rs_bin .rs_chip', function () {
            bin.type = this.dataset.t;
            binRender();
        })
        .on('click', '#rs_panel .rs_ext_list [data-a]', function () { extAct(this.closest('[data-n]').dataset.n, this.dataset.a); })
        .on('input', '#rs_panel .rs_ext_q:not(.rs_ext_url)', function () {
            ext.q = this.value;
            extRenderList();
        })
        .on('click', '#rs_panel .rs_ext_add', extAdd)
        .on('click', '#rs_panel .rs_ext_all', extUpdateAll)
        .on('click', '#rs_panel .rs_ext_check', () => extCheck(true))
        .on('click', '#rs_panel .rs_ext_reload_btn', () => location.reload())
        .on('click', '#rs_panel .rs_home_card[data-a="persona"]', () => {
            home.personas = !home.personas;
            homeRender();
        })
        .on('click', '#rs_panel .rs_home_card[data-a="char"]', () => switchTarget(LOADERS.char))
        .on('click', '#rs_panel .rs_home_p', function () { homeUsePersona(this.dataset.p); })
        .on('input', '#rs_panel .rs_home_q', function () {
            home.q = this.value;
            homeList();
        })
        .on('click', '#rs_panel .rs_home_chat', function () {
            const f = this.dataset.file;
            if (!home.manage) return homeOpenChat(f);
            if (f === (ctx().getCurrentChatId?.() || '')) return toastr.info('正在聊的存档不能删，先切到别的存档');
            if (home.sel.has(f)) home.sel.delete(f);
            else home.sel.add(f);
            homeList();
        })
        .on('click', '#rs_panel .rs_home_mg', () => {
            home.manage = !home.manage;
            home.sel.clear();
            $('#rs_panel .rs_home_mg').text(home.manage ? '完成' : '管理');
            $('#rs_panel .rs_home_bar').prop('hidden', !home.manage);
            homeList();
        })
        .on('click', '#rs_panel .rs_home_all', () => {
            const cur = ctx().getCurrentChatId?.() || '';
            const q = home.q.trim().toLowerCase();
            const rows = (home.chats || []).filter(r => r.file !== cur && (!q || r.file.toLowerCase().includes(q) || r.last.toLowerCase().includes(q)));
            const all = rows.length && rows.every(r => home.sel.has(r.file));
            rows.forEach(r => (all ? home.sel.delete(r.file) : home.sel.add(r.file)));
            homeList();
        })
        .on('click', '#rs_panel .rs_home_del', homeDelete)
        .on('click', '#rs_panel .rs_cut_row', function () {
            const i = Number(this.dataset.i);
            if (!cut.sel.delete(i)) cut.sel.add(i);
            cut.text = cutRanges(cut.sel);
            $('#rs_panel .rs_cut_q').val(cut.text);
            cutMark();
        })
        .on('input', '#rs_panel .rs_cut_q', function () {
            cut.text = this.value;
            cut.sel = cutParse(this.value, ctx().chat?.length || 0);
            cutMark();
        })
        .on('keydown', '#rs_panel .rs_cut_q', e => {
            if (e.key === 'Enter' && cut.sel.size) $(`#rs_panel .rs_cut_row[data-i="${Math.min(...cut.sel)}"]`)[0]?.scrollIntoView({ block: 'center' });
        })
        .on('click', '#rs_panel .rs_cut_clear', () => {
            cut.sel.clear();
            cut.text = '';
            $('#rs_panel .rs_cut_q').val('');
            cutMark();
        })
        .on('click', '#rs_panel .rs_cut_del', cutDelete)
        .on('click', '#rs_panel .rs_home_go', function () { switchTarget(LOADERS[this.dataset.kind]); })
        .on('click', '#rs_panel .rs_toc_tag', function () { tocToggleTag(this.dataset.tag); })
        .on('click', '#rs_panel .rs_toc_field', function () { tocToggleField(this.dataset.k); })
        .on('click', '#rs_panel .rs_toc_auto', tocAutoReset)
        .on('change', '#rs_panel .rs_toc_sep', function () {
            const r = (settings().tocRules || []).find(x => x.tag === toc.pick);
            if (!r) return;
            r.sep = this.value.replace(/\s/g, '');
            delete r.roles;
            ctx().saveSettingsDebounced();
            tocRender();
        })
        .on('click', '#rs_panel .rs_toc_cfg', () => {
            toc.open = !toc.open;
            tocRender();
        })
        .on('input', '#rs_panel .rs_toc_q', function () {
            toc.q = this.value;
            $('#rs_panel .rs_toc_rows').html(tocRowsHtml());
        })
        .on('click', '#rs_panel .rs_toc_row', async function () {
            const f = Number(this.dataset.f);
            await closePanel(true);
            jumpTo(f);
        })
        .on('click', '#rs_panel .rs_ext_tabs span', function () {
            ext.tab = this.dataset.t;
            extRender();
        })
        .on('click', '#rs_panel .rs_ext .rs_lo_scan', loScan)
        .on('click', '#rs_panel .rs_ext .rs_lo_act', function () {
            const row = $(this).closest('.rs_lo_row')[0];
            loAct(this.dataset.a, row.dataset.src, row.dataset.key);
        })
        .on('click', '#rs_panel .rs_bin_clear', async () => {
            if (!(await askConfirm('清空回收站？里面的东西就真的找不回来了'))) return;
            await idbPut(BIN_KEY, []);
            binRender();
        })
        .on('click', '#rs_panel .rs_pz_schbtn', () => pzOpenSch(true))
        .on('click', '#rs_panel .rs_pz_sch_close', () => pzOpenSch(false))
        .on('click', '#rs_panel .rs_pz_sch_new', pzNewSch)
        .on('click', '#rs_panel .rs_pz_sch_row', function (e) {
            const b = $(e.target).closest('.rs_pz_card_btn')[0];
            pzSchAct(Number(this.dataset.i), b ? b.dataset.a : 'apply');
        })
        .on('click', '#rs_panel .rs_pz_cats .rs_chip', function () {
            const side = this.parentElement.dataset.side;
            pz.catf[side] = this.dataset.c;
            pzRenderList(side);
            pzFitCards();
            $(`#rs_panel .rs_pz_${side}_list`).scrollTop(0);
        })
        .on('click', '#rs_panel .rs_pz_src_list > .rs_pz_item, #rs_panel .rs_pz_tgt_list > .rs_pz_item', function (e) { pzTapItem(this, e.target); })
        .on('click', '#rs_panel .rs_pz_pick_list > .rs_pz_item', function (e) { pzPickTap(this, !$(e.target).closest('.rs_pz_pickit').length); })
        .on('click', '#rs_panel .rs_pz_pos', () => pzOpenPick(true))
        .on('click', '#rs_panel .rs_pz_pick_close', () => pzOpenPick(false))
        .on('beforeinput', '#rs_panel .rs_pz_ct', function (e) {
            const inputType = e.originalEvent?.inputType;
            if (inputType) pzTextEdits.set(this, { value: this.value, start: this.selectionStart, end: this.selectionEnd, inputType });
        })
        .on('compositionstart', '#rs_panel .rs_pz_cf', function () {
            composingFields.add(this);
            clearTimeout(pz.cmpTimer);
        })
        .on('compositionend', '#rs_panel .rs_pz_cf', function () {
            composingFields.delete(this);
            pzScheduleCard(this);
        })
        .on('input', '#rs_panel .rs_pz_cf', function (e) { pzCardInput(this, e.originalEvent); })
        .on('change', '#rs_panel .rs_pz_cf', function () { pzCardDone(this); })
        .on('copy', '#rs_panel .rs_pz_ct', function (e) { pzCopyQuote(this, e.originalEvent); })
        .on('paste', '#rs_panel .rs_pz_ct', function (e) { pzPasteQuote(this, e.originalEvent); })
        .on('click select', '#rs_panel .rs_pz_ct', function () { if (!this.readOnly) pzSentenceMenu(this); })
        .on('click', '#rs_panel .rs_pz_library_del', function () { pzDeleteLibrarySentence(this); })
        .on('click', '#rs_panel .rs_pz_library_edit', async function () {
            const id = pzEntryOf('src', this.closest('.rs_pz_item').dataset.k)?.libId;
            const item = id && (await getLib()).find(x => x.id === id);
            if (item) pzLibNew(item);
        })
        .on('click', '#rs_panel .rs_pz_library_insert', function () { pzInsertLibrarySentence(this); })
        .on('click', '#rs_panel .rs_pz_card .rs_pz_card_btn, #rs_panel .rs_pz_entry_collect', function () { pzCardAct(this); })
        .on('click', '#rs_panel .rs_pz_insert', () => pzInsert())
        .on('click', '#rs_panel .rs_pz_replace', () => pzInsert(null, 'replace'))
        .on('click', '#rs_panel .rs_rx_scope', () => rxOpenPick('scope'))
        .on('click', '#rs_panel .rs_rx_tabs span', function () { rxSetType(this.dataset.t); })
        .on('click', '#rs_panel .rs_rx_bmove', () => rxOpenPick('bmove'))
        .on('click', '#rs_panel .rs_rx_move', () => rxOpenPick('move'))
        .on('click', '#rs_panel .rs_rx_pick_close', rxClosePick)
        .on('input', '#rs_panel .rs_rx_pick_q', rxRenderPick)
        .on('click', '#rs_panel .rs_rx_pick_list > .rs_pz_item', function () { rxPickTap(this); })
        .on('change', '#rs_panel .rs_rx_file', function () {
            const fs = [...(this.files || [])];
            this.value = '';
            if (fs.length) rxImport(fs);
        })
        .on('input', '#rs_panel .rs_rx_q', rxRender)
        .on('click', '#rs_panel .rs_rx_add', () => rxOpenEd(null))
        .on('click', '#rs_panel .rs_rx_undo', () => rxStep(true))
        .on('click', '#rs_panel .rs_rx_redo', () => rxStep(false))
        .on('click', '#rs_panel .rs_rx_save', rxSave)
        .on('click', '#rs_panel .rs_rx_fix', fmtScanChat)
        .on('click', '#rs_panel .rs_rx_list .rs_pz_row', function (e) {
            if ($(e.target).closest('.rs_drag').length) return;
            if ($(e.target).closest('.rs_cb_hit').length) return rxToggleSel(this.dataset.k);
            if ($(e.target).closest('.rs_rx_toggle').length) return rxToggle(this.dataset.k);
            rxOpenEd(this.dataset.k);
        })
        .on('click', '#rs_panel .rs_rx_all', rxSelectAll)
        .on('click', '#rs_panel .rs_rx_bdel', rxDeleteSel)
        .on('click', '#rs_panel .rs_rx_bclear', () => {
            rx.sel.clear();
            rxRender();
        })
        .on('click', '#rs_panel .rs_rx_form .rs_chips > .rs_chip', function () {
            $(this).toggleClass('rs_on');
            rxTest();
        })
        .on('compositionstart', '#rs_panel .rs_rx_f, #rs_panel .rs_rx_test', function () {
            composingFields.add(this);
            clearTimeout(rxTestTimer);
            clearTimeout(rx.pvTimer);
        })
        .on('compositionend input', '#rs_panel .rs_rx_f, #rs_panel .rs_rx_test', function (e) {
            if (e.type === 'compositionend') composingFields.delete(this);
            if (composingFields.has(this) || e.originalEvent?.isComposing) return;
            clearTimeout(rxTestTimer);
            clearTimeout(rx.pvTimer);
            rxTestTimer = setTimeout(rxTest, 250);
        })
        .on('click', '#rs_panel .rs_rx_view span', function () {
            settings().rxView = this.dataset.v;
            ctx().saveSettingsDebounced();
            rxTest();
        })
        .on('click', '#rs_panel .rs_rx_usemes', () => {
            const chat = ctx().chat || [];
            const m = [...chat].reverse().find(x => !x.is_user && !x.is_system) || chat[chat.length - 1];
            if (!m) return toastr.info('聊天里还没有楼层');
            $('#rs_panel .rs_rx_test').val(String(m.mes ?? ''));
            rxTest();
        })
        .on('input', '#rs_panel .rs_rx_reptext', () => {
            if (rt.tool === 'find') rtFindRender(false);
        })
        .on('change', '#rs_panel .rs_rx_reptext', () => {
            rtRefresh();
            if (rt.tool === 'img' || rt.tool === 'color') rtTbox();
        })
        .on('scroll', '#rs_panel .rs_rx_reptext', function () { $(this).siblings('.rs_rx_hl').scrollTop(this.scrollTop); })
        .on('click', '#rs_panel .rs_rx_tool', function () { rtTool(this.dataset.t); })
        .on('input', '#rs_panel .rs_rx_fq', () => {
            rt.fi = 0;
            rtFindRender(true);
        })
        .on('keydown', '#rs_panel .rs_rx_fq', e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            rtFindAct(e.shiftKey ? 'prev' : 'next');
        })
        .on('click', '#rs_panel .rs_rx_fx', function () { rtFindAct(this.dataset.x); })
        .on('change', '#rs_panel .rs_rx_irow:not(.rs_ty_asset_image) .rs_rx_iu', function () { rtImgSet(this.closest('.rs_rx_irow'), this.value); })
        .on('keydown', '#rs_panel .rs_rx_irow:not(.rs_ty_asset_image) .rs_rx_iu', function (e) {
            if (e.key === 'Enter') this.blur();
        })
        .on('click', '#rs_panel .rs_rx_iupload', function () {
            this.closest('.rs_rx_irow').querySelector('.rs_rx_ifile').click();
        })
        .on('change', '#rs_panel .rs_rx_ifile', function () {
            const file = this.files?.[0];
            this.value = '';
            rtImgUpload(this.closest('.rs_rx_irow'), file);
        })
        .on('click', '#rs_panel .rs_rx_ipaste', function () { rtImgPaste(this.closest('.rs_rx_irow')); })
        .on('click', '#rs_panel .rs_rx_crow .rs_rx_sw', function () { rtColorPick(this.closest('.rs_rx_crow')); })
        .on('click', '#rs_panel .rs_bz_tabs span', function () {
            bz.tab = this.dataset.t;
            bz.open = null;
            lib.list = false;
            lib.ed = null;
            settings().bzTab = bz.tab;
            ctx().saveSettingsDebounced();
            $('#rs_panel .rs_bz_main').empty();
            bzRender();
        })
        .on('click', '#rs_panel .rs_bz_undo', () => bzStep(true))
        .on('click', '#rs_panel .rs_bz_redo', () => bzStep(false))
        .on('click', '#rs_panel .rs_bz_save', bzSave)
        .on('click', '#rs_panel .rs_bz_tothm', thUpdate)
        .on('click', '#rs_panel .rs_bz_half', bzToggleHalf)
        .on('input', '#rs_panel .rs_bz_q', function () {
            bz.q = this.value;
            clearTimeout(bz.qt);
            bz.qt = setTimeout(bzListRender, 150);
        })
        .on('click', '#rs_panel .rs_bz_sec', function (e) {
            const name = this.dataset.s;
            if ($(e.target).closest('.rs_bz_sectog').length) return bzSecToggle(name);
            flip(bz.secOpen, name);
            bzListRender();
        })
        .on('click', '#rs_panel .rs_bz_row', function (e) {
            if ($(e.target).closest('.rs_bz_tog').length) return bzToggle(this.dataset.g);
            bzOpenGroup(this.dataset.g);
        })
        .on('click', '#rs_panel .rs_bz_new', bzNew)
        .on('click', '#rs_panel .rs_bz_back', () => {
            bz.open = null;
            bzRender();
        })
        .on('click', '#rs_panel .rs_bz_edtog', () => bzToggle(bz.open))
        .on('change', '#rs_panel .rs_bz_name', function () { bzRename(this.value); })
        .on('keydown', '#rs_panel .rs_bz_name', function (e) {
            if (e.key === 'Enter') this.blur();
        })
        .on('click', '#rs_panel .rs_bz_parts span', function () {
            bz.part = Number(this.dataset.k);
            bzEdRender();
        })
        .on('input', '#rs_panel .rs_bz_ta', bzEdInput)
        .on('click', '#rs_panel .rs_bz_acts .rs_pz_card_btn', function () {
            if (lib.ed) libEdAct(this.dataset.a);
            else bzEdAct(this.dataset.a);
        })
        .on('click', '#rs_panel .rs_bz_mergebox .rs_chip', function () { bzMergeInto(this.dataset.g); })
        .on('input', '#rs_panel .rs_bz_rq', function () {
            bz.rq = this.value;
            clearTimeout(bz.qt);
            bz.qt = setTimeout(bzRootRender, 150);
        })
        .on('click', '#rs_panel .rs_bz_vsw', function () {
            const row = this.closest('.rs_bz_var');
            const x = bzVars().find(y => y.key === row.dataset.n);
            if (!x) return;
            const hex = x.d.value.trim().startsWith('#');
            bz.varLive = false;
            cpOpen(x.d.value, {
                onInput: c => {
                    bzVarSet(row.dataset.n, rtFormat(hex ? 'hex' : 'rgb', c), true);
                    bzVarRow(row);
                },
                onDone: () => { bz.varLive = false; },
            });
        })
        .on('click', '#rs_panel .rs_bz_vcsw', function () {
            const row = this.closest('.rs_bz_var');
            const sw = this;
            const ci = Number(this.dataset.ci);
            const x = bzVars().find(y => y.key === row.dataset.n);
            const hit = x && rtColorHits(x.d.value)[ci];
            if (!hit) return;
            bz.varLive = false;
            cpOpen(hit.s, {
                onInput: c => {
                    const cur = bzVars().find(y => y.key === row.dataset.n)?.d.value || '';
                    const hits = rtColorHits(cur);
                    if (!hits[ci]) return;
                    bzVarSet(row.dataset.n, rtSwap(cur, hits, [ci], rtFormat(hit.s.startsWith('#') ? 'hex' : 'rgb', c)), true);
                    sw.style.setProperty('--c', rtFormat('rgb', c));
                    bzVarRow(row);
                },
                onDone: () => { bz.varLive = false; },
            });
        })
        .on('input', '#rs_panel .rs_bz_vr', function () {
            const row = this.closest('.rs_bz_var');
            bzVarSet(row.dataset.n, `${+Number(this.value).toFixed(3)}${this.dataset.u}`, true);
            bzVarRow(row);
        })
        .on('change', '#rs_panel .rs_bz_vr', () => { bz.varLive = false; })
        .on('change', '#rs_panel .rs_bz_vin', function () {
            const row = this.closest('.rs_bz_var');
            bz.varLive = false;
            if (bzVarSet(row.dataset.n, this.value.trim())) bzRootRender();
        })
        .on('keydown', '#rs_panel .rs_bz_vin, #rs_panel .rs_bz_nv', function (e) {
            if (e.key === 'Enter' && this.tagName !== 'TEXTAREA') this.blur();
        })
        .on('click', '#rs_panel .rs_bz_vimg', function () { bzVarImgMenu(this.closest('.rs_bz_var').dataset.n); })
        .on('click', '#rs_panel .rs_bz_addv', () => {
            if (bzVarAdd($('#rs_panel .rs_bz_nn').val(), $('#rs_panel .rs_bz_nv').val())) $('#rs_panel .rs_bz_nn, #rs_panel .rs_bz_nv').val('');
        })
        .on('click', '#rs_panel .rs_bz_theme', () => {
            bz.themeAdd = !bz.themeAdd;
            bzRootRender();
        })
        .on('click', '#rs_panel .rs_ty_sw', function () { tyPickColor(this); })
        .on('input', '#rs_panel .rs_ty_bubble', function () {
            this.nextElementSibling.textContent = `${this.value}%`;
            if (!tyBubbleLive(this.dataset.r, Number(this.value))) this.value = '100';
        })
        .on('change', '#rs_panel .rs_ty_bubble', function () {
            document.documentElement.style.removeProperty(`--rsty-bubble-${this.dataset.r}`);
            bz.varLive = false;
            tyBubble(this.dataset.r, Number(this.value), false);
            bzRender();
        })
        .on('click', '#rs_panel .rs_ty_bubble_clr', function () {
            bz.varLive = false;
            tyBubble(this.dataset.r, 100, false);
            bzRender();
        })
        .on('click', '#rs_panel .rs_ty_clr', function () {
            bz.varLive = false;
            tySet(this.dataset.k, '');
            bzRender();
        })
        .on('click', '#rs_panel .rs_ty_asset_color', function () { tyCssAssetColor(this); })
        .on('click', '#rs_panel .rs_ty_peek', function () { tyShow(this); })
        .on('click', '#rs_panel .rs_ty_asset_link', function () {
            const input = this.closest('.rs_ty_asset_image').querySelector('.rs_rx_iu');
            const url = tyImageUrl(input.value);
            if (!url) {
                input.focus();
                return toastr.warning('请先填入新图片链接');
            }
            const target = tyCssTarget(input, 'image');
            if (tyCssAssetApply(target, url)) tyCssAssetRefresh(target);
        })
        .on('keydown', '#rs_panel .rs_ty_asset_image .rs_rx_iu, #rs_panel .rs_ty_rule_value', function (e) {
            if (e.key !== 'Enter' || e.originalEvent?.isComposing) return;
            e.preventDefault();
            this.parentElement.querySelector('.rs_ty_asset_link, .rs_ty_rule_apply')?.click();
        })
        .on('click', '#rs_panel .rs_ty_rule_apply', function () { tyCssRuleApply(this.closest('.rs_ty_rule')); })
        .on('click', '#rs_panel .rs_ty_asset_upload', function () {
            this.closest('.rs_ty_asset_image').querySelector('.rs_ty_asset_file').click();
        })
        .on('change', '#rs_panel .rs_ty_asset_file', function () { tyCssAssetUpload(this); })
        .on('click', '#rs_panel .rs_ty_image_apply', function () {
            const url = tyImageUrl($(this).siblings('.rs_ty_image_url').val());
            if (!url) return toastr.warning('请输入 HTTP(S) 图片链接或站内图片路径');
            tyApplyImage(url);
        })
        .on('click', '#rs_panel .rs_ty_image_upload', function () {
            $(this).siblings('.rs_ty_image_file').trigger('click');
        })
        .on('change', '#rs_panel .rs_ty_image_file', function () {
            const file = this.files?.[0];
            this.value = '';
            tyUploadImage(file, this);
        })
        .on('click', '#rs_panel .rs_ty_tri', function () { tyTri(this); })
        .on('click', '#rs_panel .rs_ty_mark', function () { tyMark(this); })
        .on('click', '#rs_panel .rs_tf_dec, #rs_panel .rs_tf_inc', function () {
            const k = this.closest('.rs_tf_step').dataset.k;
            bz.varLive = false;
            tyStepBy(k, this.classList.contains('rs_tf_inc') ? 1 : -1);
            tyStepShow(k);
        })
        .on('change', '#rs_panel .rs_tf_val', function () {
            const k = this.closest('.rs_tf_step').dataset.k;
            bz.varLive = false;
            const v = this.value.trim();
            tyStepSet(k, v === '' ? NaN : parseFloat(v));
            tyStepShow(k);
        })
        .on('click', '#rs_panel .rs_tf_reset', function (e) {
            e.stopImmediatePropagation();
            const k = this.dataset.k;
            bz.varLive = false;
            tySet(k, '');
            if (k === 'indent') setTimeout(indentSplitAll, 50);
            tyStepShow(k);
        })
        .on('keydown', '#rs_panel .rs_tf_val', function (e) { if (e.key === 'Enter') this.blur(); })
        .on('pointerdown', '#rs_panel input[type="range"]', rangeDrag)
        .on('change', '#rs_panel .rs_tf_use', function () {
            bz.varLive = false;
            tySet(this.dataset.k, this.value ? `"${this.value}"` : '');
        })
        .on('click', '#rs_panel .rs_tf_addbtn', () => tfAdd($('#rs_panel .rs_tf_url').val()))
        .on('click', '#rs_panel .rs_tf_del', async function () {
            if (await askConfirm(`删掉字体「${this.dataset.n}」？保存之前都能撤回`)) tfDel(this.dataset.n);
        })
        .on('change', '#rs_panel .rs_tf_file', function () {
            tfUpload(this.files?.[0]);
            this.value = '';
        })
        .on('click', '#rs_panel .rs_lib_open', () => {
            lib.list = true;
            $('#rs_panel .rs_bz_main').empty();
            bzRender();
        })
        .on('click', '#rs_panel .rs_lib_back', () => {
            lib.list = false;
            $('#rs_panel .rs_bz_main').empty();
            bzRender();
        })
        .on('click', '#rs_panel .rs_lib_new', () => {
            lib.ed = 'new';
            bzRender();
        })
        .on('input', '#rs_panel .rs_bz_main .rs_lib_q', function () {
            lib.q = this.value;
            clearTimeout(bz.qt);
            bz.qt = setTimeout(libListRender, 150);
        })
        .on('click', '#rs_panel .rs_lib_cats .rs_chip', function () {
            lib.cat = this.dataset.c;
            libListRender();
        })
        .on('click', '#rs_panel .rs_lib_row', function () {
            lib.ed = this.dataset.id;
            bzRender();
        })
        .on('click', '#rs_panel .rs_lib_edback', () => {
            lib.ed = null;
            bzRender();
        })
        .on('click', '#rs_panel .rs_lib_into .rs_chip', function () { libInsert(this.dataset.g); })
        .on('input', '#rs_panel .rs_th_q', function () {
            th.q = this.value;
            clearTimeout(bz.qt);
            bz.qt = setTimeout(() => thRender(), 150);
        })
        .on('click', '#rs_panel .rs_th_row .rs_pz_card_btn', function () {
            const n = this.closest('.rs_th_row').dataset.n;
            if (this.dataset.a === 'use') thUse(n);
            else if (this.dataset.a === 'more') thMore(n);
            else thDel(n);
        })
        .on('click', '#rs_panel .rs_th_upd', thUpdate)
        .on('click', '#rs_panel .rs_th_import', () => thImport(ioPick('.json,application/json', true)))
        .on('click', '#rs_panel .rs_bz_themebox .rs_chip', function () {
            if (this.classList.contains('rs_off')) return toastr.info('已经加过了');
            bzVarAdd(this.dataset.v, this.dataset.c || '#888888', true);
        })
        .on('click', '#rs_panel .rs_rx_ed_act', function () { rxEdAct(this.dataset.a); })
        .on('change', '#rs_panel .rs_pz_tgt', function () { pzChangeTarget(this.value); })
        .on('click', '#rs_panel .rs_pz_use', pzUsePreset)
        .on('click', '#rs_panel .rs_pz_more', pzMore)
        .on('click', '#rs_panel .rs_pz_undo', () => pzStep(true))
        .on('click', '#rs_panel .rs_pz_redo', () => pzStep(false))
        .on('click', '#rs_panel .rs_pz_save', pzSave)
        .on('click', '#rs_wand_open', () => {
            $('#extensionsMenu').hide();
            openFromBall();
        })
        .on('click', '#rs_panel .rs_ball_toggle', () => setBallVisible(!settings().ball))
        .on('pointerdown', '#chat .mes_text', onMessageDown)
        .on('pointerup', '#chat .mes_text', onMessageUp)
        .on('pointercancel', '#chat .mes_text', () => { tapDown = null; })
        .on('pointerdown', '.rs_inline_btn', e => e.preventDefault())
        .on('click', '.rs_inline_btn', function (e) {
            e.stopPropagation();
            if (!tap) return;
            const act = this.dataset.act;
            if (act === 'ok') confirmInlineEdit();
            else if (act === 'cancel') inlineCancel();
            else if (act === 'undo') inlineUndo();
            else if (act === 'redo') inlineRedo();
            else if (act === 'all') {
                tap.ta.focus();
                tap.ta.setSelectionRange(0, tap.ta.value.length);
            }
            else if (act === 'copy') {
                const ta = tap.ta;
                copyText(ta.selectionEnd > ta.selectionStart ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : ta.value);
            }
        })
        .on('input', '.rs_inline_ta', () => {
            if (!tap) return;
            fitInline();
            clearTimeout(tap.timer);
            tap.timer = setTimeout(inlineSnap, INLINE_UNDO_PAUSE);
            updateInlineButtons();
        })
        .on('keydown', '.rs_inline_ta', e => {
            if (e.key === 'Escape') inlineCancel();
        })
        .on('click', '#chat .rs_vchip_arrow', function (e) {
            e.stopPropagation();
            closeVersionMenu();
            const id = Number($(this).closest('.rs_vchip').attr('data-id'));
            const m = ctx().chat[id];
            switchVersion(id, (Number.isInteger(m.swipe_id) ? m.swipe_id : 0) + Number(this.dataset.d));
        })
        .on('click', '#chat .rs_vchip_num', function (e) {
            e.stopPropagation();
            const id = Number($(this).closest('.rs_vchip').attr('data-id'));
            if ($('#rs_vmenu').attr('data-id') === String(id)) closeVersionMenu();
            else openVersionMenu(id, this);
        })
        .on('click', '#rs_vmenu .rs_vmenu_item', function () {
            if (this.dataset.file) {
                openBranch(this.dataset.file);
                return;
            }
            if (this.dataset.i === undefined) {
                closeVersionMenu();
                return;
            }
            const id = Number($('#rs_vmenu').attr('data-id'));
            closeVersionMenu();
            switchVersion(id, Number(this.dataset.i));
        })
        .on('click', '#chat .rs_bchip', function (e) {
            e.stopPropagation();
            const id = Number(this.getAttribute('data-id'));
            if ($('#rs_vmenu').attr('data-branch') === String(id)) closeVersionMenu();
            else openBranchMenu(id, this);
        })
        .on('pointerdown', e => {
            if ($('#rs_vmenu').length && !$(e.target).closest('#rs_vmenu, .rs_vchip, .rs_bchip').length) closeVersionMenu();
        })
        .on('click', '.rs_fav_btn', function () {
            favToggle(Number($(this).closest('.mes').attr('mesid')));
        })
        .on('click', '#rs_panel .rs_fav_row', function () {
            fav.open = this.dataset.id;
            favRender();
        })
        .on('click', '#rs_panel .rs_fav_back', async () => {
            const memo = $('#rs_panel .rs_fav_memo');
            if (memo.length) {
                clearTimeout(fav.nt);
                await favSaveNote(fav.open, memo.val());
            }
            fav.open = null;
            favRender();
        })
        .on('click', '#rs_panel .rs_fav_act', function () { favAct(this.dataset.a); })
        .on('click', '#rs_panel .rs_fav_list details[data-fav-group] > summary', function (e) {
            e.preventDefault();
            const group = this.parentElement;
            group.open = !group.open;
            if (!fav.q) fav.groups.set(group.dataset.favGroup, group.open);
        })
        .on('input', '#rs_panel .rs_fav_memo', function () {
            const id = fav.open;
            const note = this.value;
            clearTimeout(fav.nt);
            fav.nt = setTimeout(() => favSaveNote(id, note), FAV_NOTE_MS);
        })
        .on('blur', '#rs_panel .rs_fav_memo', function () {
            clearTimeout(fav.nt);
            favSaveNote(fav.open, this.value);
        })
        .on('click', '#rs_panel .rs_gen_list_pane details[data-chat-group] > summary', function (e) {
            e.preventDefault();
            const group = this.parentElement;
            group.open = !group.open;
            gen.chatGroups.set(group.dataset.chatGroup, group.open);
        })
        .on('click', '#rs_panel .rs_gen_row', function () {
            gen.open = this.dataset.id;
            gen.keyword = '';
            gen.view = gen.view === 'stats' ? 'stats' : 'group';
            gen.presetPreview = null;
            gen.groups.clear();
            gen.searchClosed.clear();
            gen.exp.clear();
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_back', () => {
            gen.open = null;
            genRender();
        })
        .on('input', '#rs_panel .rs_gen_search', function () {
            gen.keyword = this.value;
            gen.searchClosed.clear();
            const r = genAll().find(x => x.id === gen.open);
            if (r) $(this).closest('.rs_gen_scroll').find('.rs_gen_groups').html(genDetailHtml(r));
        })
        .on('click', '#rs_panel .rs_gen_group', function () {
            const src = this.dataset.source;
            const wasOpen = this.getAttribute('aria-expanded') === 'true';
            if (gen.keyword.trim()) {
                if (wasOpen) gen.searchClosed.add(src);
                else gen.searchClosed.delete(src);
            } else if (wasOpen) gen.groups.delete(src);
            else gen.groups.add(src);
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_item', function (e) {
            if ($(e.target).closest('.rs_gen_body').length) return;
            const k = this.dataset.k;
            if (gen.exp.has(k)) gen.exp.delete(k);
            else gen.exp.add(k);
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_jump', () => genAct('jump'))
        .on('click', '#rs_panel .rs_gen_expall', () => {
            const r = genAll().find(x => x.id === gen.open);
            if (!r) return;
            if (gen.exp.size) {
                gen.groups.clear();
                gen.exp.clear();
            } else {
                for (const src of GEN_SOURCE_ORDER) gen.groups.add(src);
                r.parts.forEach((p, i) => {
                    gen.groups.add(genSource(p.src));
                    gen.exp.add(`${r.id}:p${i}`);
                });
                r.wi.forEach((_, idx) => {
                    gen.exp.add(`${r.id}:w${idx}`);
                });
            }
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_stats_btn', () => {
            gen.view = gen.view === 'stats' ? 'group' : 'stats';
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_st_row', function () {
            gen.view = 'group';
            gen.keyword = '';
            gen.groups.add(this.dataset.src);
            if (this.dataset.k) gen.exp.add(this.dataset.k);
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_order', () => {
            gen.view = gen.view === 'group' ? 'order' : gen.view === 'order' ? 'raw' : 'group';
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_compare', async () => {
            const recordId = gen.open;
            const live = await pzLive(await pzPM());
            if (gen.open !== recordId) return;
            gen.presetPreview = new Map((live?.prompts || []).map(p => [p.identifier, p]));
            genRender();
        })
        .on('click', '#rs_panel .rs_gen_copy', () => genAct('copy'))
        .on('click', '#rs_panel .rs_api_row', function (e) {
            const p = apiList().find(x => x.id === this.dataset.id);
            if (!p) return;
            if ($(e.target).closest('.rs_api_edit').length) {
                api.ed = p.id;
                api.draft = null;
                api.models = null;
                return apiRender();
            }
            apiUse(p);
        })
        .on('click', '#rs_panel .rs_api_back', () => {
            api.ed = null;
            api.draft = null;
            apiRender();
        })
        .on('click', '#rs_panel .rs_api .rs_bz_acts .rs_pz_card_btn', function () { apiAct(this.dataset.a); })
        .on('click', '#rs_panel .rs_api_eye', function () {
            $(this).siblings('input').toggleClass('rs_show');
            $(this).toggleClass('fa-eye fa-eye-slash');
        })
        .on('click', '#rs_panel .rs_api_fetch', apiFetchModels)
        .on('change', '#rs_panel .rs_api_psel', async function () {
            const name = this.value;
            if (api.busy) return apiRender();
            if (await presetSwitch(name)) toastr.success(`现在用的是预设「${name}」`);
            apiRender();
        })
        .on('change', '#rs_panel .rs_api_mlist', function () {
            if (this.value) $('#rs_panel .rs_api_f[data-f="model"]').val(this.value);
        })
        .on('change', '#rs_panel .rs_api_f[data-f="src"], #rs_panel .rs_api_f[data-f="auth"]', function () {
            const d = apiFormData();
            if (this.dataset.f === 'auth' || apiVx(d.src) !== apiVx(api.draft?.src ?? apiList().find(x => x.id === api.ed)?.src)) d.key = '';
            api.draft = d;
            api.models = null;
            apiRender();
        })
        .on('click', '#rs_panel .rs_api_filebtn', () => $('#rs_panel .rs_api_file').trigger('click'))
        .on('change', '#rs_panel .rs_api_file', async function () {
            const f = this.files?.[0];
            this.value = '';
            if (!f) return;
            $('#rs_panel .rs_api_json').val((await f.text()).trim()).trigger('input');
        })
        .on('input', '#rs_panel .rs_api_json', function () { $('#rs_panel .rs_api_jsontag').text(apiJsonTag(this.value)); })
        .on('input', '#rs_panel .rs_fav_q', function () {
            fav.q = this.value;
            clearTimeout(fav.qt);
            fav.qt = setTimeout(favRender, 200);
        })
        .on('pointerdown', '#rs_overlay', function (e) {
            this.dataset.downOnSelf = e.target === this ? '1' : '';
        })
        .on('click', '#rs_overlay', function (e) {
            if (e.target === this && this.dataset.downOnSelf === '1') closePanel();
        })
        .on('click', '#rs_panel .rs_close', () => closePanel())
        .on('click', '#rs_overlay.rs_side', function (e) { if (e.target === this) closePanel(); })
        .on('change', '#rs_panel .rs_ref', function () {
            state.ref = Number(this.value);
            state.used = new Set();
            updateRefButtons();
            renderRef();
            renderBack();
            $('#rs_panel .rs_ref_pane').scrollTop(0);
        })
        .on('change', '#rs_panel .rs_pick', async function () {
            const pick = $(this).data('pick');
            const val = $(this).val();
            const prev = $(this).find('option[selected]').val();
            let ok = true;
            if (pick === 'char') ok = await switchTarget(() => charTarget(val, state.target.avatar));
            if (pick === 'charwho') ok = await switchTarget(() => charTarget(state.target.field?.startsWith('alt:') ? 'description' : state.target.field, val));
            if (pick === 'persona') ok = await switchTarget(() => personaTarget(val));
            if (pick === 'book') ok = await switchTarget(() => worldTarget(val));
            if (pick === 'entry') ok = await switchTarget(() => worldTarget(state.target.book, val));
            if (!ok && prev !== undefined) $(this).val(prev);
        })
        .on('click', '#rs_panel .rs_wi_toggle', toggleWorldEntry)
        .on('click', '#rs_panel .rs_wi_book', wiBookSheet)
        .on('click', '#rs_panel .rs_wi_find', wfindToggle)
        .on('click', '#rs_panel .rs_wi_scheme_toggle', () => wiSchemeSheet())
        .on('click', '#rs_panel .rs_wi_more', wiMore)
        .on('click', '#rs_panel .rs_wi_gbtn', () => { if (state.target?.kind === 'world') wiToggleGlobal(state.target.book); })
        .on('click', '#rs_panel .rs_wi_act', function () { wiEntryAct(this.dataset.a); })
        .on('input', '#rs_panel .rs_wfind_q', () => {
            clearTimeout(wfind.timer);
            wfind.timer = setTimeout(wfindRender, 150);
        })
        .on('click', '#rs_panel .rs_wfind_row', function () { wfindGo(this); })
        .on('click', '#rs_panel .rs_ver_add', saveAsVersion)
        .on('click', '#rs_panel .rs_ver_del', deleteVersion)
        .on('click', '#rs_panel .rs_ref_open_list', refSheet)
        .on('click', '#rs_panel .rs_snap_clear', clearSnaps)
        .on('click', '#rs_panel .rs_use', useRefWhole)
        .on('click', '#rs_panel .rs_s', function (e) {
            e.stopPropagation();
            onSentenceTap(this);
        })
        .on('click', '#rs_panel .rs_tb_btn', function (e) {
            e.stopPropagation();
            onToolbarAct(this.dataset.act);
        })
        .on('click', '#rs_panel .rs_ref_pane', clearSel)
        .on('focus', '#rs_panel .rs_body_text', function () { this.parentElement.classList.add('rs_focus'); })
        .on('blur', '#rs_panel .rs_body_text', function () {
            this.parentElement.classList.remove('rs_focus');
            renderBack();
        })
        .on('click', '#rs_panel .rs_body_changes', function () {
            state.showChanges = !state.showChanges;
            renderBack();
        })
        .on('click', '#rs_panel .rs_ref_fold', function () {
            const open = this.closest('#rs_panel').classList.toggle('rs_ref_open');
            this.setAttribute('aria-expanded', String(open));
            applySplitRatio();
        })
        .on('compositionstart', '#rs_panel .rs_body_text', function () {
            composingFields.add(this);
            clearTimeout(backTimer);
        })
        .on('compositionend', '#rs_panel .rs_body_text', function () {
            composingFields.delete(this);
            saveDraftSoon();
            scheduleBack();
        })
        .on('input', '#rs_panel .rs_body_text', onBodyInput)
        .on('click keyup select', '#rs_panel .rs_body_text', function () {
            state.caret = { s: this.selectionStart, e: this.selectionEnd };
        })
        .on('click', '#rs_panel .rs_undo', doUndo)
        .on('click', '#rs_panel .rs_redo', doRedo)
        .on('click', '#rs_panel .rs_save', onSave)
        .on('pointerdown', '#rs_panel .rs_grip', e => onGripDown(e.originalEvent, e.currentTarget))
        .on('pointermove', '#rs_panel .rs_grip', e => onGripMove(e.originalEvent))
        .on('pointerup pointercancel', '#rs_panel .rs_grip', onGripUp)
        .on('pointerdown', '#rs_panel .rs_drag', e => onDragDown(e.originalEvent, e.currentTarget))
        .on('pointermove', '#rs_panel .rs_drag', e => onDragMove(e.originalEvent))
        .on('pointerup pointercancel', '#rs_panel .rs_drag', onDragUp)
        .on('change', '#rs_panel .rs_kind', async function () {
            const prev = state.target?.kind;
            const ok = await switchTarget(LOADERS[this.value]);
            if (!ok && prev) $(this).val(prev);
        })
        .on('change', '#rs_panel .rs_tree_story_select', async function () {
            const t = state.target;
            const story = this.value;
            if (!t?.stories?.has(story)) return;
            if (t.dirty && !(await askConfirm('放弃未保存的分支备注？'))) {
                this.value = t.story;
                return;
            }
            if (state.target !== t) return;
            t.story = story;
            t.rows = t.stories.get(story);
            t.focus = Math.max(0, t.rows.findIndex(row => row.x.file === t.cur));
            t.dirty = false;
            const canvas = document.querySelector('#rs_panel .rs_tree_nodes');
            if (canvas) canvas.scrollLeft = canvas.scrollTop = 0;
            branchTreeRender(t);
        })
        .on('click', '#rs_panel .rs_tree_node', async function () {
            const t = state.target;
            const index = Number(this.dataset.index);
            if (!t?.rows?.[index] || t.focus === index) return;
            const scroll = this.closest('.rs_tree_nodes').scrollTop;
            if (t.dirty && !(await askConfirm('放弃未保存的分支备注？'))) return;
            if (state.target !== t) return;
            t.dirty = false;
            t.focus = index;
            branchTreeRender(t);
            const list = document.querySelector('#rs_panel .rs_tree_nodes');
            list.scrollTop = scroll;
            list.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        })
        .on('input', '#rs_panel .rs_tree_detail', () => { state.target.dirty = true; })
        .on('submit', '#rs_panel .rs_tree_detail', function (e) {
            e.preventDefault();
            const t = state.target;
            const file = t?.rows?.[t.focus]?.x.file;
            if (!file) return;
            const data = new FormData(this);
            const title = String(data.get('title')).trim();
            const note = String(data.get('note')).trim();
            const prefs = settings();
            const key = branchNoteKey(t, file);
            const notes = { ...prefs.branchNotes };
            const parent = String(data.get('parent') || '');
            const floorText = String(data.get('floor') || '');
            const floor = floorText === '' ? null : Number(floorText);
            if (parent && (!t.chats.some(x => x.file === parent) || !branchLinkValid(t.parents, file, parent))) return;
            if (floor !== null && (!Number.isSafeInteger(floor) || floor < 0)) return;
            if (title || note || parent || floor !== null) notes[key] = { title, note, parent, floor };
            else delete notes[key];
            prefs.branchNotes = notes;
            ctx().saveSettingsDebounced();
            t.dirty = false;
            refreshBranchTree(t);
            t.focus = t.rows.findIndex(row => row.x.file === file);
            const scroll = $('#rs_panel .rs_tree_nodes').scrollTop();
            branchTreeRender(t);
            $('#rs_panel .rs_tree_nodes').scrollTop(scroll);
            toastr.success('分支节点已保存');
        })
        .on('click', '#rs_panel .rs_tree_open', function () {
            const t = state.target;
            if (currentChar()?.avatar !== t.avatar || ctx().groupId) return toastr.warning('角色已切换，请重新打开分支管理');
            const file = t.rows?.[t.focus]?.x.file;
            if (file) openBranch(file).catch(() => toastr.error('无法打开这条聊天'));
        })
        .on('click', '#rs_panel .rs_bodyonly', () => {
            if (isDirty()) {
                toastr.info('先保存或撤回修改，再切换');
                return;
            }
            settings().editBodyOnly = !settings().editBodyOnly;
            ctx().saveSettingsDebounced();
            showTarget(msgTarget(state.target.id));
        })
        .on('click', '#rs_panel .rs_find_btn', () => {
            $('#rs_panel .rs_find_ex').val(settings().findExclude);
            toggleBox('find');
        })
        .on('input', '#rs_panel .rs_find_ex', function () {
            settings().findExclude = this.value;
            ctx().saveSettingsDebounced();
            renderBack();
        })
        .on('input', '#rs_panel .rs_find_q', renderBack)
        .on('keydown', '#rs_panel .rs_find_q', e => { if (e.key === 'Enter') findNext(); })
        .on('click', '#rs_panel .rs_find_next', findNext)
        .on('click', '#rs_panel .rs_find_one', replaceOne)
        .on('click', '#rs_panel .rs_find_all', replaceAll);

    document.addEventListener('selectionchange', () => {
        const ta = document.querySelector('#rs_panel .rs_body_text');
        if (ta && document.activeElement === ta) state.caret = { s: ta.selectionStart, e: ta.selectionEnd };
    });
}

const DRAG_THRESHOLD = 6;

function lastAiIndex() {
    const chat = ctx().chat;
    for (let i = chat.length - 1; i >= 0; i--) {
        if (!chat[i].is_user && !chat[i].is_system) return i;
    }
    return -1;
}

function clampBall(x, y) {
    const el = document.getElementById('rs_ball');
    const dock = settings().ballDock;
    const w = el?.offsetWidth || settings().ballSize;
    const h = el?.offsetHeight || settings().ballSize;
    return {
        x: dock === 'left' ? 0 : dock === 'right' ? Math.max(0, window.innerWidth - w) : Math.max(0, Math.min(x, window.innerWidth - w)),
        y: Math.min(Math.max(0, y), window.innerHeight - h),
    };
}

function placeBall(x, y) {
    const p = clampBall(x, y);
    $('#rs_ball').css({ left: p.x + 'px', top: p.y + 'px' });
    return p;
}

const BAR_ICONS = ['fa-pen-nib', 'fa-feather', 'fa-scissors', 'fa-code-branch', 'fa-star', 'fa-heart', 'fa-moon', 'fa-bookmark', 'fa-ghost', 'fa-cat', 'fa-music', 'fa-seedling'];

function barIconHtml(v) {
    const icon = String(v || '').trim();
    if (/^(data:image\/|https?:\/\/|\/)/.test(icon)) return `<img src="${escapeHtml(icon)}" alt="" draggable="false">`;
    const fa = icon.replace(/^fa-(solid|regular|brands)\s+/, '').replace(/^(?!fa-)/, 'fa-');
    return `<i class="fa-solid ${escapeHtml(/^fa-[\w-]+$/.test(fa) ? fa : 'fa-pen-nib')}"></i>`;
}

function renderBarButton() {
    $('#rs_barbtn').remove();
    const s = settings();
    if (!s.ball || s.ballSpot !== 'bar') return;
    const host = document.getElementById('leftSendForm');
    if (!host) return;
    const $b = $(`<div id="rs_barbtn" class="interactable" role="button" tabindex="0" title="打开重生成拼接">${barIconHtml(s.barIcon)}</div>`);
    const wand = document.getElementById('extensionsMenuButton');
    if (wand?.parentElement === host) $b.insertAfter(wand);
    else $b.appendTo(host);
    $b.on('click', () => openFromBall('home')).on('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        openFromBall('home');
    });
}

function renderBall() {
    $('#rs_ball').remove();
    updateBallToggle();
    renderBarButton();
    const s = settings();
    if (!s.ball || s.ballSpot === 'bar') return;

    const $b = $('<div id="rs_ball" role="button" tabindex="0" aria-label="打开插件首页" title="打开插件首页"></div>').appendTo('body');
    $b.css({ width: s.ballSize + 'px', height: s.ballSize + 'px', fontSize: Math.round(s.ballSize * 0.4) + 'px', opacity: lookNum('ballOpacity') / 100 });
    if (s.ballDock) {
        $b.addClass('rs_ball_docked').attr('data-edge', s.ballDock).attr('title', '选择插件面板，长按展开悬浮球').text(s.ballDock === 'left' ? '›' : '‹');
    } else if (s.ballImage && s.ballShape !== 'original') {
        $b.addClass('rs_ball_img').css('background-image', `url("${String(s.ballImage).replace(/"/g, '%22')}")`);
    } else if (s.ballImage) {
        $b.addClass('rs_ball_raw').css({ width: 'auto', height: 'auto' });
        $('<img>', { src: s.ballImage, draggable: false, alt: '' })
            .css({ maxWidth: s.ballSize + 'px', maxHeight: s.ballSize + 'px' })
            .on('load', () => placeBall($b[0].offsetLeft, $b[0].offsetTop))
            .appendTo($b);
    } else {
        $b.addClass('fa-solid fa-pen-nib');
    }

    const pos = s.ballPos || { x: window.innerWidth - s.ballSize - 12, y: window.innerHeight * 0.6 };
    placeBall(pos.x, pos.y);

    const el = $b[0];
    let drag = null;

    el.addEventListener('pointerdown', e => {
        drag = { sx: e.clientX, sy: e.clientY, l: el.offsetLeft, t: el.offsetTop, moved: false, long: false };
        drag.timer = setTimeout(() => {
            if (!drag || drag.moved) return;
            drag.long = true;
            const prefs = settings();
            const wasDocked = prefs.ballDock;
            prefs.ballDock = wasDocked ? '' : el.offsetLeft + el.offsetWidth / 2 < window.innerWidth / 2 ? 'left' : 'right';
            const x = el.offsetLeft + (wasDocked === 'right' ? el.offsetWidth - prefs.ballSize : 0);
            prefs.ballPos = { x, y: el.offsetTop };
            ctx().saveSettingsDebounced();
            renderBall();
        }, BALL_LONG_PRESS);
        el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', e => {
        if (!drag) return;
        const dx = e.clientX - drag.sx;
        const dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
            drag.moved = true;
            clearTimeout(drag.timer);
        }
        if (drag.moved) {
            placeBall(drag.l + dx, drag.t + dy);
        }
    });

    el.addEventListener('pointerup', () => {
        if (!drag) return;
        clearTimeout(drag.timer);
        const { moved, long } = drag;
        drag = null;
        if (long) return;
        if (moved) {
            settings().ballPos = { x: el.offsetLeft, y: el.offsetTop };
            ctx().saveSettingsDebounced();
            return;
        }
        openFromBall('home');
    });

    el.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        openFromBall('home');
    });

    el.addEventListener('pointercancel', () => {
        clearTimeout(drag?.timer);
        drag = null;
    });
    el.addEventListener('contextmenu', e => e.preventDefault());
}

const BALL_LONG_PRESS = 700;
const BAR_ICON_PX = 96;

function setBallVisible(on) {
    settings().ball = on;
    ctx().saveSettingsDebounced();
    $('#rs_ball_on').prop('checked', on);
    renderBall();
}

let selLock = null;

function selRelease(chat) {
    selLock?.classList.remove('rs_sel_mes');
    selLock = null;
    chat?.classList.remove('rs_selecting');
}

const imeField = el => el instanceof HTMLElement && (el.matches('textarea, [contenteditable=""], [contenteditable="true"]')
    || (el.matches('input') && /^(?:text|search|url|email|tel|number|password|)$/.test(el.type || '')));
const imeGuarded = el => settings().imeGuard && imeField(el) && !el.closest('#chat .mes');
let imeTap = 0;
let imeFocusAt = 0;

const IME_UNSTICK_MS = 300;

function installImeGuard() {
    if (HTMLElement.prototype.focus.rsIme) return;
    const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    if (!touch) return;
    const mark = () => { imeTap = Date.now(); };
    ['pointerdown', 'touchstart', 'keydown'].forEach(t => document.addEventListener(t, mark, { capture: true, passive: true }));
    const orig = HTMLElement.prototype.focus;
    const guarded = function (...args) {
        if (imeGuarded(this) && document.activeElement !== this && Date.now() - imeTap > 1200) return;
        return orig.apply(this, args);
    };
    guarded.rsIme = true;
    HTMLElement.prototype.focus = guarded;
    document.addEventListener('focusin', e => { if (imeField(e.target)) imeFocusAt = Date.now(); }, true);
    const origBlur = HTMLElement.prototype.blur;
    HTMLElement.prototype.blur = function (...args) {
        if (imeGuarded(this) && document.activeElement === this && this.getClientRects().length
            && Date.now() - imeFocusAt < 1000 && imeTap <= imeFocusAt) return;
        return origBlur.apply(this, args);
    };
    const drop = () => {
        const a = document.activeElement;
        if (settings().imeGuard && imeField(a) && !a.getClientRects().length) a.blur();
    };
    let unstick = 0;
    window.addEventListener('scroll', () => {
        if (!settings().imeGuard || (!window.scrollX && !window.scrollY)) return;
        clearTimeout(unstick);
        unstick = setTimeout(() => {
            if (imeField(document.activeElement)) return;
            if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
        }, IME_UNSTICK_MS);
    }, { passive: true });
    window.visualViewport?.addEventListener('resize', () => {
        if (settings().imeGuard && !imeField(document.activeElement) && (window.scrollX || window.scrollY)) window.scrollTo(0, 0);
    });
    document.addEventListener('pointerdown', drop, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
}

function guardSelection() {
    const chat = document.getElementById('chat');
    if (!chat) return;
    const sel = window.getSelection();
    const typing = document.activeElement?.matches?.('textarea, input, [contenteditable="true"]');
    if (typing || !settings().selectGuard || !sel?.rangeCount || sel.isCollapsed) return selRelease(chat);
    if (!selLock || !selLock.isConnected) {
        const node = sel.anchorNode;
        const mes = (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.('#chat .mes');
        if (!mes) return selRelease(chat);
        selLock = mes;
        mes.classList.add('rs_sel_mes');
        chat.classList.add('rs_selecting');
    }
    const box = selLock.querySelector('.mes_text') || selLock;
    const r = sel.getRangeAt(0);
    if (box.contains(r.startContainer) && box.contains(r.endContainer)) return;
    const full = document.createRange();
    full.selectNodeContents(box);
    const nr = r.cloneRange();
    if (r.compareBoundaryPoints(Range.START_TO_START, full) < 0) nr.setStart(full.startContainer, full.startOffset);
    if (r.compareBoundaryPoints(Range.END_TO_END, full) > 0) nr.setEnd(full.endContainer, full.endOffset);
    if (nr.collapsed || nr.compareBoundaryPoints(Range.START_TO_END, full) < 0 || nr.compareBoundaryPoints(Range.END_TO_START, full) > 0) return;
    sel.removeAllRanges();
    sel.addRange(nr);
}
const JUMP_SHOW_SCREENS = 1;
const JUMP_GAP_PX = 8;
const JUMP_FLASH_MS = 1600;
const JUMP_LOAD_WAIT_MS = 3000;
const HOLD_START_PX = 80;
const HOLD_JUMP_PX = 120;
const HOLD_FLING_PX = 400;
const HOLD_FLING_MS = 800;
const HOLD_AFTER_END_MS = 1500;
const LOCK_PROBE = 16;
const LOCK_PROBE_MIN = 4;
const LOCK_AT_PX = 60;
const scr = { gen: false, held: false, touch: false, userAt: 0, liftAt: 0, top: 0, raf: 0, endTimer: 0, anchor: null, fixRaf: 0, fixing: false, navAt: 0, backAt: 0, backN: 0 };

const anc = { id: null, top: 0, st: 0, raf: 0 };

function ancTake(el) {
    anc.id = null;
    if (!el || distBottom(el) < 30) return;
    const list = el.querySelectorAll('.mes');
    const ct = el.getBoundingClientRect().top;
    let lo = 0;
    let hi = list.length - 1;
    let hit = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].getBoundingClientRect().bottom > ct + 1) {
            hit = mid;
            hi = mid - 1;
        } else lo = mid + 1;
    }
    if (hit < 0) return;
    anc.id = list[hit].getAttribute('mesid');
    anc.top = list[hit].getBoundingClientRect().top - ct;
    anc.st = el.scrollTop;
}

function ancFix() {
    anc.raf = 0;
    const el = chatEl();
    if (!el || !anc.id || !settings().jumpGuard || scr.touch || (scr.held && scr.anchor)) return;
    if (el.scrollTop !== anc.st) return ancTake(el);
    const m = el.querySelector(`.mes[mesid="${anc.id}"]`);
    if (!m) return ancTake(el);
    const d = m.getBoundingClientRect().top - el.getBoundingClientRect().top - anc.top;
    if (Math.abs(d) > 1) {
        const was = el.scrollTop;
        el.scrollTop = was + d;
        if (el.scrollTop !== was) scr.fixing = true;
        scr.top = el.scrollTop;
    }
    anc.st = el.scrollTop;
}

const HOLD_VIEW_MS = 1500;

const view = { id: null, off: 0, bottom: true, raf: 0, holdTo: 0 };

function viewMeasure() {
    const el = chatEl();
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const m = document.elementFromPoint(r.left + r.width / 2, r.top + 2)?.closest?.('#chat .mes') || [...el.querySelectorAll('.mes')].find(x => x.getBoundingClientRect().bottom > r.top + 1);
    return { id: m?.getAttribute('mesid') || null, off: m ? m.getBoundingClientRect().top - r.top : 0, bottom: distBottom(el) < 30 };
}

function viewSave() {
    if (view.raf || Date.now() < view.holdTo) return;
    view.raf = requestAnimationFrame(() => {
        view.raf = 0;
        const v = viewMeasure();
        if (v) Object.assign(view, v);
    });
}

function holdView(v = viewMeasure()) {
    const el = chatEl();
    if (!el || !v || Date.now() < view.holdTo) return;
    const { bottom, id, off } = v;
    const end = Date.now() + HOLD_VIEW_MS;
    view.holdTo = end;
    const tick = () => {
        if (scr.touch || Date.now() > end) return;
        const was = el.scrollTop;
        if (bottom) el.scrollTop = el.scrollHeight;
        else {
            const t = id && el.querySelector(`.mes[mesid="${id}"]`);
            if (t) {
                const d = t.getBoundingClientRect().top - el.getBoundingClientRect().top - off;
                if (Math.abs(d) > 1) el.scrollTop = was + d;
            }
        }
        if (el.scrollTop !== was) {
            scr.fixing = true;
            scr.top = el.scrollTop;
            anc.id = null;
        }
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

function chatEditing() {
    const a = document.activeElement;
    return !!(a && a.tagName === 'TEXTAREA' && a.closest('#chat')) || !!document.querySelector('#chat .edit_textarea');
}

function ancSoon() {
    if (!anc.raf && anc.id) anc.raf = requestAnimationFrame(ancFix);
}

function scrNav(e) {
    const t = e?.target;
    if (!t || (t instanceof Element && (imeField(t) || t.closest?.('.mes_text')))) return;
    scr.navAt = Date.now();
}

function scrJumped(el, now) {
    if (!settings().jumpGuard || scr.touch || now - scr.navAt < 1500) return false;
    const up = scr.top - el.scrollTop;
    if (up < Math.max(el.clientHeight * 1.5, 1200)) return false;
    if (now - scr.backAt > 2000) scr.backN = 0;
    if (scr.backN >= 3) return false;
    scr.backN++;
    scr.backAt = now;
    const want = scr.top;
    scr.fixing = true;
    el.scrollTop = want;
    return true;
}

function scrAnchorTake() {
    const el = chatEl();
    scr.anchor = null;
    if (!el || !document.caretRangeFromPoint) return;
    const r = el.getBoundingClientRect();
    const cr = document.caretRangeFromPoint(r.left + r.width / 2, r.top + Math.min(LOCK_AT_PX, r.height / 3));
    const node = cr?.startContainer;
    if (node?.nodeType !== 3 || !el.contains(node)) return;
    const mes = node.parentElement?.closest('.mes');
    const text = node.nodeValue;
    const at = text.search(/\S/);
    if (!mes || at < 0) return;
    const probe = text.replace(HOLD_SKIP_ALL, '').slice(0, LOCK_PROBE);
    if (probe.length < LOCK_PROBE_MIN) return;
    const rg = document.createRange();
    rg.setStart(node, at);
    rg.setEnd(node, at + 1);
    const box = rg.getBoundingClientRect();
    if (!box.height) return;
    const mt = mes.getBoundingClientRect().top;
    scr.anchor = { id: mes.getAttribute('mesid'), probe, rel: box.top - mt, top: box.top - r.top };
}

function scrAnchorFix() {
    scr.fixRaf = 0;
    const a = scr.anchor;
    const el = chatEl();
    if (!a || !el || !scr.held || scr.touch) return;
    const mes = el.querySelector(`.mes[mesid="${a.id}"]`);
    if (!mes) return;
    const top = textTopIn(mes, a.probe, a.rel, mes.getBoundingClientRect().top);
    if (top === null) return;
    const d = top - el.getBoundingClientRect().top - a.top;
    if (Math.abs(d) < 2) return;
    const was = el.scrollTop;
    el.scrollTop = was + d;
    if (el.scrollTop !== was) scr.fixing = true;
    scr.top = el.scrollTop;
}

function scrAnchorSoon() {
    if (scr.held && scr.anchor && !scr.fixRaf) scr.fixRaf = requestAnimationFrame(scrAnchorFix);
}

const chatEl = () => document.getElementById('chat');

const SM_WAIT = 120;
const SM_MAX_H = 140;
const SM_TOUCHED = 300;
const SM_SKIP = '#rs_selbar, #rs_panel, #rs_overlay, #rs_ball, #rs_jump, #rs_note, #toast-container, .popup, dialog, .mes_buttons, .extraMesButtons, .mes_edit_buttons, .swipe_left, .swipe_right, #send_form, #top-bar, #top-settings-holder';
const SM_HIT = 'button, [role="button"], a, [data-action], [onclick]';
const sm = { on: false, obs: null, touched: [], timer: 0, menus: [], known: [], items: [], press: null };

function smInstall() {
    if (sm.on) return;
    sm.on = true;
    document.addEventListener('selectionchange', smSel);
    ['pointerdown', 'touchstart', 'mousedown'].forEach(t => window.addEventListener(t, smDown, { capture: true, passive: false }));
    ['pointerup', 'touchend', 'mouseup', 'click'].forEach(t => window.addEventListener(t, smUp, { capture: true, passive: false }));
}

function smInChat(sel) {
    const n = sel?.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
    const el = n?.nodeType === 1 ? n : n?.parentElement;
    return !!el?.closest?.('#chat .mes');
}

function smSel() {
    const sel = window.getSelection();
    const a = document.activeElement;
    if (!settings().selMerge || !sel || sel.isCollapsed || a?.tagName === 'TEXTAREA' || a?.tagName === 'INPUT' || !smInChat(sel)) {
        if (!sm.press) smStop();
        return;
    }
    if (!sm.obs) {
        sm.touched = [];
        sm.obs = new MutationObserver(smMut);
        sm.obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    }
    smSoon();
}

function smMut(muts) {
    for (const m of muts) {
        if (m.target.closest?.('#rs_selbar')) continue;
        if (m.type === 'attributes') sm.touched.push(m.target);
        else m.addedNodes.forEach(n => { if (n.nodeType === 1) sm.touched.push(n); });
    }
    if (sm.touched.length > SM_TOUCHED) sm.touched = sm.touched.slice(-SM_TOUCHED);
    smSoon();
}

function smSoon() {
    clearTimeout(sm.timer);
    sm.timer = setTimeout(smScan, SM_WAIT);
}

function smStop() {
    clearTimeout(sm.timer);
    sm.obs?.disconnect();
    sm.obs = null;
    sm.touched = [];
    smShow([]);
}

function smShown(el) {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.display === 'none' || cs.visibility === 'hidden' || (Number(cs.opacity) === 0 && !e.classList.contains('rs_selhide'))) return false;
    }
    return true;
}

function smHost(el) {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (e.closest(SM_SKIP)) return null;
        const pos = getComputedStyle(e).position;
        if (pos !== 'fixed' && pos !== 'absolute') continue;
        const r = e.getBoundingClientRect();
        if (r.height > SM_MAX_H || r.width > innerWidth + 2) return null;
        return e.querySelector('.mes, .mes_text') ? null : e;
    }
    return null;
}

function smButtons(menu) {
    let list = [...menu.querySelectorAll(SM_HIT)].filter(b => !b.parentElement.closest(SM_HIT) || b.parentElement.closest(SM_HIT) === menu);
    if (!list.length) {
        let box = menu;
        while (box.children.length === 1) box = box.children[0];
        list = [...box.children].filter(b => getComputedStyle(b).cursor === 'pointer');
    }
    return list.filter(b => smShown(b) && (b.textContent.trim() || b.querySelector('i, svg, img')));
}

function smScan() {
    const sel = window.getSelection();
    if (!settings().selMerge || !sel || sel.isCollapsed || !smInChat(sel)) return sm.press ? null : smStop();
    const hosts = new Set();
    for (const t of sm.touched) {
        const h = smHost(t);
        if (h) hosts.add(h);
    }
    sm.known = sm.known.filter(el => el.isConnected);
    sm.known.forEach(el => hosts.add(el));
    const menus = [...hosts]
        .filter(h => ![...hosts].some(o => o !== h && o.contains(h)))
        .filter(smShown)
        .map(el => ({ el, btns: smButtons(el) }))
        .filter(m => m.btns.length);
    menus.forEach(m => { if (!sm.known.includes(m.el)) sm.known.push(m.el); });
    smShow(menus.length > 1 ? menus : []);
}

function smShow(menus) {
    const old = new Set(sm.menus.map(m => m.el));
    menus.forEach(m => old.delete(m.el));
    old.forEach(el => el.classList.remove('rs_selhide'));
    sm.menus = menus;
    sm.items = menus.flatMap(m => m.btns);
    let bar = document.getElementById('rs_selbar');
    if (!menus.length) return bar?.remove();
    const top = Math.min(...menus.map(m => m.el.getBoundingClientRect().top));
    menus.forEach(m => m.el.classList.add('rs_selhide'));
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'rs_selbar';
        document.body.append(bar);
    }
    bar.innerHTML = '';
    sm.items.forEach((b, i) => {
        const it = document.createElement('span');
        it.className = 'rs_selbar_it';
        it.dataset.i = String(i);
        const ic = smIcon(b);
        if (ic) it.append(ic);
        const text = b.textContent.trim() || b.getAttribute('title') || b.getAttribute('aria-label') || '';
        if (text) it.append(Object.assign(document.createElement('span'), { textContent: text }));
        bar.append(it);
    });
    const w = bar.offsetWidth;
    const r = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0).getBoundingClientRect() : null;
    const cx = r ? r.left + r.width / 2 : innerWidth / 2;
    bar.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2))}px`;
    bar.style.top = `${Math.max(8, Math.min(innerHeight - bar.offsetHeight - 8, top))}px`;
}

function smIcon(b) {
    const src = b.querySelector('svg, i, img');
    if (!src) return null;
    if (src.tagName.toLowerCase() === 'img') return src.cloneNode();
    if (src.tagName.toLowerCase() === 'i') {
        const i = document.createElement('i');
        i.className = src.className;
        return i;
    }
    const out = src.cloneNode(true);
    const a = [src, ...src.querySelectorAll('*')];
    const z = [out, ...out.querySelectorAll('*')];
    a.forEach((el, k) => {
        const cs = getComputedStyle(el);
        const to = z[k];
        to.removeAttribute('class');
        to.removeAttribute('style');
        to.setAttribute('fill', !cs.fill || cs.fill === 'none' ? 'none' : 'currentColor');
        to.setAttribute('stroke', !cs.stroke || cs.stroke === 'none' ? 'none' : 'currentColor');
        if (cs.stroke && cs.stroke !== 'none') to.setAttribute('stroke-width', cs.strokeWidth);
    });
    out.removeAttribute('width');
    out.removeAttribute('height');
    return out;
}

function smDown(e) {
    if (!e.target?.closest?.('#rs_selbar')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (sm.press && !sm.press.done) return;
    sm.press = { i: Number(e.target.closest('.rs_selbar_it')?.dataset.i), done: false };
}

function smUp(e) {
    if (!e.target?.closest?.('#rs_selbar')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const p = sm.press;
    if (e.type === 'click' || !p || p.done) return;
    p.done = true;
    setTimeout(() => { if (sm.press === p) sm.press = null; }, 400);
    const b = sm.items[p.i];
    if (b?.isConnected) smTap(b);
}

function smTap(el) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, view: window };
    const fire = make => {
        try { return el.dispatchEvent(make()); } catch { return true; }
    };
    const pd = fire(() => new PointerEvent('pointerdown', { ...base, pointerId: 1, pointerType: 'touch', isPrimary: true }));
    let touch = null;
    try { touch = new Touch({ identifier: Date.now(), target: el, clientX: x, clientY: y }); } catch { }
    const ts = touch ? fire(() => new TouchEvent('touchstart', { ...base, touches: [touch], targetTouches: [touch], changedTouches: [touch] })) : true;
    fire(() => new PointerEvent('pointerup', { ...base, pointerId: 1, pointerType: 'touch', isPrimary: true }));
    const te = touch ? fire(() => new TouchEvent('touchend', { ...base, touches: [], targetTouches: [], changedTouches: [touch] })) : true;
    if (!ts || !te) return;
    if (pd) {
        fire(() => new MouseEvent('mousedown', base));
        fire(() => new MouseEvent('mouseup', base));
    }
    fire(() => new MouseEvent('click', { ...base, detail: 1 }));
}
const distBottom = el => el.scrollHeight - el.clientHeight - el.scrollTop;

function scrUser(e) {
    scr.userAt = Date.now();
    if (e.type === 'touchstart') scr.touch = true;
    if (e.type === 'touchend' || e.type === 'touchcancel') {
        scr.touch = false;
        scr.liftAt = scr.userAt;
    }
}

function onChatScroll() {
    const el = chatEl();
    if (!el) return;
    viewSave();
    if (scr.fixing) {
        scr.fixing = false;
        scr.top = el.scrollTop;
        anc.st = el.scrollTop;
        return;
    }
    const now = Date.now();
    if (chatEditing()) {
        anc.id = null;
        scr.top = el.scrollTop;
        return jumpSoon();
    }
    if (scrJumped(el, now)) return jumpSoon();
    ancTake(el);
    const d = distBottom(el);
    const byUser = scr.touch || now - scr.userAt < HOLD_FLING_MS;
    if (scr.held && !byUser && scr.anchor) {
        scrAnchorSoon();
        return jumpSoon();
    }
    if (scr.held) {
        const limit = scr.touch ? Infinity : now - scr.liftAt < HOLD_FLING_MS ? HOLD_FLING_PX : HOLD_JUMP_PX;
        if (d < 2 && el.scrollTop - scr.top > limit) {
            el.scrollTop = scr.top;
            return jumpSoon();
        }
        if (d < 30 && byUser) scr.held = false;
    } else if (scr.gen && settings().holdScroll && d > HOLD_START_PX && byUser) scr.held = true;
    if (scr.held && byUser) scrAnchorTake();
    if (!scr.held) scr.anchor = null;
    scr.top = el.scrollTop;
    jumpSoon();
}

function scrGenStart(dryRun) {
    if (dryRun) return;
    clearTimeout(scr.endTimer);
    scr.gen = true;
    scr.held = false;
    scr.anchor = null;
}

function scrGenEnd() {
    scr.gen = false;
    clearTimeout(scr.endTimer);
    scr.endTimer = setTimeout(() => {
        scr.held = false;
        scr.anchor = null;
        jumpRender();
    }, HOLD_AFTER_END_MS);
}

function jumpSoon() {
    if (scr.raf) return;
    scr.raf = requestAnimationFrame(() => {
        scr.raf = 0;
        jumpRender();
    });
}

function topFloor(el) {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 12)?.closest?.('#chat .mes');
    if (hit) return Number(hit.getAttribute('mesid'));
    const first = [...el.querySelectorAll('.mes')].find(m => m.getBoundingClientRect().bottom > r.top);
    return first ? Number(first.getAttribute('mesid')) : NaN;
}

function jumpRender() {
    const el = chatEl();
    const form = document.getElementById('send_form');
    if (!settings().jumpBar || !el || !form || $('#rs_overlay').length) return $('#rs_jump').remove();
    const far = distBottom(el) > el.clientHeight * JUMP_SHOW_SCREENS;
    if (!far && !scr.held) return $('#rs_jump').remove();
    let $j = $('#rs_jump');
    if (!$j.length) {
        $j = $(`<div id="rs_jump">
  <div class="rs_jump_b fa-solid fa-angles-up" data-j="top" title="跳到最上面"></div>
  <div class="rs_jump_n" data-j="go" title="跳到第几楼"></div>
  <div class="rs_jump_b fa-solid fa-angles-down" data-j="bottom" title="回到底部"></div>
</div>`).appendTo('body');
    }
    const id = topFloor(el);
    $j.find('.rs_jump_n').text(Number.isInteger(id) ? `第 ${id} 楼` : '跳楼层');
    $j.toggleClass('rs_held', scr.held && scr.gen);
    $j.css('bottom', `${Math.max(JUMP_GAP_PX, window.innerHeight - form.getBoundingClientRect().top + JUMP_GAP_PX)}px`);
}

function waitMore(el, before) {
    return new Promise(res => {
        const t0 = Date.now();
        const tick = () => {
            const first = Number(el.querySelector('.mes')?.getAttribute('mesid'));
            if (first !== before || Date.now() - t0 > JUMP_LOAD_WAIT_MS) return res(first !== before);
            setTimeout(tick, 50);
        };
        tick();
    });
}

const TOC_TAG_RE = /<([A-Za-z\u4e00-\u9fff][\w\u4e00-\u9fff-]*)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/g;
const TOC_HTML = new Set(['p', 'br', 'div', 'span', 'b', 'i', 'em', 'strong', 'u', 's', 'del', 'q', 'a', 'font', 'small', 'code', 'pre', 'img', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li']);
const TOC_SKIP_TAGS = new Set([...TOC_HTML, 'details', 'summary', 'think', 'thinking', 'style', 'script']);
const TOC_LABEL_MAX = 60;
const HOME_PREVIEW = 40;
const HOME_ICONS = { msg: 'fa-pen', cut: 'fa-scissors', char: 'fa-id-card', persona: 'fa-user', world: 'fa-book', preset: 'fa-sliders', regex: 'fa-code', css: 'fa-palette', fav: 'fa-bookmark', toc: 'fa-list-ul', gen: 'fa-clock-rotate-left', tree: 'fa-code-branch', api: 'fa-plug', ext: 'fa-puzzle-piece', bin: 'fa-trash-can', set: 'fa-gear' };
const toc = { pick: null, open: false, q: '', list: [] };

function tocClean(t) {
    return String(t || '').replace(/<[^>]+>/g, ' ').replace(/[*_`#>~]/g, '').replace(/\s+/g, ' ').trim();
}

function tocFields(text, sep) {
    const raw = String(text).replace(/<br\s*\/?>/gi, '\n');
    if (!tocClean(raw)) return [];
    const flat = raw.replace(/<[^>]+>/g, '\n');
    if (sep) return flat.split(new RegExp(`[${sep.replace(/[\]\\^-]/g, '\\$&')}\n]+`)).map(tocClean).filter(Boolean).map((v, i) => ({ k: String(i), v }));
    const br = [...flat.matchAll(/\[\s*([^\[\]:：\n]{1,24}?)\s*[:：]\s*([\s\S]*?)\](?=\s*(?:\[|$))/g)].map(x => ({ k: tocClean(x[1]), v: tocClean(x[2]) })).filter(f => f.k && f.v);
    if (br.length) return br;
    const lines = flat.split('\n').map(l => l.trim()).filter(Boolean);
    const kv = lines.map(l => /^([^:：|｜]{1,12})[:：]\s*(.+)$/.exec(l));
    if (lines.length > 1 && kv.every(Boolean)) return kv.map(x => ({ k: tocClean(x[1]), v: tocClean(x[2]) })).filter(f => f.k && f.v);
    return flat.split(/[|｜\n]+|\*{1,3}|_{2,}|~+|`+|【|】/).map(tocClean).filter(Boolean).map((v, i) => ({ k: String(i), v }));
}

function tocTags(chat) {
    const found = new Map();
    chat.forEach((m, i) => {
        if (!m || m.is_user || (m.is_system && m.extra?.type) || typeof m.mes !== 'string') return;
        for (const x of m.mes.matchAll(TOC_TAG_RE)) {
            const tag = x[1];
            if (TOC_SKIP_TAGS.has(tag.toLowerCase()) || !tocClean(x[2])) continue;
            const f = found.get(tag) || { tag, n: 0, last: -1, sample: '' };
            if (f.last !== i) f.n++;
            f.last = i;
            f.sample = x[2];
            found.set(tag, f);
        }
    });
    return [...found.values()].sort((a, b) => b.n - a.n);
}

function tocBody(m) {
    const plain = tocClean(String(m.mes).replace(TOC_TAG_RE, (all, tag) => TOC_HTML.has(tag.toLowerCase()) ? all : ' '));
    return plain;
}

const TOC_ROLES = ['', 'title', 'chip', 'quote', 'tag'];
const TOC_ROLE_NAME = { title: '标题', chip: '色块', quote: '引言', tag: '小标签' };
const TOC_TITLE_RE = /^(?:标题|章节|章|回|title)\s*[:：]\s*/i;

function tocAutoRoles(fields) {
    const roles = {};
    const named = fields.some(f => !/^\d+$/.test(f.k));
    let title = fields.find(f => /^(?:标题|章节|章|回|title|chapter)$/i.test(f.k) || TOC_TITLE_RE.test(f.v));
    let quote = fields.find(f => f !== title && /^(?:quote|引言|引用|语录|题记)$/i.test(f.k)) || fields.find(f => f !== title && /^[“「『"‘]/.test(f.v));
    if (!quote && !named) quote = fields.filter(f => f !== title && f.v.length >= 6).reduce((a, f) => !a || f.v.length > a.v.length ? f : a, null);
    if (title) roles[title.k] = 'title';
    if (quote) roles[quote.k] = 'quote';
    fields.filter(f => /^(?:tags?|标签|关键词)$/i.test(f.k)).forEach(f => { roles[f.k] = 'chip'; });
    return roles;
}

function tocRolesOf(r, fields) {
    return r.roles && Object.keys(r.roles).length ? r.roles : tocAutoRoles(fields);
}

function tocLabel(m) {
    const rules = settings().tocRules || [];
    for (const r of rules) {
        if (!r?.on) continue;
        const t = r.tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${t}\\s*>`);
        const x = re.exec(m.mes);
        if (!x) continue;
        const fields = tocFields(x[1], r.sep);
        const roles = tocRolesOf(r, fields);
        const of = role => fields.filter(f => roles[f.k] === role).map(f => f.v);
        const many = role => of(role).flatMap(v => v.split(/\s*[|｜、，,]\s*/)).filter(Boolean);
        const titles = of('title').map(f => f.replace(TOC_TITLE_RE, '').replace(/\s+[-–—]+\s+[^-–—]+$/, '')).filter(Boolean);
        const free = fields.filter(f => !roles[f.k] && f.v.length >= 6);
        const quote = of('quote').join(' ') || (free.find(f => /^[“「『"‘]/.test(f.v)) || free.reduce((a, f) => !a || f.v.length > a.v.length ? f : a, null))?.v || '';
        const e = { title: titles[0] || '', quote, chips: [...titles.slice(1), ...many('chip')], tags: many('tag'), by: r.tag };
        if (e.title || e.quote || e.chips.length || e.tags.length) return e;
    }
    if (rules.some(r => r?.on)) return null;
    const body = tocBody(m);
    return { title: '', quote: (body.match(/^.*?[。！？!?…]+[”’"」』）)]*/)?.[0] || body).slice(0, TOC_LABEL_MAX), chips: [], tags: [], by: '' };
}

function tocEntries() {
    const chat = ctx().chat || [];
    const out = [];
    chat.forEach((m, i) => {
        if (!m || m.is_user || (m.is_system && m.extra?.type) || typeof m.mes !== 'string' || !m.mes.trim()) return;
        const e = tocLabel(m);
        if (!e) return;
        const key = [e.title, ...e.chips, e.quote, ...e.tags].join('|');
        const prev = out.at(-1);
        if (prev && e.by && prev.by === e.by && prev.key === key) {
            prev.to = i;
            return;
        }
        out.push({ from: i, to: i, key, ...e });
    });
    return out;
}

function tocQuoteParts(q) {
    if (!q) return [];
    const parts = q.match(/[“"「『‘][^”"」』’]*[”"」』’]/g);
    return parts && parts.length > 1 && parts.join('').length >= q.replace(/\s/g, '').length * 0.8 ? parts : [q];
}

function tocRowsHtml() {
    const q = toc.q.trim().toLowerCase();
    const list = toc.list.filter(e => !q || e.key.toLowerCase().includes(q));
    return list.map(e => `<div class="rs_toc_row" data-f="${e.from}"><div class="rs_toc_main">${e.title || e.chips.length ? `<div class="rs_toc_tl">${e.title ? `<span class="rs_toc_title">${escapeHtml(e.title)}</span>` : ''}${e.chips.map(t => `<span class="rs_toc_chip">${escapeHtml(t)}</span>`).join('')}</div>` : ''}${tocQuoteParts(e.quote).map(q => `<div class="rs_toc_q1${/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(q) ? '' : ' rs_toc_en'}">${escapeHtml(q)}</div>`).join('')}</div><div class="rs_toc_side"><b>${e.from}</b>${e.to !== e.from ? `<small>至 ${e.to}</small>` : ''}${e.tags.map(t => `<i>${escapeHtml(t)}</i>`).join('')}</div></div>`).join('') || `<div class="rs_empty">${q ? '没有搜到' : '还没有楼层带点亮的状态栏'}</div>`;
}

function tocRender() {
    const $box = $('#rs_panel .rs_toc');
    if (!$box.length) return;
    const c = ctx();
    const chat = c.chat || [];
    const rules = settings().tocRules || [];
    const tags = tocTags(chat);
    const ruleOf = tag => rules.find(r => r.tag === tag);
    const chips = tags.map(t => `<span class="rs_chip rs_toc_tag${ruleOf(t.tag)?.on ? ' rs_on' : ''}" data-tag="${escapeHtml(t.tag)}">&lt;${escapeHtml(t.tag)}&gt; <small>${t.n} 楼</small></span>`).join('');
    let picker = '';
    const cur = tags.find(t => t.tag === toc.pick);
    if (cur && ruleOf(cur.tag)?.on) {
        const r = ruleOf(cur.tag);
        const fields = tocFields(cur.sample, r.sep);
        const roles = tocRolesOf(r, fields);
        const raw = Array.from(String(cur.sample).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim()).slice(0, 300).join('');
        const auto = !(r.roles && Object.keys(r.roles).length);
        picker = `<div class="rs_toc_pick"><div class="rs_set_note">&lt;${escapeHtml(cur.tag)}&gt; 每一格点一下换样式：标题 → 色块 → 引言 → 小标签 → 不显示。${auto ? '现在是自动认的。' : '<span class="rs_toc_auto">恢复自动</span>'}</div><div class="rs_toc_fields">${fields.map(f => `<span class="rs_chip rs_toc_field${roles[f.k] ? ' rs_on' : ''}" data-k="${escapeHtml(f.k)}">${roles[f.k] ? `<b>${TOC_ROLE_NAME[roles[f.k]]}</b>` : ''}${/^\d+$/.test(f.k) ? '' : `<em>${escapeHtml(f.k)}</em>`}${escapeHtml(Array.from(f.v).slice(0, 24).join(''))}</span>`).join('') || '<span class="rs_set_note">最近一楼这个标签是空的</span>'}</div><div class="rs_set_note">最近一楼的原文：</div><pre class="rs_toc_raw">${escapeHtml(raw)}</pre><label class="rs_toc_seprow"><span>按这些符号分格</span><input class="text_pole rs_toc_sep" placeholder="空着就自动，比如 | 】 ：" value="${escapeHtml(r.sep || '')}"></label></div>`;
    }
    toc.list = tocEntries();
    const old = $box.find('.rs_toc_list')[0];
    const scroll = old ? old.scrollTop : null;
    $box.html(`<div class="rs_toc_list"><div class="rs_toc_in">
  <div class="rs_toc_search"><input type="search" class="text_pole rs_toc_q" placeholder="搜索目录" value="${escapeHtml(toc.q)}"></div>
  <div class="rs_toc_head"><div class="rs_toc_h1"><h2>目录</h2><span class="rs_icon rs_toc_cfg fa-solid fa-sliders${toc.open ? ' rs_on' : ''}" title="标题来源"></span></div></div>
  ${toc.open ? `<div class="rs_toc_src"><div class="rs_set_note">点一下标签就点亮它并选取哪几格，再点一下熄灭。点亮后目录只列有这个标签的楼；都不点亮时，每楼用第一句。点亮过的都记着，换卡、换状态栏后哪个标签出现就用哪个。</div><div class="rs_toc_tags">${chips || '<span class="rs_set_note">这个聊天里没找到成对的标签</span>'}</div>${picker}</div>` : ''}
  <div class="rs_toc_rows">${tocRowsHtml()}</div>
</div></div>`);
    const list = $box.find('.rs_toc_list')[0];
    const hide = $box.find('.rs_toc_search')[0]?.offsetHeight || 0;
    if (scroll != null) list.scrollTop = scroll;
    else {
        list.scrollTop = hide;
        const at = topFloor(chatEl());
        const row = Number.isInteger(at) ? [...$box.find('.rs_toc_row')].reverse().find(r => Number(r.dataset.f) <= at) : null;
        if (row) {
            row.classList.add('rs_on');
            if (row.offsetTop + row.offsetHeight > list.clientHeight + hide) row.scrollIntoView({ block: 'center' });
        }
    }
}

function tocToggleTag(tag) {
    const s = settings();
    s.tocRules = Array.isArray(s.tocRules) ? s.tocRules : [];
    const r = s.tocRules.find(x => x.tag === tag);
    if (!r) s.tocRules.push({ tag, on: true });
    else if (toc.pick === tag || !r.on) r.on = !r.on;
    toc.pick = s.tocRules.find(x => x.tag === tag)?.on ? tag : null;
    ctx().saveSettingsDebounced();
    tocRender();
}

function tocToggleField(k) {
    const r = (settings().tocRules || []).find(x => x.tag === toc.pick);
    if (!r) return;
    const sample = tocTags(ctx().chat || []).find(t => t.tag === r.tag)?.sample || '';
    const roles = { ...tocRolesOf(r, tocFields(sample, r.sep)) };
    const next = TOC_ROLES[(TOC_ROLES.indexOf(roles[k] || '') + 1) % TOC_ROLES.length];
    if (next) roles[k] = next;
    else delete roles[k];
    r.roles = Object.keys(roles).length ? roles : { _: '' };
    delete r.fields;
    ctx().saveSettingsDebounced();
    tocRender();
}

function tocAutoReset() {
    const r = (settings().tocRules || []).find(x => x.tag === toc.pick);
    if (!r) return;
    delete r.roles;
    ctx().saveSettingsDebounced();
    tocRender();
}

const home = { q: '', chats: null, personas: false, manage: false, sel: new Set(), busy: false };

const cut = { sel: new Set(), text: '', busy: false };

function cutParse(text, count) {
    const out = new Set();
    for (const part of String(text).replace(/[～~—–]|到|至/g, '-').replace(/\s*-\s*/g, '-').split(/[,，、;；\s]+/)) {
        const m = part.match(/^(\d*)(-?)(\d*)$/);
        if (!m || (!m[1] && !m[3])) continue;
        const a = m[1] ? Number(m[1]) : 0;
        const b = m[2] ? (m[3] ? Number(m[3]) : count - 1) : a;
        for (let i = Math.min(a, b); i <= Math.min(Math.max(a, b), count - 1); i++) out.add(i);
    }
    return out;
}

function cutRanges(set) {
    const out = [];
    for (const i of [...set].sort((a, b) => a - b)) {
        const last = out.at(-1);
        if (last && last[1] === i - 1) last[1] = i;
        else out.push([i, i]);
    }
    return out.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(', ');
}

function cutOpen() {
    cut.sel.clear();
    cut.text = '';
    $('#rs_panel .rs_cut').empty();
    cutRender();
}

function cutRender() {
    const $box = $('#rs_panel .rs_cut');
    if (!$box.length) return;
    const chat = ctx().chat || [];
    const old = $box.find('.rs_cut_list')[0];
    const scroll = old ? old.scrollTop : null;
    $box.html(`<div class="rs_cut_top"><input type="text" class="text_pole rs_cut_q" placeholder="删哪几楼，比如 3, 8-12, 90-" value="${escapeHtml(cut.text)}"></div>
<div class="rs_cut_list">${chat.map((m, i) => `<div class="rs_cut_row" data-i="${i}"><i class="rs_cut_ck"></i><b>${i}</b><div><small>${escapeHtml(m.name || '')}${m.is_system ? ' · 已隐藏' : ''}</small><span>${escapeHtml(tocClean(String(m.mes || '').replace(TOC_TAG_RE, (all, tag) => TOC_HTML.has(tag.toLowerCase()) ? all : ' ')).slice(0, HOME_PREVIEW) || '（空）')}</span></div></div>`).join('')}</div>
<div class="rs_cut_foot"><button type="button" class="rs_plain_action rs_cut_clear">清除选择</button><button type="button" class="rs_plain_action rs_cut_del">删除</button></div>`);
    const list = $box.find('.rs_cut_list')[0];
    list.scrollTop = scroll ?? list.scrollHeight;
    cutMark();
}

function cutMark() {
    const $box = $('#rs_panel .rs_cut');
    $box.find('.rs_cut_row').each(function () {
        const on = cut.sel.has(Number(this.dataset.i));
        this.classList.toggle('rs_pick', on);
        this.firstElementChild.className = `rs_cut_ck fa-${on ? 'solid fa-circle-check' : 'regular fa-circle'}`;
    });
    $box.find('.rs_cut_del').text(cut.sel.size ? `删除 ${cut.sel.size} 层` : '删除').toggleClass('rs_off', !cut.sel.size);
}

async function cutDelete() {
    const c = ctx();
    const chatId = c.getCurrentChatId?.();
    const ids = [...cut.sel].sort((a, b) => a - b);
    if (cut.busy || !chatId || !ids.length) return;
    if ($('#mes_stop').is(':visible')) return toastr.warning('正在生成，等停下来再删');
    cut.busy = true;
    try {
        if (!(await askConfirm(`删掉第 ${cutRanges(cut.sel)} 楼，共 ${ids.length} 层？可以在回收站找回`))) return;
        if (ctx().getCurrentChatId?.() !== chatId || ids.at(-1) >= c.chat.length) return toastr.warning('聊天变了，重新选一下');
        const items = ids.map(i => ({ i, m: structuredClone(c.chat[i]) }));
        const name = currentChar()?.name || chatId;
        if (!(await binAdd({ type: 'mes', label: `${name} 的 ${ids.length} 层`, sub: `第 ${cutRanges(cut.sel)} 楼`, data: { chat: chatId, items } }))) return toastr.error('回收站写不进去，没删');
        const before = c.chat.slice();
        for (const i of [...ids].reverse()) c.chat.splice(i, 1);
        if (await c.saveChat() === false) {
            c.chat.splice(0, c.chat.length, ...before);
            return toastr.error('聊天保存失败，没删');
        }
        await c.eventSource.emit(c.eventTypes.MESSAGE_DELETED, c.chat.length);
        cut.sel.clear();
        cut.text = '';
        await c.reloadCurrentChat?.();
        toastr.success(`删掉了 ${ids.length} 层`);
    } catch (err) {
        console.error('[重生成拼接] 删楼层失败', err);
        toastr.error(`删除失败：${err?.message || err}`);
    } finally {
        cut.busy = false;
        cutRender();
    }
}

async function homePersonaNow() {
    try { return (await import('/scripts/personas.js')).user_avatar || (await import('/script.js')).user_avatar || ''; } catch { return ''; }
}

async function homeChats(avatar) {
    const list = await postJson('/api/characters/chats', { avatar_url: avatar });
    return (Array.isArray(list) ? list : Object.values(list || {})).map(x => {
        const file = String(x.file_name || '').replace(/\.jsonl$/i, '');
        const t = wlTime(x.last_mes, file, x.create_date);
        const last = tocClean(String(x.mes || '').replace(TOC_TAG_RE, (all, tag) => TOC_HTML.has(tag.toLowerCase()) ? all : ' ')).slice(0, HOME_PREVIEW);
        return { file, count: Number(x.chat_items ?? x.mes_count ?? 0), t, last };
    }).filter(x => x.file).sort((a, b) => b.t.n - a.t.n || b.file.localeCompare(a.file));
}

async function homeRender() {
    const $box = $('#rs_panel .rs_home');
    if (!$box.length) return;
    const c = ctx();
    const ch = currentChar();
    const pid = await homePersonaNow();
    const pname = c.powerUserSettings?.personas?.[pid] || '没选人设';
    const card = (kind, id, name, sub, act) => `<div class="rs_home_card" data-a="${act}">${id ? `<img src="${escapeHtml(shelfThumb(kind, id))}" alt="">` : '<span class="rs_home_noimg fa-solid fa-user"></span>'}<div><small>${sub}</small><b>${escapeHtml(name)}</b></div></div>`;
    const personas = home.personas ? `<div class="rs_home_pp">${Object.entries(c.powerUserSettings?.personas || {}).map(([id, name]) => `<div class="rs_home_p${id === pid ? ' rs_on' : ''}" data-p="${escapeHtml(id)}"><img src="${escapeHtml(shelfThumb('persona', id))}" alt="" loading="lazy"><span>${escapeHtml(name)}</span></div>`).join('')}</div>` : '';
    const grid = Object.entries(PANEL_LABELS).filter(([k]) => k !== 'home').map(([k, label]) => `<button type="button" class="rs_home_go" data-kind="${k}"><i class="fa-solid ${HOME_ICONS[k] || 'fa-circle'}"></i><span>${label}</span></button>`).join('');
    $box.html(`<div class="rs_home_body">
  <div class="rs_home_cards">${ch ? card('char', ch.avatar, ch.name, '当前角色', 'char') : '<div class="rs_home_card rs_home_none"><span class="rs_home_noimg fa-solid fa-house"></span><div><small>当前角色</small><b>还没进聊天</b></div></div>'}${card('persona', pid, pname, '当前人设', 'persona')}</div>
  ${personas}
  ${ch ? `<div class="rs_home_h">聊天存档<span class="rs_home_cnt"></span><button type="button" class="rs_plain_action rs_home_mg">${home.manage ? '完成' : '管理'}</button></div><div class="rs_home_bar"${home.manage ? '' : ' hidden'}><button type="button" class="rs_plain_action rs_home_all">全选</button><button type="button" class="rs_plain_action rs_home_del">删除</button></div><input type="search" class="text_pole rs_home_q" placeholder="搜存档名" value="${escapeHtml(home.q)}"><div class="rs_home_list"><div class="rs_empty">读取中…</div></div>` : ''}
  <div class="rs_home_h">全部功能</div>
  <div class="rs_home_grid">${grid}</div>
</div>`);
    if (!ch) return;
    home.chats = null;
    try { home.chats = await homeChats(ch.avatar); } catch (err) {
        console.error('[重生成拼接] 读聊天列表失败', err);
        home.chats = [];
    }
    homeList();
}

function homeList() {
    const $box = $('#rs_panel .rs_home');
    if (!$box.length || !home.chats) return;
    const cur = ctx().getCurrentChatId?.() || '';
    const q = home.q.trim().toLowerCase();
    const rows = home.chats.filter(r => !q || r.file.toLowerCase().includes(q) || r.last.toLowerCase().includes(q));
    $box.find('.rs_home_cnt').text(` · ${home.chats.length} 个`);
    [...home.sel].forEach(f => { if (f === cur || !home.chats.some(r => r.file === f)) home.sel.delete(f); });
    $box.find('.rs_home_del').text(home.sel.size ? `删除 ${home.sel.size} 个` : '删除').toggleClass('rs_off', !home.sel.size);
    $box.find('.rs_home_list').html(rows.map(r => `<div class="rs_home_chat${r.file === cur ? ' rs_on' : ''}${home.sel.has(r.file) ? ' rs_pick' : ''}" data-file="${escapeHtml(r.file)}"><div class="rs_home_ct">${home.manage ? `<i class="rs_home_ck fa-${home.sel.has(r.file) ? 'solid fa-circle-check' : 'regular fa-circle'}${r.file === cur ? ' rs_off' : ''}"></i>` : ''}<b>${escapeHtml(r.file)}</b><time>${escapeHtml(r.t.s)}</time></div><div class="rs_home_cs">${r.file === cur ? '<em>正在聊</em>' : ''}${r.count ? `<span>${r.count} 条</span>` : ''}${r.last ? `<span>${escapeHtml(r.last)}</span>` : ''}</div></div>`).join('') || '<div class="rs_empty">没有匹配的存档</div>');
}

async function homeDelete() {
    const ch = currentChar();
    if (!ch || home.busy || !home.sel.size) return;
    const files = [...home.sel];
    if (!(await askConfirm(`删掉选中的 ${files.length} 个聊天存档？可以在回收站找回`))) return;
    home.busy = true;
    let ok = 0;
    const bad = [];
    try {
        for (const file of files) {
            const x = { file_id: file, avatar: ch.avatar, owner: ch.name, group: null };
            const r = await ccRemove(x);
            if (r === 'unreadable') bad.push(x);
            else if (r) ok++;
        }
        if (bad.length && await askConfirm(`有 ${bad.length} 个存档读不到内容（${bad.slice(0, 5).map(x => `「${x.file_id}」`).join('')}），没法备份进回收站。要直接删掉吗？删了找不回。`)) {
            for (const x of bad) if (await ccRemove(x, true)) ok++;
        }
        toastr[ok === files.length ? 'success' : 'warning'](`删掉了 ${ok} 个${ok < files.length ? `，${files.length - ok} 个没删成` : ''}`);
    } finally {
        home.busy = false;
        home.sel.clear();
        homeRender();
    }
}

async function homeOpenChat(file) {
    const c = ctx();
    if (c.getCurrentChatId?.() === file) return closePanel();
    await closePanel();
    if ($('#rs_overlay').length) return;
    try {
        const open = await chatOpener();
        if (!open) throw new Error('这个版本的酒馆不支持直接打开');
        await open(file);
    } catch (err) {
        console.error('[重生成拼接] 打开聊天失败', err);
        toastr.error(`打开「${file}」失败：${err?.message || err}`);
    }
}

async function homeUsePersona(id) {
    try {
        await (await import('/scripts/personas.js')).setUserAvatar?.(id);
    } catch (err) {
        console.error('[重生成拼接] 切换人设失败', err);
        return toastr.error('没切过去');
    }
    home.personas = false;
    homeRender();
}

async function jumpTo(id) {
    const c = ctx();
    const el = chatEl();
    if (!el || !c.chat.length) return;
    id = Math.max(0, Math.min(c.chat.length - 1, id));
    scr.held = false;
    let m = el.querySelector(`.mes[mesid="${id}"]`);
    while (!m) {
        const more = document.getElementById('show_more_messages');
        if (!more) break;
        const before = Number(el.querySelector('.mes')?.getAttribute('mesid'));
        $(more).trigger('click');
        if (!(await waitMore(el, before))) break;
        m = el.querySelector(`.mes[mesid="${id}"]`);
    }
    if (!m) return toastr.warning(`没找到第 ${id} 楼`);
    m.scrollIntoView({ block: 'start' });
    m.classList.add('rs_jump_hit');
    setTimeout(() => m.classList.remove('rs_jump_hit'), JUMP_FLASH_MS);
    scr.top = el.scrollTop;
    jumpRender();
}

async function jumpAct(a) {
    const el = chatEl();
    if (!el) return;
    if (a === 'bottom') {
        scr.held = false;
        el.scrollTop = el.scrollHeight;
        scr.top = el.scrollTop;
        return jumpRender();
    }
    if (a === 'top') return jumpTo(0);
    const n = ctx().chat.length;
    const cur = topFloor(el);
    const v = await askInput(`跳到第几楼（0–${n - 1}）`, Number.isInteger(cur) ? String(cur) : '');
    if (v === null || !String(v).trim()) return;
    const id = Number.parseInt(String(v).trim(), 10);
    if (!Number.isInteger(id)) return toastr.warning('填个数字');
    jumpTo(id);
}

function addWandMenu() {
    const $menu = $('#extensionsMenu');
    if (!$menu.length || $('#rs_wand_open').length) return;
    $menu.append(`
<div id="rs_wand_open" class="list-group-item flex-container flexGap5 interactable" tabindex="0">
  <div class="fa-solid fa-pen-nib extensionsMenuExtensionButton"></div>
  <span>重生成拼接</span>
</div>`);
}

function updateBallToggle() {
    const on = !!settings().ball;
    $('#rs_panel .rs_ball_toggle').toggleClass('rs_on', on)
        .find('i').attr('class', `fa-solid ${on ? 'fa-toggle-on' : 'fa-toggle-off'}`);
}

const ANIM_MAX_BYTES = 3 * 1024 * 1024;

async function isAnimated(file) {
    if (/gif|webp/i.test(file.type)) return true;
    if (!/png/i.test(file.type)) return false;
    try {
        const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
        return new TextDecoder('latin1').decode(head).includes('acTL');
    } catch {
        return false;
    }
}

async function imageForIcon(file, max) {
    if (!await isAnimated(file)) return imageToDataUrl(file, max);
    if (file.size > ANIM_MAX_BYTES) throw new Error('动图太大');
    const data = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result));
        r.onerror = rej;
        r.readAsDataURL(file);
    });
    const ext = (file.type.split('/')[1] || 'gif').replace(/[^a-z]/gi, '') || 'gif';
    try {
        const path = (await postJson('/api/files/upload', { name: `rsicon_${Date.now()}.${ext}`, data: data.split(',')[1] || '' })).path || '';
        if (path && !/^[a-z]:[\\/]/i.test(path)) {
            const url = /^https?:\/\//i.test(path) ? path : '/' + path.replace(/\\/g, '/').replace(/^\/+/, '');
            if (await fetch(url, { method: 'HEAD', cache: 'no-cache' }).then(r => r.ok).catch(() => false)) return url;
        }
    } catch (e) {
        console.error('[重生成拼接] 动图上传失败', e);
    }
    return data;
}

function imageToDataUrl(file, max = Math.max(64, parseInt(settings().ballImageSize) || DEFAULTS.ballImageSize), format = 'image/png') {
    return new Promise((res, rej) => {
        const reader = new FileReader();
        reader.onerror = () => rej(reader.error);
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => rej(new Error('图片读取失败'));
            img.onload = () => {
                try {
                    const scale = Math.min(1, max / Math.max(img.width, img.height));
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));
                    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                    res(canvas.toDataURL(format, 0.84));
                } catch (error) {
                    rej(error);
                }
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

const LOOK_RANGE = { ballOpacity: [10, 100], panelWidth: [320, 1400], panelHeight: [50, 100], sideWidth: [280, 900], editFont: [12, 24], dim: [0, 90] };

function lookNum(k) {
    const [lo, hi] = LOOK_RANGE[k];
    const v = Number(settings()[k]);
    return Math.min(hi, Math.max(lo, Number.isFinite(v) && settings()[k] !== '' ? v : DEFAULTS[k]));
}

function applyLook() {
    const s = settings();
    const ov = document.getElementById('rs_overlay');
    const el = document.getElementById('rs_panel');
    if (!ov || !el) return;
    el.style.setProperty('--rs-w', lookNum('panelWidth') + 'px');
    el.style.setProperty('--rs-h', lookNum('panelHeight') + 'dvh');
    el.style.setProperty('--rs-font', lookNum('editFont') + 'px');
    ['accent', 'panelBg', 'panelText'].forEach(k => {
        const v = /^#[0-9a-f]{6}$/i.test(s[k]) ? s[k] : '';
        el.style.setProperty({ accent: '--rs-accent', panelBg: '--rs-bg', panelText: '--rs-text' }[k], v || null);
    });
    const side = ['left', 'right'].includes(s.panelSide) ? s.panelSide : '';
    el.style.setProperty('--rs-sw', lookNum('sideWidth') + 'px');
    ov.classList.toggle('rs_side', !!side);
    ov.classList.toggle('rs_side_l', side === 'left');
    ov.style.background = `rgba(0, 0, 0, ${lookNum('dim') / 100})`;
    ov.classList.toggle('rs_side_open', !!side && lookNum('dim') === 0);
    ov.classList.toggle('rs_center', !side && lookNum('panelHeight') < 100);
    applySplitRatio();
}

const CC_PREVIEW = 40;
const cc = { list: [], sel: new Set(), badOnly: false, open: new Set(), renaming: false, deleting: false };

function ccIsCurrent(x) {
    return favChatId() === x.file_id && currentChatOwner() === chatOwnerKey(x.avatar, x.group);
}

async function ccMoveChatReferences(avatar, group, oldFile, newFile) {
    if (!oldFile || !newFile || oldFile === newFile) return;
    const c = ctx();
    const owner = group
        ? c.groups?.find(g => String(g.id) === String(group))?.name
        : c.characters?.find(ch => ch.avatar === avatar)?.name;
    const key = chatOwnerKey(avatar, group);
    if (!key) return;
    const label = [owner, oldFile].filter(Boolean).join(' · ');
    const legacyOwnerKnown = owner && [...(c.characters || []), ...(c.groups || [])].filter(item => item.name === owner).length === 1;
    const migrate = record => record?.chat === oldFile &&
        (record.chatOwner ? record.chatOwner === key : legacyOwnerKnown && record.chatLabel === label)
        ? { ...record, chat: newFile, chatOwner: key, chatLabel: [owner, newFile].filter(Boolean).join(' · ') }
        : record;
    if (avatar && !group) {
        const prefs = settings();
        const renames = { ...prefs.branchRenames };
        const previous = JSON.stringify([avatar, oldFile]);
        const next = JSON.stringify([avatar, newFile]);
        for (const [encoded, value] of Object.entries(renames)) {
            if (JSON.parse(encoded)[0] === avatar && value === oldFile) renames[encoded] = newFile;
        }
        delete renames[next];
        renames[previous] = newFile;
        prefs.branchRenames = renames;
        const notes = prefs.branchNotes;
        if (notes[previous]) {
            notes[next] = notes[previous];
            delete notes[previous];
        }
        for (const [encoded, note] of Object.entries(notes)) {
            if (JSON.parse(encoded)[0] === avatar && note.parent === oldFile) notes[encoded] = { ...note, parent: newFile };
        }
        for (const encoded of branchMainCache.keys()) {
            if (JSON.parse(encoded)[0] === avatar) branchMainCache.delete(encoded);
        }
        saveBranchCache();
        branchInfo = null;
        c.saveSettingsDebounced();
    }
    gen.list = gen.list.map(migrate);
    if (gen.cur) Object.assign(gen.cur, migrate(gen.cur));
    const [saved, favorites] = await Promise.all([
        idbUpdate(GEN_KEY, list => list.map(migrate)),
        idbUpdate(FAV_KEY, list => list.map(migrate)),
    ]);
    if (saved) gen.saved = saved;
    if (!saved || !favorites) toastr.warning('文件已改名，部分插件记录未能更新');
    favMarksSoon();
}

async function renameChatFile(x, files) {
    const current = x.file_id;
    if (!current) return false;
    const name = (await pzAskText('聊天新名字', current)).replace(/\.jsonl$/i, '').trim();
    if (!name || name === current) return false;
    if (/[<>:"/\\|?*\x00-\x1f]/.test(name) || /^\.+$/.test(name)) {
        toastr.warning('聊天名含有文件名不能使用的字符');
        return false;
    }
    const normalized = value => String(value).normalize('NFC').toLowerCase();
    if (files.some(file => file.file_id !== current && normalized(file.file_id) === normalized(name) &&
        (x.group ? file.group : !file.avatar || file.avatar === x.avatar))) {
        toastr.warning('已经有同名聊天了');
        return false;
    }
    const c = ctx();
    if (ccIsCurrent(x) && $('#mes_stop').is(':visible')) {
        toastr.warning('请等当前聊天生成结束再改名');
        return false;
    }
    if (x.group) {
        try {
            const { renameGroupOrCharacterChat } = await import('/script.js');
            if (typeof renameGroupOrCharacterChat !== 'function') throw Error('Group chat rename unavailable');
            await renameGroupOrCharacterChat({ groupId: x.group, oldFileName: current, newFileName: name });
            return true;
        } catch {
            toastr.error('当前酒馆无法从这里改群聊名');
            return false;
        }
    }
    const character = c.characters.find(ch => ch.avatar === x.avatar);
    if (!character) return false;
    const res = await apiPost('/api/chats/rename', { is_group: false, avatar_url: x.avatar, original_file: `${current}.jsonl`, renamed_file: `${name}.jsonl` });
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (!data || data.error) {
        toastr.error('改名失败');
        return false;
    }
    const next = data.sanitizedFileName || name;
    const wasOpen = ccIsCurrent(x);
    let linked = true;
    if (character.chat === current) {
        character.chat = next;
        if (wasOpen) $('#selected_chat_pole').val(next);
        linked = await postCharUpdate({ avatar: x.avatar, chat: next });
    }
    await ccMoveChatReferences(x.avatar, null, current, next);
    if (!linked) toastr.warning(`文件已改名为「${next}」，但角色卡的聊天入口保存失败`);
    else toastr.success('聊天已改名');
    if (wasOpen && currentChatOwner() === chatOwnerKey(x.avatar, null) && favChatId() === next) await c.reloadCurrentChat?.();
    return true;
}

async function ccRename(key) {
    const x = cc.list.find(file => file.key === key);
    if (!x || cc.renaming || cc.deleting) return;
    cc.renaming = true;
    try {
        if (await renameChatFile(x, cc.list)) await ccLoad();
    } finally {
        cc.renaming = false;
    }
}

async function ccLoad() {
    const c = ctx();
    const kept = $('#rs_panel .rs_cc_list').length > 0;
    if (!kept) $('#rs_panel .rs_cc').html('<div class="rs_empty">正在读取……</div>');
    let data = [];
    try {
        const res = await apiPost('/api/chats/recent', { max: 100000 });
        if (!res?.ok) throw new Error(String(res?.status));
        data = await res.json();
    } catch (e) {
        console.error('[重生成拼接] 读取聊天文件失败', e);
        $('#rs_panel .rs_cc').html('<div class="rs_empty">读不到聊天文件</div>');
        return;
    }
    cc.list = (Array.isArray(data) ? data : []).map(x => {
        const ch = x.avatar && c.characters.find(y => y.avatar === x.avatar);
        const gr = x.group && (c.groups || []).find(g => g.id === x.group);
        const empty = !x.chat_items || /^\[The (chat|message) is empty\]$/.test(String(x.mes));
        const ok = x.group ? 'g:' + x.group : 'c:' + x.avatar;
        return {
            ...x,
            ok,
            file_id: String(x.file_name || '').replace(/\.jsonl$/i, ''),
            key: `${ok}/${x.file_name}`,
            owner: ch?.name || gr?.name || String(x.avatar || x.group || '').replace(/\.png$/, ''),
            missing: !ch && !gr,
            bad: empty || (!ch && !gr),
        };
    }).sort((a, b) => b.bad - a.bad || a.owner.localeCompare(b.owner, 'zh'));
    cc.sel.clear();
    if (kept) ccRenderList();
    else ccRender();
}

function ccRender() {
    $('#rs_panel .rs_cc').html(`
<div class="rs_cc_bar">
  <span class="rs_cc_sum"></span>
  <span class="rs_chip rs_cc_bad${cc.badOnly ? ' rs_on' : ''}">只看有问题的</span>
</div>
<div class="rs_pz_filter"><input type="text" class="rs_cc_q" placeholder="搜索角色、聊天名或内容"></div>
<div class="rs_cc_list"></div>
<div class="rs_cc_bar">
  <span class="rs_chip rs_cc_all">全选</span>
  <div class="menu_button rs_cc_del"></div>
</div>`);
    ccRenderList();
}

function ccRows() {
    const q = String($('#rs_panel .rs_cc_q').val() || '').trim().toLowerCase();
    return cc.list.filter(x => (!cc.badOnly || x.bad)
        && (!q || [x.file_name, x.owner, x.mes].some(v => String(v || '').toLowerCase().includes(q))));
}

function ccRenderList() {
    const q = String($('#rs_panel .rs_cc_q').val() || '').trim();
    const rows = ccRows();
    const groups = new Map();
    rows.forEach(x => {
        if (!groups.has(x.ok)) groups.set(x.ok, []);
        groups.get(x.ok).push(x);
    });
    const owners = [...groups.keys()].map(k => ({ id: k, name: groups.get(k)[0].owner }));
    const labels = nameLabels(owners, null);
    const order = owners.sort((a, b) => groups.get(b.id).some(x => x.bad) - groups.get(a.id).some(x => x.bad) || a.name.localeCompare(b.name, 'zh'));
    const row = x => {
        const tags = [x.missing && '角色不存在', !x.missing && x.bad && '可能损坏'].filter(Boolean).map(t => `<span class="rs_pz_tag rs_pz_diff">${t}</span>`).join('');
        const pv = `${x.chat_items || 0} 条 · ${x.file_size || ''} · ${String(x.mes || '').replace(/\s+/g, ' ').slice(0, CC_PREVIEW)}`;
        return `<div class="rs_pz_row rs_cc_row${cc.sel.has(x.key) ? ' rs_pz_sel' : ''}" data-k="${escapeHtml(x.key)}"><span class="rs_cb_hit"><span class="rs_cb"></span></span><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(x.file_name.replace(/\.jsonl$/, ''))}</span>${tags}</div><div class="rs_pz_pv">${escapeHtml(pv)}</div></div>${x.missing ? '' : '<button type="button" class="rs_plain_action rs_cc_rename">改名</button>'}</div>`;
    };
    const html = order.map(o => {
        const items = groups.get(o.id);
        const open = !!q || cc.open.has(o.id);
        const nb = items.filter(x => x.bad).length;
        const all = items.every(x => cc.sel.has(x.key));
        const some = items.some(x => cc.sel.has(x.key));
        return `<div class="rs_pz_row rs_pz_div rs_cc_head${all ? ' rs_pz_sel' : ''}" data-g="${escapeHtml(o.id)}"><span class="rs_cb_hit"><span class="rs_cb${some && !all ? ' rs_cb_part' : ''}"></span></span><span class="rs_pz_fold fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}"></span><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(labels.get(o.id))}</span><span class="rs_pz_cnt">${items.length} 个</span>${nb && !cc.badOnly ? `<span class="rs_pz_tag rs_pz_diff">${nb} 个有问题</span>` : ''}</div></div></div>`
            + (open ? items.map(row).join('') : '');
    }).join('');
    $('#rs_panel .rs_cc_list').html(html || `<div class="rs_empty">${q ? '没有符合的聊天' : cc.badOnly ? '没有找到有问题的聊天文件' : '没有聊天文件'}</div>`);
    $('#rs_panel .rs_cc_sum').text(`共 ${cc.list.length} 个，可能有问题 ${cc.list.filter(x => x.bad).length} 个`);
    $('#rs_panel .rs_cc_bad').toggleClass('rs_on', cc.badOnly);
    $('#rs_panel .rs_cc_del').toggleClass('rs_off', !cc.sel.size).text(`删除选中（${cc.sel.size}）`);
}

function ccToggleGroup(g) {
    const items = ccRows().filter(x => x.ok === g);
    const all = items.every(x => cc.sel.has(x.key));
    items.forEach(x => (all ? cc.sel.delete(x.key) : cc.sel.add(x.key)));
}


function chatApi(op, x, chat) {
    const g = !!x.group;
    const url = `/api/chats/${g ? 'group/' : ''}${op}`;
    if (g) return apiPost(url, op === 'save' ? { id: x.file_id, chat, force: true } : { id: x.file_id });
    if (op === 'delete') return apiPost(url, { chatfile: `${x.file_id}.jsonl`, avatar_url: x.avatar });
    return apiPost(url, { ch_name: x.owner, file_name: x.file_id, avatar_url: x.avatar, ...(op === 'save' ? { chat, force: true } : {}) });
}

async function chatGet(x) {
    const r = await chatApi('get', x);
    return r?.ok ? await r.json().catch(() => null) : null;
}

async function ccRemove(x, force = false) {
    if (ccIsCurrent(x)) return false;
    if (force) return !!(await chatApi('delete', x))?.ok;
    const body = await chatGet(x);
    if (!Array.isArray(body) || !body.length) return 'unreadable';
    if (ccIsCurrent(x)) return false;
    const id = pzUid();
    if (!await binAdd({ id, type: 'chat', label: x.file_id, sub: `${x.owner} · ${body.length - 1} 条`, data: { group: x.group || null, avatar: x.avatar || null, owner: x.owner, file_id: x.file_id, chat: body } })) {
        toastr.error(`「${x.file_id}」没能备份进回收站，为了安全没有删`);
        return false;
    }
    if (ccIsCurrent(x)) {
        await binDrop([id]);
        return false;
    }
    return !!(await chatApi('delete', x))?.ok;
}

async function ccDelete() {
    if (cc.renaming || cc.deleting) return;
    cc.deleting = true;
    try {
        const picks = cc.list.filter(x => cc.sel.has(x.key));
        const go = picks.filter(x => !ccIsCurrent(x));
        if (go.length !== picks.length) toastr.warning('正在打开的聊天不会删，先切到别的聊天');
        if (!go.length || !(await askConfirm(`删掉选中的 ${go.length} 个聊天文件？可以在回收站找回`))) return;
        let ok = 0;
        const bad = [];
        for (const x of go) {
            const r = await ccRemove(x);
            if (r === 'unreadable') bad.push(x);
            else if (r) ok++;
        }
        if (bad.length && await askConfirm(`有 ${bad.length} 个文件读不到内容（空的或已损坏：${bad.slice(0, 5).map(x => `「${x.file_id}」`).join('')}${bad.length > 5 ? '…' : ''}），没法备份进回收站。要直接删掉吗？删了找不回。`)) {
            for (const x of bad) if (await ccRemove(x, true)) ok++;
        }
        toastr[ok === go.length ? 'success' : 'warning'](`删掉了 ${ok} 个${ok < go.length ? `，${go.length - ok} 个没删成` : ''}`);
        await ccLoad();
        if (!ctx().getCurrentChatId?.()) {
            try { await (await import('/scripts/welcome-screen.js')).openWelcomeScreen?.({ force: true }); } catch { }
        }
    } finally {
        cc.deleting = false;
    }
}

const LO_CORE_KEYS = new Set(['apiUrl', 'apiKey', 'autoConnect', 'notifyUpdates', 'disabledExtensions', 'expressionOverrides', 'character_allowed_regex', 'preset_allowed_regex', 'regex', 'regex_presets', 'variables', 'attachments', 'character_attachments', 'disabled_attachments', 'memory', 'note', 'caption', 'expressions', 'connectionManager', 'dice', 'tts', 'sd', 'chromadb', 'translate', 'objective', 'quickReply', 'quickReplyV2', 'randomizer', 'speech_recognition', 'rvc', 'hypebot', 'vectors', 'gallery', 'cfg', 'summarize', 'tokenCounter', 'assets', 'idle', 'webllm', 'audio', 'cache']);
const LO_CORE_LS = /^(?:SillyTavern|sillytavern|st[_.-]|ST_|tavern|Tavern|localforage|loglevel|debug|toastr|i18n|language|lang|theme|kobold|ooba|NovelAI|LastCharacter|selectedCharacter|power_user|user_|persona|swipe|chat_|char_|world|WI|extensions?_)/;
const LO_CORE_DB = /^(?:regenSplice|localforage|keyval-store|SillyTavern|sillytavern|st-|ST_)/i;
const LO_PREVIEW = 600;
const LO_MAX_FILES = 40;
const LO_PEEK = 90;
const LO_CORE_FILES = ['/script.js', '/scripts/power-user.js', '/scripts/RossAscends-mods.js', '/scripts/world-info.js', '/scripts/openai.js', '/scripts/extensions.js', '/scripts/utils.js', '/scripts/util/AccountStorage.js', '/scripts/tags.js', '/scripts/bookmarks.js', '/scripts/chats.js', '/scripts/i18n.js', '/scripts/BulkEditOverlay.js', '/scripts/popup.js', '/scripts/slash-commands.js', '/scripts/textgen-settings.js', '/scripts/kai-settings.js', '/scripts/nai-settings.js', '/scripts/horde.js', '/scripts/personas.js', '/scripts/secrets.js', '/scripts/templates.js', '/scripts/welcome-screen.js', '/scripts/group-chats.js', '/scripts/instruct-mode.js', '/scripts/sysprompt.js', '/scripts/reasoning.js'];
const lo = { scan: null, busy: false, open: new Set() };
const loNorm = v => String(v || '').toLowerCase().replace(/^(?:sillytavern|st)[-_]?/, '').replace(/[^a-z0-9一-鿿]/g, '');
const loSize = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const loJson = v => {
    try { return JSON.stringify(v) ?? ''; } catch { return ''; }
};

async function loText(url) {
    try {
        const r = await fetch(url, { cache: 'no-store' });
        return r.ok ? await r.text() : '';
    } catch {
        return '';
    }
}

async function loModule(entry) {
    const seen = new Set();
    const out = [];
    const queue = [entry];
    while (queue.length && seen.size < LO_MAX_FILES) {
        const url = queue.shift();
        if (seen.has(url)) continue;
        seen.add(url);
        const text = await loText(url);
        out.push(text);
        for (const m of text.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
            try {
                const next = new URL(m[1], new URL(url, location.href)).pathname;
                if (next.startsWith('/scripts/extensions/') && !seen.has(next)) queue.push(next);
            } catch { }
        }
    }
    return out.join('\n');
}

async function loCorpus() {
    const c = ctx();
    const parts = [];
    const core = [];
    const names = [];
    const installed = [];
    let list = [];
    try {
        const r = await fetch('/api/extensions/discover', { headers: c.getRequestHeaders() });
        if (r.ok) list = await r.json();
    } catch { }
    for (const x of Array.isArray(list) ? list : []) {
        const name = String(x?.name ?? x ?? '');
        if (!name) continue;
        const third = name.startsWith('third-party/');
        if (third) names.push(name.split('/').pop());
        const text = await loText(`/scripts/extensions/${name}/manifest.json`);
        if (!text) continue;
        let js = '';
        let man = null;
        try { man = JSON.parse(text); } catch { }
        js = man?.js || '';
        if (third) installed.push({ folder: name.split('/').pop(), title: String(man?.display_name || name.split('/').pop()) });
        const code = js ? await loModule(`/scripts/extensions/${name}/${js}`) : '';
        (third ? parts : core).push(text, code);
        if (!third) core.push(name);
    }
    for (const f of LO_CORE_FILES) core.push(await loText(f));
    use.quiet++;
    try {
        for (const [k, v] of Object.entries(c.extensionSettings || {})) if (/tavern|helper|script|slash|jsr/i.test(k)) parts.push(loJson(v));
    } finally { use.quiet--; }
    for (const ch of c.characters || []) parts.push(loJson(ch?.data?.extensions));
    try { parts.push(loJson((await pzPM())?.getPresetList?.()?.presets)); } catch { }
    return { text: parts.join('\n'), core: { text: core.join('\n'), names: [] }, names: names.map(loNorm).filter(n => n.length >= 3), installed, ok: list.length > 0 };
}

function loOwner(key, corpus) {
    const k = loNorm(key);
    if (k.length < 3) return null;
    return corpus.installed?.find(x => [x.folder, x.title].map(loNorm).some(n => n.length >= 3 && (n.includes(k) || k.includes(n)))) || null;
}

function loUsed(key, corpus) {
    if (corpus.text.includes(`'${key}'`) || corpus.text.includes(`"${key}"`) || corpus.text.includes(`\`${key}\``)) return true;
    if (key.length >= 4 && new RegExp(`[.\\[]${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(corpus.text)) return true;
    const k = loNorm(key);
    return k.length >= 3 && corpus.names.some(n => n.includes(k) || k.includes(n));
}

const USE_KEY = 'useLog';
const USE_GRAIN_MS = 10 * 60 * 1000;
const USE_SKIP_MS = 5000;
const USE_FLUSH_MS = 60 * 1000;
const USE_RECENT_DAYS = 7;
const USE_TRUST_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const use = { log: { since: 0, set: {}, ls: {}, db: {} }, dirty: false, quiet: 0, ready: false, wrapped: new Set(), frames: new WeakSet(), skip: new Map() };

function useWho() {
    const all = String(new Error().stack || '').split('\n').filter(l => /\S/.test(l) && !/^Error\b/.test(l.trim()));
    const lines = all.slice(3);
    const caller = lines[0] || '';
    if (/\bstringify\b|structuredClone|st-regen-splice/.test(caller)) return null;
    for (const l of lines) {
        const m = l.match(/\/scripts\/extensions\/(third-party\/)?([^/]+)\//);
        if (m) return m[1] ? m[2] : `酒馆自带·${m[2]}`;
        if (/blob:|about:srcdoc|<anonymous>|eval/.test(l)) return '酒馆助手脚本';
    }
    return lines.some(l => /\/script\.js|\/scripts\//.test(l)) ? '酒馆' : '';
}

function useMark(src, key) {
    if (use.quiet || key == null) return;
    const book = use.log[src];
    const old = book[key];
    const now = Date.now();
    if (old && now - old.t < USE_GRAIN_MS) return;
    const sk = `${src}:${key}`;
    if (now - (use.skip.get(sk) || 0) < USE_SKIP_MS) return;
    const who = useWho();
    if (who === null) return void use.skip.set(sk, now);
    book[key] = { t: now, by: who || old?.by || '' };
    use.dirty = true;
}

function useQuiet(fn) {
    use.quiet++;
    try { return fn(); } finally { use.quiet--; }
}

function useWrapSettings() {
    const es = ctx().extensionSettings;
    if (!es) return;
    for (const key of Object.keys(es)) {
        if (key === MODULE || LO_CORE_KEYS.has(key) || use.wrapped.has(key)) continue;
        const d = Object.getOwnPropertyDescriptor(es, key);
        if (!d || !d.configurable || d.get || d.set) continue;
        let value = d.value;
        try {
            Object.defineProperty(es, key, {
                configurable: true,
                enumerable: d.enumerable,
                get() {
                    useMark('set', key);
                    return value;
                },
                set(v) {
                    useMark('set', key);
                    value = v;
                },
            });
            use.wrapped.add(key);
        } catch { }
    }
    for (const key of use.wrapped) if (!Object.hasOwn(es, key)) use.wrapped.delete(key);
}

function useHookRealm(win) {
    try {
        if (!win || use.frames.has(win)) return;
        use.frames.add(win);
        const SP = win.Storage?.prototype;
        if (SP && !SP.__rsUse) {
            const { getItem, setItem, removeItem } = SP;
            const local = st => {
                try { return st === win.localStorage; } catch { return false; }
            };
            SP.getItem = function (k) {
                if (local(this)) useMark('ls', String(k));
                return getItem.call(this, k);
            };
            SP.setItem = function (k, v) {
                if (local(this)) useMark('ls', String(k));
                return setItem.call(this, k, v);
            };
            SP.removeItem = function (k) {
                if (local(this)) useMark('ls', String(k));
                return removeItem.call(this, k);
            };
            Object.defineProperty(SP, '__rsUse', { value: true });
        }
        const FP = win.IDBFactory?.prototype;
        if (FP && !FP.__rsUse) {
            const open = FP.open;
            FP.open = function (name, ...rest) {
                useMark('db', String(name));
                return open.call(this, name, ...rest);
            };
            Object.defineProperty(FP, '__rsUse', { value: true });
        }
    } catch { }
}

function useHookFrames(root) {
    const hook = f => {
        const run = () => {
            try { useHookRealm(f.contentWindow); } catch { }
        };
        run();
        f.addEventListener('load', run);
    };
    root.querySelectorAll?.('iframe').forEach(hook);
    return hook;
}

async function useFlush() {
    useWrapSettings();
    if (!use.ready || !use.dirty) return;
    use.dirty = false;
    const mine = use.log;
    const merged = await idbUpdate(USE_KEY, old => {
        const base = old && !Array.isArray(old) ? old : {};
        const out = { since: Math.min(base.since || mine.since, mine.since), set: { ...base.set }, ls: { ...base.ls }, db: { ...base.db } };
        for (const src of ['set', 'ls', 'db']) {
            for (const [k, v] of Object.entries(mine[src])) if (!out[src][k] || out[src][k].t < v.t) out[src][k] = v;
        }
        return out;
    });
    if (merged) use.log = merged;
    else use.dirty = true;
}

async function useStart() {
    useHookRealm(window);
    const hook = useHookFrames(document);
    new MutationObserver(records => {
        for (const r of records) for (const n of r.addedNodes) {
            if (n.nodeType !== 1) continue;
            if (n.tagName === 'IFRAME') hook(n);
            else if (n.querySelector?.('iframe')) n.querySelectorAll('iframe').forEach(hook);
        }
    }).observe(document.body, { childList: true, subtree: true });
    useWrapSettings();
    const saved = await idbGet(USE_KEY);
    const base = saved && !Array.isArray(saved) ? saved : {};
    const now = Date.now();
    use.log = { since: base.since || now, set: { ...base.set, ...use.log.set }, ls: { ...base.ls, ...use.log.ls }, db: { ...base.db, ...use.log.db } };
    use.ready = true;
    use.dirty = true;
    setInterval(useFlush, USE_FLUSH_MS);
    document.addEventListener('visibilitychange', () => { if (document.hidden) useFlush(); });
    window.addEventListener('pagehide', useFlush);
}

function useLast(src, key) {
    return use.log[src]?.[key] || null;
}

const useAgo = t => {
    const d = Math.floor((Date.now() - t) / DAY_MS);
    return d <= 0 ? '今天' : `${d} 天前`;
};

async function loScan() {
    if (lo.busy) return;
    lo.busy = true;
    loRender();
    try {
        const c = ctx();
        use.quiet++;
        const corpus = await loCorpus();
        await useFlush();
        const rows = [];
        for (const [key, value] of Object.entries(c.extensionSettings || {})) {
            const kind = key === MODULE ? 'ours' : LO_CORE_KEYS.has(key) || loUsed(key, corpus.core) ? 'core' : loUsed(key, corpus) ? 'used' : 'orphan';
            const text = loJson(value);
            rows.push({ src: 'set', key, size: text.length, kind, owner: loOwner(key, corpus)?.title || '', peek: text.slice(0, LO_PEEK) });
        }
        let store = null;
        try { store = window.localStorage; } catch { }
        for (let i = 0; store && i < store.length; i++) {
            const key = store.key(i);
            if (key === null) continue;
            const kind = LO_CORE_LS.test(key) || loUsed(key, corpus.core) ? 'core' : loUsed(key, corpus) ? 'used' : 'orphan';
            const text = store.getItem(key) || '';
            rows.push({ src: 'ls', key, size: text.length * 2, kind, owner: loOwner(key, corpus)?.title || '', peek: text.slice(0, LO_PEEK) });
        }
        let dbs = [];
        try { dbs = (await indexedDB.databases?.()) || []; } catch { }
        for (const d of dbs) {
            if (!d?.name) continue;
            const kind = d.name === 'regenSplice' ? 'ours' : LO_CORE_DB.test(d.name) || loUsed(d.name, corpus.core) ? 'core' : loUsed(d.name, corpus) ? 'used' : 'orphan';
            rows.push({ src: 'db', key: d.name, size: -1, kind, owner: loOwner(d.name, corpus)?.title || '', peek: '' });
        }
        use.quiet--;
        const days = (Date.now() - (use.log.since || Date.now())) / DAY_MS;
        for (const r of rows) {
            r.last = useLast(r.src, r.key);
            if (r.kind !== 'orphan' && r.kind !== 'used') continue;
            const recent = r.last && Date.now() - r.last.t < USE_RECENT_DAYS * DAY_MS;
            if (r.kind === 'orphan' && recent) r.kind = 'used';
            else if (r.kind === 'orphan' && !r.last && days >= USE_TRUST_DAYS) r.kind = 'likely';
        }
        lo.scan = { rows, ok: corpus.ok, at: Date.now(), days, installed: corpus.installed };
    } finally {
        if (use.quiet) use.quiet = 0;
        lo.busy = false;
        loRender();
    }
}

function loRender() {
    const $box = $('#rs_panel .rs_lo');
    if (!$box.length) return;
    if (lo.busy) return $box.html('<div class="rs_fav_note">正在扫描已装的插件和脚本…</div>');
    if (!lo.scan) return $box.html('');
    const SRC = { set: '酒馆插件设置', ls: '浏览器本地存储', db: '浏览器数据库' };
    const KIND = { likely: '很可能是残留', orphan: '没找到谁在用', used: '有插件或脚本在用', core: '酒馆自带', ours: '本插件' };
    const days = Math.floor(lo.scan.days || 0);
    const seen = r => r.last ? `${useAgo(r.last.t)}有${r.last.by ? `「${r.last.by}」` : ''}用过` : days >= 1 ? `记录了 ${days} 天，没人碰过` : '';
    const who = r => {
        if (r.kind === 'ours') return '重生成拼接自己的数据';
        if (r.kind === 'core') return '酒馆本身要用的';
        if (r.owner) return `名字对得上已装插件「${r.owner}」`;
        if (r.last?.by) return `「${r.last.by}」在用`;
        if (r.kind === 'used') return '已装插件或酒馆助手脚本的代码里提到了它';
        if (r.src === 'set') return '已装插件里没有对得上的，像是删掉的插件留下的设置';
        if (r.src === 'ls') return '已装插件和脚本里都搜不到，可能是删掉的酒馆助手脚本、美化或插件存的';
        return '已装插件和脚本里都搜不到';
    };
    const preview = r => {
        if (r.src === 'db') return '浏览器数据库看不了内容';
        let v = '';
        if (r.src === 'set') v = useQuiet(() => loJson(ctx().extensionSettings?.[r.key]));
        else try { v = useQuiet(() => localStorage.getItem(r.key)) || ''; } catch { }
        return v.length > LO_PREVIEW ? `${v.slice(0, LO_PREVIEW)}…` : v;
    };
    const row = r => {
        const k = `${r.src}:${r.key}`;
        return `<div class="rs_pz_row rs_lo_row" data-src="${r.src}" data-key="${escapeHtml(r.key)}"><div class="rs_pz_main"><div class="rs_pz_name"><span class="rs_pz_nm">${escapeHtml(r.key)}</span><span class="rs_pz_cat_tag">${SRC[r.src]}</span>${r.size >= 0 ? `<span class="rs_pz_cat_tag">${loSize(r.size)}</span>` : ''}</div><div class="rs_pz_pv">${escapeHtml([who(r), r.kind === 'core' || r.kind === 'ours' ? '' : seen(r)].filter(Boolean).join(' · '))}</div>${r.peek && !lo.open.has(k) ? `<div class="rs_pz_pv rs_lo_peek">里面存的：${escapeHtml(r.peek.replace(/\s+/g, ' '))}${r.size > LO_PEEK ? '…' : ''}</div>` : ''}${lo.open.has(k) ? `<pre class="rs_fav_raw rs_lo_pv">${escapeHtml(preview(r))}</pre>` : ''}</div><button type="button" class="rs_pz_card_btn rs_lo_act" data-a="look">${lo.open.has(k) ? '收起' : '看看'}</button>${r.kind === 'core' || r.kind === 'ours' ? '' : '<button type="button" class="rs_pz_card_btn rs_pz_card_del rs_lo_act" data-a="del">删除</button>'}</div>`;
    };
    const rows = lo.scan.rows;
    const likely = rows.filter(r => r.kind === 'likely').sort((a, b) => b.size - a.size);
    const orphan = rows.filter(r => r.kind === 'orphan').sort((a, b) => b.size - a.size);
    const rest = rows.filter(r => r.kind !== 'orphan' && r.kind !== 'likely');
    const restHtml = ['used', 'core', 'ours'].map(kind => {
        const list = rest.filter(r => r.kind === kind);
        return list.length ? `<details class="rs_lo_grp"><summary class="rs_pz_row">${KIND[kind]} · ${list.length} 个</summary>${list.map(row).join('')}</details>` : '';
    }).join('');
    $box.html(`${lo.scan.ok ? '' : '<div class="rs_fav_note">没拿到已装插件的列表，判断可能不准，删之前先「看看」内容。</div>'}
<div class="rs_fav_note">每条都写了「看起来是谁的」和「里面存的」。认得出是已经删掉的插件、脚本或美化留下的，再删。${days < USE_TRUST_DAYS ? `使用记录才开始 ${days} 天，正常用几天酒馆再扫，会多出「很可能是残留」一组，更准。` : `已经记录了 ${days} 天谁在用哪些数据。`}插件设置和本地存储删了会先进回收站；浏览器数据库删了找不回来。</div>
${lo.scan.installed?.length ? `<details class="rs_lo_grp"><summary class="rs_pz_row">你现在装着的插件 · ${lo.scan.installed.length} 个（拿来对照）</summary><div class="rs_lo_inst">${lo.scan.installed.map(x => `<div>${escapeHtml(x.title)}${x.title !== x.folder ? `<small>（${escapeHtml(x.folder)}）</small>` : ''}</div>`).join('')}</div></details>` : ''}
${likely.length ? `<div class="rs_lo_h">很可能是残留 · ${likely.length} 个（名字搜不到，这些天也没人碰过）</div>${likely.map(row).join('')}` : ''}
${orphan.length ? `<div class="rs_lo_h">没找到谁在用 · ${orphan.length} 个</div>${orphan.map(row).join('')}` : ''}
${likely.length || orphan.length ? '' : '<div class="rs_fav_note">没找到残留。</div>'}${restHtml}`);
}

async function loAct(a, src, key) {
    const k = `${src}:${key}`;
    if (a === 'look') {
        if (lo.open.has(k)) lo.open.delete(k);
        else lo.open.add(k);
        return loRender();
    }
    const r = lo.scan?.rows.find(x => x.src === src && x.key === key);
    if (!r || r.kind === 'core' || r.kind === 'ours') return;
    const c = ctx();
    const warn = r.kind === 'used' ? '\n\n注意：有已装的插件或脚本好像在用它，删了可能让那个插件出问题。' : '';
    if (src === 'db') {
        if (!(await askConfirm(`删除浏览器数据库「${key}」？这个不进回收站，删了就找不回来。${warn}`))) return;
        const ok = await new Promise(res => {
            const q = indexedDB.deleteDatabase(key);
            q.onsuccess = () => res(true);
            q.onerror = () => res(false);
            q.onblocked = () => res('blocked');
        });
        if (ok === 'blocked') toastr.info('还有页面在用它，刷新酒馆以后会删掉');
        else if (!ok) return toastr.error('没删掉');
    } else {
        if (!(await askConfirm(`删除「${key}」？会先放进回收站，${BIN_DAYS} 天内能恢复。${warn}`))) return;
        let value;
        if (src === 'set') value = useQuiet(() => structuredClone(c.extensionSettings[key]));
        else value = useQuiet(() => localStorage.getItem(key));
        if (!(await binAdd({ type: src === 'set' ? 'extset' : 'ls', label: key, sub: `${src === 'set' ? '酒馆插件设置' : '浏览器本地存储'} · ${loSize(r.size)}`, data: { key, value } }))) return toastr.error(`没放进回收站，没删（${idbWhy()}）`);
        if (src === 'set') {
            delete c.extensionSettings[key];
            c.saveSettingsDebounced();
        } else localStorage.removeItem(key);
    }
    lo.scan.rows = lo.scan.rows.filter(x => x !== r);
    lo.open.delete(k);
    loRender();
    toastr.success(src === 'db' ? '删了' : '删了，回收站里能找回');
}

const setOpen = new Set(['look']);

function renderSettings() {
    const s = settings();
    const color = (k, label) => `<div class="rs_set_color"><span>${label}</span><span class="rs_rx_sw rs_set_sw" data-look="${k}" style="--c:${/^#[0-9a-f]{6}$/i.test(s[k]) ? s[k] : 'transparent'}"></span><span class="rs_set_reset${s[k] ? '' : ' rs_on'}" data-reset="${k}">跟随主题</span></div>`;
    const range = (k, label, unit) => `<label class="rs_set_range"><span>${label}</span><input type="range" class="rs_set_rng" data-look="${k}" min="${LOOK_RANGE[k][0]}" max="${LOOK_RANGE[k][1]}" value="${lookNum(k)}"><b>${lookNum(k)}${unit}</b></label>`;
    const side = ['left', 'right'].includes(s.panelSide);
    const sec = (key, title, body) => `<details class="rs_set_sec" data-sec="${key}"${setOpen.has(key) ? ' open' : ''}><summary>${title}</summary><div class="rs_set_in">${body}</div></details>`;
    const chk = (id, label) => `<label class="checkbox_label"><input type="checkbox" id="${id}"> ${label}</label>`;
    $('#rs_panel .rs_set').html(`
<div class="rs_set_body">
${sec('look', '面板', `
      <div class="rs_set_color"><span>位置</span><span class="rs_set_side">${[['bottom', '底部'], ['left', '左侧栏'], ['right', '右侧栏']].map(([v, t]) => `<span class="rs_chip${(s.panelSide || 'bottom') === v ? ' rs_on' : ''}" data-side="${v}">${t}</span>`).join('')}</span></div>
      ${side ? range('sideWidth', '宽度', 'px') : `${range('panelWidth', '宽度', 'px')}${range('panelHeight', '高度', '%')}`}
      ${range('dim', '背景变暗', '%')}
      ${side ? '<div class="rs_set_note">变暗调到 0：旁边不挡聊天，开着面板也能翻楼。</div>' : ''}
      ${range('editFont', '编辑字号', 'px')}
      ${color('accent', '强调色')}
      ${color('panelBg', '底色')}
      ${color('panelText', '文字')}`)}
${sec('ball', '悬浮球', `
      ${chk('rs_ball_on', '显示入口')}
      <div class="rs_set_color"><span>放在</span><span class="rs_set_spot">${[['float', '悬浮球'], ['bar', '底栏魔棒右边']].map(([v, t]) => `<span class="rs_chip${(s.ballSpot || 'float') === v ? ' rs_on' : ''}" data-spot="${v}">${t}</span>`).join('')}</span></div>
      ${s.ballSpot === 'bar' ? `<div class="rs_bar_icons">${BAR_ICONS.map(ic => `<span class="rs_chip rs_bar_ic${(s.barIcon || 'fa-pen-nib') === ic ? ' rs_on' : ''}" data-ic="${ic}"><i class="fa-solid ${ic}"></i></span>`).join('')}</div>
      <div class="rs_ball_img_row">
        <div class="menu_button" id="rs_bar_upload">用图片当图标</div>
        <input type="file" accept="image/*" id="rs_bar_file" hidden>
      </div>
      <input type="text" id="rs_bar_icon" class="text_pole" placeholder="或填图标名（如 fa-feather）或图片链接" value="${escapeHtml(String(s.barIcon || '').startsWith('data:') ? '' : s.barIcon || '')}">` : `
      ${range('ballOpacity', '透明度', '%')}
      <label class="rs_set_inline">大小<input type="number" id="rs_ball_size" class="text_pole" min="30" max="300"><span>px</span></label>
      <label class="rs_set_inline">形状<select id="rs_ball_shape" class="text_pole"><option value="square">正方形</option><option value="original">原图形状</option></select></label>
      <div class="rs_ball_img_row">
        <div class="menu_button" id="rs_ball_upload">换图片</div>
        <div class="menu_button" id="rs_ball_clear">恢复默认</div>
        <input type="file" accept="image/*" id="rs_ball_file" hidden>
      </div>
      <input type="text" id="rs_ball_url" class="text_pole" placeholder="或者粘贴图片链接">`}`)}
${sec('read', '看聊天', `
      ${chk('rs_vchip_on', '楼层上显示版本切换')}
      ${chk('rs_bchip_on', '楼层上显示分支切换')}
      ${chk('rs_jump_on', '往上翻时显示楼层跳转')}
      ${chk('rs_hold_on', '生成时往上翻不拉回底部')}
      ${chk('rs_jumpguard_on', '防止突然跳回很前面的楼层')}
      <label class="checkbox_label"><input type="checkbox" id="rs_fast_on"> 快速打开：先显示 <input type="number" id="rs_fast_first" class="text_pole rs_set_num" min="2" max="100" step="1"> 楼，后台补到 <input type="number" id="rs_fast_target" class="text_pole rs_set_num" min="0" max="2000" step="10"> 楼（0 = 全部）</label>`)}
${sec('edit', '编辑和选字', `
      ${chk('rs_tap_on', '双击段落直接编辑')}
      ${chk('rs_selguard_on', '选字只选在同一楼')}
      ${chk('rs_selmerge_on', '各插件的选字菜单合成一条')}
      <label class="rs_set_inline">正文标签<input type="text" id="rs_body_tag" class="text_pole" placeholder="比如 content"></label>
      <label class="rs_set_inline">每项存档最多<input type="number" id="rs_snap_keep" class="text_pole" min="2"><span>份</span></label>`)}
${sec('gen', '生成', `
      ${chk('rs_enabled', '重新生成时保留旧版本')}
      <label class="rs_set_inline">每楼最多<input type="number" id="rs_max" class="text_pole" min="2"><span>个版本</span></label>
      ${chk('rs_fmt_on', '生成完自动修格式，让正则能匹配上')}
      ${chk('rs_retry_on', 'API 报错或回空时自动重试')}
      <label class="rs_set_inline">重试<input type="number" id="rs_retry_n" class="text_pole" min="1" max="${RETRY_MAX}"><span>次，每次隔</span><input type="number" id="rs_retry_d" class="text_pole" min="1" max="${RETRY_DELAY_MAX}"><span>秒</span></label>
      ${chk('rs_retry_next', '都失败就换下一个 API')}
      ${chk('rs_trc_on', '出现指定标签就截断')}
      <textarea id="rs_trc_tags" class="text_pole" rows="2" placeholder="一行一个，比如 </content>"></textarea>
      ${chk('rs_trc_hard', '让模型端直接停（挂后台也有效；思维链里提到标签也会停）')}`)}
${sec('more', '欢迎页和手机', `
      ${chk('rs_wsort_on', '欢迎页按角色归类，同名按 1、2、3 排')}
      ${chk('rs_wasst_on', '欢迎页不显示助手消息')}
      ${chk('rs_ime_on', '输入法保护（键盘不乱弹）')}`)}
${sec('files', '聊天文件', `
      <div class="menu_button rs_cc_load">聊天文件管理</div>
      <div class="rs_cc"></div>`)}
</div>`);

    $('#rs_panel .rs_set .rs_set_spot .rs_chip').on('click', function () {
        settings().ballSpot = this.dataset.spot;
        ctx().saveSettingsDebounced();
        renderBall();
        renderSettings();
    });
    const setBarIcon = v => {
        settings().barIcon = v;
        ctx().saveSettingsDebounced();
        renderBall();
        renderSettings();
    };
    $('#rs_panel .rs_set .rs_bar_ic').on('click', function () { setBarIcon(this.dataset.ic); });
    $('#rs_bar_icon').on('change', function () { setBarIcon(this.value.trim()); });
    $('#rs_bar_upload').on('click', () => $('#rs_bar_file').trigger('click'));
    $('#rs_bar_file').on('change', async function () {
        const file = this.files?.[0];
        this.value = '';
        if (!file) return;
        try {
            setBarIcon(await imageForIcon(file, BAR_ICON_PX));
        } catch (e) {
            toastr.error(e?.message === '动图太大' ? '动图超过 3MB，压小一点再传' : '这张图片读取失败，换一张试试');
        }
    });
    $('#rs_panel .rs_set .rs_set_side .rs_chip').on('click', function () {
        settings().panelSide = this.dataset.side;
        applyLook();
        ctx().saveSettingsDebounced();
        renderSettings();
    });
    $('#rs_panel .rs_set .rs_set_sec > summary').on('click', function () {
        const k = this.parentElement.dataset.sec;
        if (this.parentElement.open) setOpen.delete(k);
        else setOpen.add(k);
    });
    $('#rs_panel .rs_set input[data-look]').on('input', function () {
        const k = this.dataset.look;
        settings()[k] = Number(this.value);
        $(this).next('b').text(this.value + (k === 'panelWidth' || k === 'sideWidth' || k === 'editFont' ? 'px' : '%'));
        if (k === 'ballOpacity') $('#rs_ball').css('opacity', lookNum('ballOpacity') / 100);
        applyLook();
        ctx().saveSettingsDebounced();
    });
    $('#rs_panel .rs_set .rs_set_sw').on('click', function () {
        const k = this.dataset.look;
        const sw = this;
        const now = settings()[k] || getComputedStyle(document.getElementById('rs_panel')).getPropertyValue({ accent: '--rs-accent', panelBg: '--rs-bg', panelText: '--rs-text' }[k]).trim();
        cpOpen(now || '#888888', {
            alpha: false,
            onInput: c => {
                settings()[k] = rtFormat('hex', { ...c, a: 1 });
                sw.style.setProperty('--c', settings()[k]);
                $(sw).nextAll('.rs_set_reset').removeClass('rs_on');
                applyLook();
            },
            onDone: () => ctx().saveSettingsDebounced(),
        });
    });
    $('#rs_panel .rs_set .rs_set_reset').on('click', function () {
        settings()[this.dataset.reset] = '';
        $(this).addClass('rs_on').prevAll('.rs_set_sw').css('--c', 'transparent');
        applyLook();
        ctx().saveSettingsDebounced();
    });
    $('#rs_trc_on').prop('checked', s.trcOn).on('change', function () {
        settings().trcOn = this.checked;
        ctx().saveSettingsDebounced();
    });
    $('#rs_trc_tags').val(s.trcTags).on('input', function () {
        settings().trcTags = this.value;
        ctx().saveSettingsDebounced();
    });
    $('#rs_trc_hard').prop('checked', s.trcHard).on('change', function () {
        settings().trcHard = this.checked;
        ctx().saveSettingsDebounced();
    });
    $('#rs_enabled').prop('checked', s.enabled).on('change', function () {
        settings().enabled = this.checked;
        ctx().saveSettingsDebounced();
    });
    $('#rs_max').val(s.maxKeep).on('input', function () {
        settings().maxKeep = Math.max(2, parseInt(this.value) || DEFAULTS.maxKeep);
        ctx().saveSettingsDebounced();
    });
    $('#rs_ball_on').prop('checked', s.ball).on('change', function () {
        settings().ball = this.checked;
        ctx().saveSettingsDebounced();
        renderBall();
    });
    $('#rs_ball_size').val(s.ballSize).on('change', function () {
        settings().ballSize = Math.min(300, Math.max(30, parseInt(this.value) || DEFAULTS.ballSize));
        $(this).val(settings().ballSize);
        ctx().saveSettingsDebounced();
        renderBall();
    });
    const setBallImage = v => {
        settings().ballImage = v;
        ctx().saveSettingsDebounced();
        renderBall();
    };
    $('#rs_ball_url').val(String(s.ballImage).startsWith('data:') ? '' : s.ballImage).on('change', function () {
        setBallImage(this.value.trim());
    });
    $('#rs_ball_shape').val(s.ballShape === 'original' ? 'original' : 'square').on('change', function () {
        settings().ballShape = this.value;
        ctx().saveSettingsDebounced();
        renderBall();
    });
    $('#rs_ball_upload').on('click', () => $('#rs_ball_file').trigger('click'));
    $('#rs_ball_file').on('change', async function () {
        const file = this.files?.[0];
        this.value = '';
        if (!file) return;
        try {
            setBallImage(await imageForIcon(file));
            $('#rs_ball_url').val('');
            toastr.success('悬浮球图片已更换');
        } catch (e) {
            if (e?.message === '动图太大') return toastr.error('动图超过 3MB，压小一点再传');
            toastr.error('这张图片读取失败，换一张试试');
        }
    });
    $('#rs_ball_clear').on('click', () => {
        $('#rs_ball_url').val('');
        setBallImage('');
    });
    $('#rs_vchip_on').prop('checked', s.versionChip).on('change', function () {
        settings().versionChip = this.checked;
        ctx().saveSettingsDebounced();
        updateAllVersionChips();
    });
    $('#rs_fast_on').prop('checked', s.fastOpen).on('change', function () {
        settings().fastOpen = this.checked;
        fastApply();
        ctx().saveSettingsDebounced();
    });
    $('#rs_fast_first').val(s.fastFirst).on('change', function () {
        settings().fastFirst = this.value = Math.max(2, Math.min(100, parseInt(this.value) || 8));
        fastApply();
        ctx().saveSettingsDebounced();
    });
    $('#rs_fast_target').val(s.fastTarget).on('change', function () {
        settings().fastTarget = this.value = Math.max(0, Math.min(2000, parseInt(this.value) || 0));
        ctx().saveSettingsDebounced();
    });
    $('#rs_wsort_on').prop('checked', s.welcomeSort).on('change', function () {
        settings().welcomeSort = this.checked;
        ctx().saveSettingsDebounced();
        if (this.checked) welcomeSortAll();
    });
    $('#rs_wasst_on').prop('checked', s.welcomeNoAsst).on('change', function () {
        settings().welcomeNoAsst = this.checked;
        document.body.classList.toggle('rs_wl_noasst', this.checked);
        ctx().saveSettingsDebounced();
    });
    $('#rs_fmt_on').prop('checked', s.fmtFix).on('change', function () {
        settings().fmtFix = this.checked;
        ctx().saveSettingsDebounced();
    });
    $('#rs_jumpguard_on').prop('checked', s.jumpGuard).on('change', function () {
        settings().jumpGuard = this.checked;
        ctx().saveSettingsDebounced();
    });
    $('#rs_ime_on').prop('checked', s.imeGuard).on('change', function () {
        settings().imeGuard = this.checked;
        ctx().saveSettingsDebounced();
    });
    $('#rs_selmerge_on').prop('checked', s.selMerge).on('change', function () {
        settings().selMerge = this.checked;
        if (!this.checked) smStop();
        ctx().saveSettingsDebounced();
    });
    $('#rs_selguard_on').prop('checked', s.selectGuard).on('change', function () {
        settings().selectGuard = this.checked;
        ctx().saveSettingsDebounced();
        guardSelection();
    });
    $('#rs_tap_on').prop('checked', s.tapEdit).on('change', function () {
        settings().tapEdit = this.checked;
        ctx().saveSettingsDebounced();
        endInlineEdit(true);
    });
    $('#rs_bchip_on').prop('checked', s.branchChip).on('change', function () {
        settings().branchChip = this.checked;
        ctx().saveSettingsDebounced();
        refreshBranches();
    });
    $('#rs_jump_on').prop('checked', s.jumpBar).on('change', function () {
        settings().jumpBar = this.checked;
        ctx().saveSettingsDebounced();
        jumpRender();
    });
    $('#rs_retry_on').prop('checked', s.retryOn).on('change', function () {
        settings().retryOn = this.checked;
        ctx().saveSettingsDebounced();
        if (!this.checked) rtyStop();
    });
    $('#rs_retry_next').prop('checked', s.retryNextApi).on('change', function () {
        settings().retryNextApi = this.checked;
        ctx().saveSettingsDebounced();
    });
    $('#rs_retry_n').val(s.retryTimes).on('change', function () {
        settings().retryTimes = Math.min(RETRY_MAX, Math.max(1, Math.round(Number(this.value)) || 1));
        this.value = settings().retryTimes;
        ctx().saveSettingsDebounced();
    });
    $('#rs_retry_d').val(s.retryDelay).on('change', function () {
        settings().retryDelay = Math.min(RETRY_DELAY_MAX, Math.max(1, Math.round(Number(this.value)) || 1));
        this.value = settings().retryDelay;
        ctx().saveSettingsDebounced();
    });
    $('#rs_hold_on').prop('checked', s.holdScroll).on('change', function () {
        settings().holdScroll = this.checked;
        ctx().saveSettingsDebounced();
        if (!this.checked) scr.held = false;
    });



    $('#rs_body_tag').val(s.readerBody).on('input', function () {
        settings().readerBody = this.value.trim();
        ctx().saveSettingsDebounced();
    });
    $('#rs_panel .rs_cc_load').on('click', ccLoad);
    $('#rs_panel .rs_cc').on('click', '.rs_cc_row', function (e) {
        const k = this.dataset.k;
        if ($(e.target).closest('.rs_cc_rename').length) return ccRename(k);
        flip(cc.sel, k);
        ccRenderList();
    }).on('click', '.rs_cc_head', function (e) {
        const g = this.dataset.g;
        if ($(e.target).closest('.rs_cb_hit').length) ccToggleGroup(g);
        else flip(cc.open, g);
        ccRenderList();
    }).on('input', '.rs_cc_q', ccRenderList).on('click', '.rs_cc_bad', () => {
        cc.badOnly = !cc.badOnly;
        ccRenderList();
    }).on('click', '.rs_cc_all', () => {
        const rows = ccRows();
        const all = rows.length && rows.every(x => cc.sel.has(x.key));
        rows.forEach(x => (all ? cc.sel.delete(x.key) : cc.sel.add(x.key)));
        ccRenderList();
    }).on('click', '.rs_cc_del', ccDelete);
    $('#rs_snap_keep').val(s.snapKeep).on('input', function () {
        settings().snapKeep = Math.max(2, parseInt(this.value) || DEFAULTS.snapKeep);
        ctx().saveSettingsDebounced();
    });
}

jQuery(() => {
    const c = ctx();
    const ev = c.eventTypes || c.event_types;

    pruneSettings();
    useStart();
    injectButtons();
    bindPanelEvents();
    renderBall();
    document.addEventListener('selectionchange', guardSelection);
    cpBind();
    window.addEventListener('message', e => {
        const fr = [...document.querySelectorAll('#rs_panel .rs_rx_frame')].find(f => f.contentWindow === e.source);
        if (fr && Number(e.data?.rsH) > 0) fr.style.height = `${Math.min(RX_PREVIEW_MAX_H, Number(e.data.rsH))}px`;
    });
    const chatBox = chatEl();
    if (chatBox) {
        chatBox.addEventListener('scroll', onChatScroll, { passive: true });
        ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'pointerdown', 'keydown']
            .forEach(t => chatBox.addEventListener(t, scrUser, { passive: true }));
        new MutationObserver(recs => {
            if (recs.some(r => r.attributeName === 'style' && r.target.classList?.contains('del_checkbox'))) holdView({ ...view });
            if (chatEditing()) return;
            scrAnchorSoon();
            ancSoon();
        }).observe(chatBox, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['open', 'style', 'class'] });
    }
    chatBox?.addEventListener('load', ancSoon, true);
    document.addEventListener('click', e => {
        if (!(e.target instanceof Element)) return;
        if (e.target.closest('#option_delete_mes, #dialogue_del_mes_cancel, #dialogue_del_mes_ok') || (e.target.closest('#chat .mes') && document.getElementById('dialogue_del_mes')?.style.display === 'block')) holdView();
        else viewSave();
    }, true);
    document.addEventListener('pointerdown', scrNav, { capture: true, passive: true });
    document.addEventListener('keydown', scrNav, { capture: true, passive: true });
    $(document).on('click', '#rs_jump [data-j]', function () { jumpAct(this.dataset.j); });
    window.visualViewport?.addEventListener('resize', jumpSoon);
    window.visualViewport?.addEventListener('resize', () => { if (tap) keepInView(); });
    addWandMenu();
    setTimeout(addWandMenu, 1500);
    window.addEventListener('resize', () => {
        const el = document.getElementById('rs_ball');
        if (el) placeBall(el.offsetLeft, el.offsetTop);
    });

    c.eventSource.on(ev.GENERATION_STARTED, onGenStarted);
    c.eventSource.on(ev.GENERATION_STARTED, genStart);
    c.eventSource.on(ev.GENERATION_STARTED, rtyStart);
    c.eventSource.on(ev.GENERATION_STARTED, trcStart);
    if (ev.STREAM_TOKEN_RECEIVED) c.eventSource.on(ev.STREAM_TOKEN_RECEIVED, trcToken);
    if (ev.CHAT_COMPLETION_SETTINGS_READY) c.eventSource.on(ev.CHAT_COMPLETION_SETTINGS_READY, trcRequest);
    c.eventSource.on(ev.GENERATION_ENDED, trcEnd);
    c.eventSource.on(ev.GENERATION_STOPPED, trcEnd);
    c.eventSource.on(ev.GENERATION_STOPPED, rtyStop);
    if (ev.CHAT_RENAMED) c.eventSource.on(ev.CHAT_RENAMED, async ({ avatarId, groupId, oldFileName, newFileName } = {}) => {
        const oldFile = branchFileName(oldFileName);
        const newFile = branchFileName(newFileName);
        await ccMoveChatReferences(avatarId, groupId, oldFile, newFile);
    });
    if (ev.CHAT_CHANGED) c.eventSource.on(ev.CHAT_CHANGED, rtyStop);
    c.eventSource.on(ev.GENERATION_ENDED, rtyEnded);
    if (ev.WORLD_INFO_ACTIVATED) c.eventSource.on(ev.WORLD_INFO_ACTIVATED, genWi);
    try { bindGenRequestCapture(); } catch { }
    if (ev.GENERATE_AFTER_COMBINE_PROMPTS) c.eventSource.on(ev.GENERATE_AFTER_COMBINE_PROMPTS, genArm);
    if (ev.GENERATE_AFTER_DATA) c.eventSource.on(ev.GENERATE_AFTER_DATA, genData);
    if (ev.CHAT_COMPLETION_PROMPT_READY) c.eventSource.on(ev.CHAT_COMPLETION_PROMPT_READY, genPromptReady);
    if (ev.CHAT_COMPLETION_SETTINGS_READY) {
        const listen = c.eventSource.makeLast ?? c.eventSource.on;
        listen.call(c.eventSource, ev.CHAT_COMPLETION_SETTINGS_READY, genChatRequest);
    }
    c.eventSource.on(ev.GENERATION_ENDED, genEnd);
    c.eventSource.on(ev.GENERATION_STOPPED, genEnd);
    c.eventSource.on(ev.GENERATION_STARTED, (_t, _o, dryRun) => scrGenStart(dryRun));
    c.eventSource.on(ev.CHARACTER_MESSAGE_RENDERED, onCharRendered);
    [ev.CHARACTER_MESSAGE_RENDERED, ev.USER_MESSAGE_RENDERED, ev.MESSAGE_SWIPED, ev.MESSAGE_UPDATED, ev.MESSAGE_EDITED]
        .filter(Boolean)
        .forEach(e => c.eventSource.on(e, id => setTimeout(() => updateChipsById(id), 0)));
    [ev.MESSAGE_DELETED, ev.MORE_MESSAGES_LOADED, ev.CHAT_CHANGED]
        .filter(Boolean)
        .forEach(e => c.eventSource.on(e, updateAllSoon));
    [ev.MESSAGE_DELETED, ev.MORE_MESSAGES_LOADED, ev.CHAT_CHANGED, ev.CHAT_LOADED]
        .filter(Boolean)
        .forEach(e => c.eventSource.on(e, () => { scr.navAt = Date.now(); }));
    [ev.CHARACTER_MESSAGE_RENDERED, ev.USER_MESSAGE_RENDERED, ev.MESSAGE_SWIPED, ev.MESSAGE_UPDATED, ev.MESSAGE_EDITED]
        .filter(Boolean)
        .forEach(e => c.eventSource.on(e, id => INDENT_RETRY.forEach(ms => setTimeout(() => indentSplitIn(document.querySelector(`#chat .mes[mesid="${id}"] .mes_text`)), ms))));
    fastApply();
    if (ev.CHAT_CHANGED) c.eventSource.on(ev.CHAT_CHANGED, () => {
        clearTimeout(fastTimer);
        fastTimer = setTimeout(fastFill, 700);
    });
    const chatBoxW = document.getElementById('chat');
    if (chatBoxW) new MutationObserver(muts => {
        if (muts.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches?.('.welcomePanel, .recentChat') || n.querySelector?.('.welcomePanel'))))) setTimeout(welcomeSortAll, 0);
        welcomeAsstMark();
    }).observe(chatBoxW, { childList: true });
    setTimeout(welcomeSortAll, 500);
    document.body.classList.toggle('rs_wl_noasst', !!settings().welcomeNoAsst);
    smInstall();
    if (ev.CHAT_CHANGED) {
        c.eventSource.on(ev.CHAT_CHANGED, () => {
            branchInfo = null;
            setTimeout(refreshBranches, 1500);
        });
    }
    updateAllVersionChips();
    refreshBranches();
    installImeGuard();
    tfLocalLoad();
    c.eventSource.on(ev.GENERATION_ENDED, onGenEnded);
    c.eventSource.on(ev.GENERATION_ENDED, () => setTimeout(fmtAuto, 900));
    c.eventSource.on(ev.GENERATION_STOPPED, onGenEnded);
    c.eventSource.on(ev.GENERATION_ENDED, scrGenEnd);
    c.eventSource.on(ev.GENERATION_STOPPED, scrGenEnd);
    c.eventSource.on(ev.CHAT_CHANGED, bindApplySoon);
    c.eventSource.on(ev.CHAT_CHANGED, () => {
        pending = null;
        scr.held = false;
        setTimeout(jumpRender, 300);
        if (state.target?.kind === 'cut' && !cut.busy) cutOpen();
        injectButtons();
        if (state.target?.kind === 'msg') {
            closePanel(true, true);
            toastr.info('切换了聊天，楼层编辑面板已关闭');
        }
    });
});

export { binAdd, binAll, binDrop, binRender, pzLoadPreset, pzWorldList, wiName, chatGet };
