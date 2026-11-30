import './index.js';
import { bindNativeBin, nativeChatKey, messageAnchor } from './native-bin.js';

// Native deletions share the extension's existing bin, expiry and item limit.
let connection;
function database() {
    if (!connection) connection = new Promise((resolve, reject) => {
        const req = indexedDB.open('regenSplice', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('snaps');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    }).catch(error => { connection = null; throw error; });
    return connection;
}
async function accessBin(transform) {
    const db = await database();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('snaps', transform ? 'readwrite' : 'readonly');
        const store = tx.objectStore('snaps');
        const get = store.get('bin');
        let list;
        get.onsuccess = () => {
            list = get.result || [];
            if (transform) store.put(transform(list), 'bin');
        };
        tx.oncomplete = () => resolve(list);
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
}

const specialTypes = { messages: 'chat', preset: 'pz', swipe: 'swipe' };
async function binAdd(item) {
    try {
        const time = Date.now();
        const special = Object.hasOwn(specialTypes, item.type);
        const suffix = globalThis.crypto?.randomUUID?.() || time.toString(36) + Math.random().toString(36).slice(2);
        const id = (special ? 'rs-native-restore-' : 'rs-native-') + suffix;
        const row = { ...item, id, time };
        if (special) {
            row.nativeType = item.type;
            row.type = specialTypes[item.type];
            if (item.type === 'preset') row.label = '完整预设 · ' + row.label;
        }
        await accessBin(list => [row, ...list.filter(x => x.time >= time - 30 * 864e5)].slice(0, 300));
        return true;
    } catch (error) {
        console.error('[重生成拼接] 保存回收站失败', error);
        return false;
    }
}

function savedPreset(pm, name) {
    const { presets, preset_names } = pm.getPresetList();
    const i = Array.isArray(preset_names) ? preset_names.indexOf(name) : preset_names[name];
    return presets[i];
}

async function restore(c, row) {
    const d = row.data;
    if (row.nativeType === 'preset') {
        const pm = c.getPresetManager('openai');
        let name = d.name;
        let n = 1;
        while (savedPreset(pm, name)) name = d.name + ' 恢复 ' + n++;
        await pm.savePreset(name, structuredClone(d.preset));
        return true;
    }
    if (nativeChatKey(c) !== d.key) {
        toastr.warning('先打开原来的聊天再恢复');
        return false;
    }
    let undo;
    if (row.nativeType === 'messages') {
        const next = d.next ? c.chat.findIndex(m => messageAnchor(m) === d.next) : -1;
        const index = next >= 0 ? next : Math.min(d.index, c.chat.length);
        const items = structuredClone(d.items);
        c.chat.splice(index, 0, ...items);
        undo = () => { if (c.chat[index] === items[0]) c.chat.splice(index, items.length); };
    } else if (row.nativeType === 'swipe') {
        const m = messageAnchor(c.chat[d.mes]) === d.anchor ? c.chat[d.mes] : c.chat.find(x => messageAnchor(x) === d.anchor);
        if (!m) { toastr.warning('找不到原楼层'); return false; }
        const previous = m.swipes;
        const info = m.swipe_info;
        m.swipes = [...(previous || [m.mes]), d.text];
        if (Array.isArray(info)) m.swipe_info = [...info, d.info || {}];
        undo = () => { m.swipes = previous; m.swipe_info = info; };
    } else return false;
    try { await c.saveChat(); } catch (error) { undo(); throw error; }
    return true;
}

jQuery(() => {
    // Chat, character and group IDs change while this module stays loaded.
    const c = new Proxy({}, { get: (_, field) => SillyTavern.getContext()[field] });
    bindNativeBin(c, c.eventTypes || c.event_types, {
        binAdd,
        pzLoadPreset(name) {
            const pm = c.getPresetManager('openai');
            const preset = savedPreset(pm, name);
            if (!preset) return null;
            const copy = structuredClone(preset);
            if (name === pm.getSelectedPresetName()) {
                const live = pm.getPresetList().settings;
                if (live?.prompts) copy.prompts = structuredClone(live.prompts);
                if (live?.prompt_order) copy.prompt_order = structuredClone(live.prompt_order);
            }
            return copy;
        },
        pzWorldList: data => Object.values(data.entries).sort((a, b) => (a.displayIndex ?? a.uid) - (b.displayIndex ?? b.uid)),
        wiName: item => item.comment || '条目 ' + item.uid,
        favChatLabel: () => c.getCurrentChatId(),
        async chatGet(x) {
            const response = await fetch(x.group ? '/api/chats/group/get' : '/api/chats/get', {
                method: 'POST', headers: c.getRequestHeaders(),
                body: JSON.stringify(x.group ? { id: x.file_id } : { avatar_url: x.avatar, ch_name: x.owner, file_name: x.file_id }),
            });
            return response.ok ? response.json() : null;
        },
    });
    const busy = new Set();
    document.addEventListener('click', async event => {
        const button = event.target.closest?.('#rs_panel .rs_bin_list [data-a="restore"]');
        const id = button?.closest('[data-id]')?.dataset.id;
        if (!id?.startsWith('rs-native-restore-')) return;
        event.stopPropagation();
        if (busy.has(id)) return;
        busy.add(id);
        try {
            const row = (await accessBin()).find(x => x.id === id);
            if (!row || !await restore(c, row)) return;
            await accessBin(list => list.filter(x => x.id !== id));
            if (row.nativeType !== 'preset') await c.reloadCurrentChat?.();
            if ($('#rs_panel .rs_kind').val() === 'bin') $('#rs_panel .rs_kind').trigger('change');
            toastr.success('已恢复');
        } catch (error) {
            console.error('[重生成拼接] 恢复失败', error);
            toastr.error('恢复操作未完成');
        } finally { busy.delete(id); }
    }, true);
});
