import { binAdd, binAll, binDrop, binRender, pzLoadPreset, pzWorldList, wiName, chatGet } from './index.js';
import { bindNativeBin, nativeChatKey, messageAnchor } from './native-bin.js';

const specialTypes = { messages: 'chat', preset: 'pz', swipe: 'swipe' };

function addNativeItem(item) {
    if (!Object.hasOwn(specialTypes, item.type)) return binAdd(item);
    const label = item.type === 'preset' ? '完整预设 · ' + item.label : item.label;
    const suffix = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
    return binAdd({ ...item, id: 'rs-native-restore-' + suffix, nativeType: item.type,
        type: specialTypes[item.type], label });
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
    try {
        if (await c.saveChat() === false) throw new Error('保存聊天失败');
    } catch (error) { undo(); throw error; }
    return true;
}

jQuery(() => {
    // Chat, character and group IDs change while this module stays loaded.
    const c = new Proxy({}, { get: (_, field) => SillyTavern.getContext()[field] });
    const events = c.eventTypes || c.event_types;
    if (events && c.eventSource?.on) bindNativeBin(c, events, {
        binAdd: addNativeItem,
        pzLoadPreset,
        pzWorldList: data => pzWorldList(data || {}),
        wiName,
        favChatLabel: () => c.getCurrentChatId(),
        chatGet,
    });
    let busy = false;
    document.addEventListener('click', async event => {
        const button = event.target.closest?.('#rs_panel .rs_bin_list [data-a="restore"]');
        const id = button?.closest('[data-id]')?.dataset.id;
        if (!id?.startsWith('rs-native-restore-')) return;
        event.stopPropagation();
        if (busy) return;
        busy = true;
        try {
            const row = (await binAll()).find(x => x.id === id);
            if (!row || !await restore(c, row)) return;
            if (!await binDrop([id])) toastr.warning('恢复完成，回收站条目未移除');
            if (row.nativeType !== 'preset') await c.reloadCurrentChat?.();
            if ($('#rs_panel .rs_kind').val() === 'bin') await binRender();
            toastr.success('已恢复');
        } catch (error) {
            console.error('[重生成拼接] 恢复失败', error);
            toastr.error('恢复操作未完成');
        } finally { busy = false; }
    }, true);
});
