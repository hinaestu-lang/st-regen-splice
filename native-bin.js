export const messageAnchor = m => m && JSON.stringify([m.send_date, m.name, m.is_user]);
export function nativeChatKey(c) {
    return JSON.stringify([c.groupId || '', c.characters?.[c.characterId]?.avatar || '', c.getCurrentChatId?.()]);
}

export function bindNativeBin(c, ev, { binAdd, pzLoadPreset, pzWorldList, wiName, favChatLabel, chatGet }) {
    let pendingMessages;
    let preset;
    let book;
    let file;
    const prepare = read => Promise.resolve().then(read).catch(() => null);
    const finish = async candidate => {
        const item = await candidate;
        if (item) await save(item);
        else toastr.warning('未能读取删除前的内容，回收站没有备份');
    };
    if (ev.PRESET_DELETED) c.eventSource.on(ev.PRESET_DELETED, async ({ apiId, name }) => {
        if (!['openai', 'main'].includes(apiId) || preset?.name !== name) return;
        const pending = preset;
        preset = null;
        await finish(pending.backup);
    });
    for (const [event, group] of [[ev.CHAT_DELETED, false], [ev.GROUP_CHAT_DELETED, true]]) {
        if (event) c.eventSource.on(event, async name => {
            if (!file || file.name !== name || group !== file.group) return;
            const pending = file;
            file = null;
            await finish(pending.backup);
        });
    }
    $(document).on('change', '#world_editor_select', async function () {
        if (!book || Array.from(this.options).some(option => option.text === book.name)) return;
        const pending = book;
        book = null;
        await finish(pending.backup);
    });
    const entries = new Map();
    document.addEventListener('click', event => {
        const button = event.target.closest?.('.mes_edit_delete, #dialogue_del_mes_ok, .delete_entry_button, #world_popup_delete, [data-preset-manager-delete], .PastChat_cross');
        if (!button) return;
        if (button.matches('.PastChat_cross')) {
            const name = button.getAttribute('file_name');
            const group = c.groupId;
            const character = c.characters?.[c.characterId];
            const owner = group ? c.groups?.find(g => g.id === group)?.name : character?.name;
            const target = { file_id: name, group, avatar: character?.avatar, owner };
            file = { name, group: !!group, backup: prepare(async () => {
                const chat = await chatGet(target);
                if (Array.isArray(chat) && chat.length) return { type: 'chat', label: name, sub: owner, data: { ...target, chat } };
            }) };
            return;
        }
        if (button.matches('[data-preset-manager-delete]')) {
            const api = button.dataset.presetManagerDelete;
            if (!(api === 'openai' || (api === 'main' && c.mainApi === 'openai'))) return;
            const pm = c.getPresetManager?.('openai');
            const name = pm?.getSelectedPresetName();
            if (name) preset = { name, backup: prepare(async () => {
                const data = await pzLoadPreset(name);
                if (data) return { type: 'preset', label: name, sub: '聊天补全预设', data: { name, preset: data } };
            }) };
            return;
        }
        if (button.matches('#world_popup_delete')) {
            const name = $('#world_editor_select option:selected').text();
            book = { name, backup: prepare(async () => {
                const data = await c.loadWorldInfo(name);
                if (data?.entries) return { type: 'book', label: name, sub: '酒馆删除', data: { name, data: structuredClone(data) } };
            }) };
            return;
        }
        if (button.matches('.delete_entry_button')) {
            const name = $('#world_editor_select option:selected').text();
            const uid = $(button).data('uid');
            // Start reading before the native confirmation dialog opens.
            const candidate = prepare(async () => {
                const data = await c.loadWorldInfo(name);
                const list = pzWorldList(data);
                const i = list.findIndex(item => String(item.uid) === String(uid));
                if (i >= 0) return { type: 'wi', label: wiName(list[i]), sub: name,
                    data: { name, item: structuredClone(list[i]), after: list[i - 1]?.uid ?? null } };
            });
            entries.set(JSON.stringify([name, uid]), { name, uid, candidate });
            return;
        }
        const index = Number(button.closest('.mes')?.getAttribute('mesid'));
        const m = c.chat[index];
        pendingMessages = { key: nativeChatKey(c), before: c.chat.slice(), index,
            swipes: button.matches('.mes_edit_delete') ? m?.swipes?.slice() : null,
            info: m?.swipe_info?.slice() };
    }, true);
    const save = async item => {
        if (!(await binAdd(item))) toastr.error('回收站保存失败');
    };
    if (ev.WORLDINFO_UPDATED) c.eventSource.on(ev.WORLDINFO_UPDATED, async (name, data) => {
        for (const [key, item] of entries) {
            if (item.name !== name) continue;
            entries.delete(key);
            if (data?.entries && !Object.hasOwn(data.entries, item.uid)) {
                const backup = await item.candidate;
                if (backup) await save(backup);
            }
        }
    });
    const clear = () => { pendingMessages = null; };
    if (ev.CHAT_CHANGED) c.eventSource.on(ev.CHAT_CHANGED, clear);
    if (ev.GENERATION_STARTED) c.eventSource.on(ev.GENERATION_STARTED, clear);
    if (ev.MESSAGE_DELETED) c.eventSource.on(ev.MESSAGE_DELETED, async () => {
        const pending = pendingMessages;
        clear();
        if (!pending || pending.key !== nativeChatKey(c)) return;
        const kept = new Set(c.chat);
        const index = pending.before.findIndex(m => !kept.has(m));
        if (index < 0) return;
        const items = pending.before.filter(m => !kept.has(m));
        await save({ type: 'messages', label: `第 ${index} 楼起 · ${items.length} 条`, sub: favChatLabel(),
            data: { key: pending.key, index, next: messageAnchor(pending.before[index + items.length]), items: structuredClone(items) } });
    });
    if (ev.MESSAGE_SWIPE_DELETED) c.eventSource.on(ev.MESSAGE_SWIPE_DELETED, async ({ messageId, swipeId }) => {
        const pending = pendingMessages;
        clear();
        if (!pending || pending.key !== nativeChatKey(c) || pending.index !== messageId || !pending.swipes ||
            pending.swipes.length !== c.chat[messageId]?.swipes?.length + 1) return;
        await save({ type: 'swipe', label: `第 ${messageId} 楼 · 版本 ${swipeId + 1}`, sub: favChatLabel(),
            data: { key: pending.key, chat: c.getCurrentChatId(), anchor: messageAnchor(c.chat[messageId]),
                mes: messageId, text: pending.swipes[swipeId], info: pending.info?.[swipeId] } });
    });

}
