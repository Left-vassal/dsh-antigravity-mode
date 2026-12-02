import { icon } from './icons.js';

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 1024) return (n || 0) + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 ** 3) return (n / (1024 ** 2)).toFixed(1) + ' MB';
  return (n / (1024 ** 3)).toFixed(1) + ' GB';
}

function classifyFileBadge(name = '', mime = '') {
  const lower = String(name || '').toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  const m = String(mime || '').toLowerCase();
  if (ext === 'pdf' || m === 'application/pdf') return { tone: 'pdf', label: 'PDF', ico: 'deliver-doc' };
  if (['xls', 'xlsx', 'csv', 'tsv', 'numbers'].includes(ext) || m.includes('spreadsheet') || m === 'text/csv') {
    return { tone: 'sheet', label: ext ? ext.toUpperCase() : '表格', ico: 'layers-outline' };
  }
  if (['doc', 'docx', 'pages', 'rtf', 'md', 'markdown', 'txt'].includes(ext) || m.includes('word')) {
    return { tone: 'doc', label: ext ? ext.toUpperCase() : '文档', ico: 'deliver-doc' };
  }
  if (['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'cpp', 'h', 'cs', 'php', 'sh', 'zsh', 'bash', 'json', 'yml', 'yaml', 'toml', 'xml', 'html', 'css', 'scss', 'sql'].includes(ext)) {
    return { tone: 'code', label: ext.toUpperCase(), ico: 'code-outline' };
  }
  if (['zip', 'tar', 'gz', 'tgz', 'bz2', '7z', 'rar', 'dmg'].includes(ext)) {
    return { tone: 'archive', label: ext.toUpperCase(), ico: 'folder-open-outline' };
  }
  if (['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mov', 'webm', 'mkv'].includes(ext) || m.startsWith('audio/') || m.startsWith('video/')) {
    return { tone: 'media', label: ext ? ext.toUpperCase() : '媒体', ico: 'eye-outline' };
  }
  return { tone: 'generic', label: ext ? ext.toUpperCase().slice(0, 6) : '文件', ico: 'deliver-doc' };
}

export function references({
  input, chatId, key = '', getMediaKey = null, load, status, getChats,
  getFavoriteSkills, getFavoriteMcps, onMountTool,
  onOpenLinkDialog, onPreviewImage, onAttachmentsChange
}) {
  const results = document.querySelector('#ref-results');
  const chips = document.querySelector('#attached');
  const picker = document.querySelector('#file-input');
  const add = document.querySelector('#add-file');
  const menu = document.querySelector('#add-menu');
  const dropOverlay = document.querySelector('#drop-overlay');

  const byChat = new Map();
  const removedDraftIds = new Set();
  const cachedCommandsByChat = new Map();
  const cachedFilesByChat = new Map();
  const cachedDirsByChat = new Map();
  let cachedMcpList = null;

  let sequence = 0;
  let entries = [];
  let position = 0;
  let start = 0;
  let end = 0;
  let marker = '';

  function pendingFor(owner) {
    return byChat.get(owner) || [];
  }

  function pending() {
    return pendingFor(chatId());
  }

  function draftPreviewUrl(owner, attId) {
    const mk = typeof getMediaKey === 'function' ? getMediaKey() : '';
    return '/api/chats/' + owner + '/draft/attachments/' + attId + '?key=' + encodeURIComponent(mk);
  }

  function deleteDraftAttachmentFromServer(owner, attId) {
    if (!key || !owner || !attId) return;
    removedDraftIds.add(attId);
    void fetch('/api/chats/' + owner + '/draft/attachments/' + attId, {
      method: 'DELETE',
      headers: { 'x-workbench-key': key }
    }).catch(() => {});
  }

  function persistDraftAttachment(owner, item, file) {
    if (!key || !owner || !file) return;
    const query = new URLSearchParams({
      name: item.name || '附件',
      mime: item.mime || file.type || 'application/octet-stream'
    });
    const url = '/api/chats/' + owner + '/draft/attachments?' + query;
    item.savePromise = fetch(url, {
      method: 'POST',
      headers: { 'x-workbench-key': key, 'Content-Type': 'application/octet-stream' },
      body: file
    }).then(async (res) => {
      if (!res.ok) return null;
      const saved = await res.json().catch(() => null);
      if (!saved?.id) return null;
      if (item.removed) {
        deleteDraftAttachmentFromServer(owner, saved.id);
        return null;
      }
      item.draftId = saved.id;
      if (saved.isImage && !item.previewUrl && !item.data) {
        item.previewUrl = draftPreviewUrl(owner, saved.id);
        if (owner === chatId()) render();
      }
      return saved;
    }).catch(() => null);
  }

  function removeItemAt(owner, index) {
    const cur = byChat.get(owner);
    if (!cur || index < 0 || index >= cur.length) return;
    const [removed] = cur.splice(index, 1);
    if (!cur.length) byChat.delete(owner);
    if (removed) {
      removed.removed = true;
      if (removed.objectUrl) {
        try { URL.revokeObjectURL(removed.objectUrl); } catch {}
      }
      if (removed.draftId) deleteDraftAttachmentFromServer(owner, removed.draftId);
    }
    if (owner === chatId()) render();
    onAttachmentsChange?.(owner);
    if (owner === chatId()) input.dispatchEvent(new Event('input'));
  }

  function close() {
    sequence++;
    results.hidden = true;
    entries = [];
  }

  function render() {
    chips.replaceChildren();
    const owner = chatId();
    const list = pendingFor(owner);
    chips.hidden = list.length === 0;
    for (const [i, f] of list.entries()) {
      const isImg = Boolean(f.previewUrl) || (!f.file && ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(f.mime) && Boolean(f.data));
      if (isImg) {
        const card = document.createElement('div');
        card.className = 'att-thumb-card';
        const imgBtn = document.createElement('button');
        imgBtn.type = 'button';
        imgBtn.className = 'att-thumb-preview';
        imgBtn.title = f.name;
        const img = document.createElement('img');
        const src = f.previewUrl || `data:${f.mime};base64,${f.data}`;
        img.src = src;
        img.alt = f.name;
        imgBtn.append(img);
        imgBtn.onclick = () => onPreviewImage?.(src, f.name);

        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'att-thumb-remove';
        rm.title = '移除 ' + f.name;
        rm.setAttribute('aria-label', '移除 ' + f.name);
        rm.append(icon('close-circle-fill', { size: 16 }));
        rm.onclick = () => removeItemAt(owner, i);
        card.append(imgBtn, rm);
        chips.append(card);
      } else {
        const badgeInfo = classifyFileBadge(f.name, f.mime);
        const card = document.createElement('div');
        card.className = 'att-file-card';
        const badge = document.createElement('span');
        badge.className = `att-file-badge is-${badgeInfo.tone}`;
        badge.append(icon(badgeInfo.ico, { size: 15 }));
        card.append(badge);
        const info = document.createElement('div');
        info.className = 'att-file-info';
        const name = document.createElement('span');
        name.className = 'att-file-name';
        name.textContent = f.name;
        name.title = f.name;
        const size = document.createElement('span');
        size.className = 'att-file-size';
        size.textContent = f.size ? `${badgeInfo.label} · ${formatBytes(f.size)}` : badgeInfo.label;
        info.append(name, size);

        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'att-file-remove';
        rm.title = '移除 ' + f.name;
        rm.setAttribute('aria-label', '移除 ' + f.name);
        rm.append(icon('close-outline', { size: 13 }));
        rm.onclick = () => removeItemAt(owner, i);
        card.append(info, rm);
        chips.append(card);
      }
    }
  }

  function select(i) {
    const entry = entries[i];
    if (!entry) return;
    if (entry.kind === 'link-chat') {
      input.setRangeText('', start, end, 'end');
      close();
      onOpenLinkDialog?.();
      return;
    }
    if (entry.kind === 'mention-mcp') {
      input.setRangeText('', start, end, 'end');
      close();
      onMountTool?.('mcp', entry.mcpId, entry.displayName || entry.mcpId);
      input.focus();
      input.dispatchEvent(new Event('input'));
      return;
    }
    if (entry.kind === 'mention-rule') {
      input.setRangeText('@规则{AGENTS.md} ', start, end, 'end');
      close();
      input.focus();
      input.dispatchEvent(new Event('input'));
      return;
    }
    if (entry.kind === 'mention-dir') {
      input.setRangeText(`@目录{${entry.value}} `, start, end, 'end');
      close();
      input.focus();
      input.dispatchEvent(new Event('input'));
      return;
    }
    if (entry.kind === 'mention-chat') {
      const safeTitle = String(entry.title || '新对话').replace(/[「」\r\n]/g, ' ').trim();
      const replacement = `@对话「${safeTitle}」(id:${entry.chatId}) `;
      input.setRangeText(replacement, start, end, 'end');
      close();
      input.focus();
      input.dispatchEvent(new Event('input'));
      return;
    }
    const replacement = marker === '/' ? '/' + entry.value + ' ' : '@{' + entry.value + '} ';
    input.setRangeText(replacement, start, end, 'end');
    close();
    input.focus();
    input.dispatchEvent(new Event('input'));
  }

  function draw() {
    results.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'popup-empty';
      empty.textContent = marker === '/' ? '没有匹配的命令或技能' : '没有匹配的 MCP、规则、目录或文件';
      results.append(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'popup-viewport';

    let lastGroup = null;
    const GROUP_LABELS = {
      fav: '常用收藏 ★',
      builtin: 'Antigravity 命令',
      skill: '技能 Skills',
      mcp: 'MCP 插件（点击直接挂载）',
      rule: '项目规则',
      chat: '历史会话',
      dir: '项目目录',
      file: '工作区文件'
    };
    entries.forEach((entry, i) => {
      if (entry.group && entry.group !== lastGroup) {
        lastGroup = entry.group;
        const hdr = document.createElement('div');
        hdr.className = 'popup-group-header';
        hdr.textContent = GROUP_LABELS[entry.group] || '工作区文件';
        list.append(hdr);
      }

      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'popup-row';
      b.setAttribute('aria-current', String(i === position));

      const icoName = (entry.kind === 'link-chat' || entry.kind === 'mention-chat')
        ? 'link-outline'
        : entry.kind === 'mention-mcp'
          ? 'layers-outline'
          : entry.kind === 'mention-rule'
            ? 'personalization-outline'
            : entry.kind === 'mention-dir'
              ? 'folder-open-outline'
              : entry.value === 'swarm'
                ? 'agent-preset-outline'
                : entry.group === 'builtin'
                  ? 'data-outline'
                  : (entry.group === 'skill' || entry.group === 'fav')
                    ? 'skill-outline'
                    : 'deliver-doc';
      const icoWrap = document.createElement('span');
      icoWrap.className = 'popup-row-icon';
      icoWrap.append(icon(icoName, { size: 14 }));

      const label = document.createElement('span');
      label.className = 'popup-row-label';
      label.textContent = (entry.kind === 'link-chat' || entry.kind === 'mention-chat' || entry.kind === 'mention-mcp' || entry.kind === 'mention-rule')
        ? entry.label
        : entry.kind === 'mention-dir'
          ? entry.value + '/'
          : (marker === '/'
              ? ('/' + entry.value + (entry.displayName ? ' · ' + entry.displayName : ''))
              : entry.value);

      b.append(icoWrap, label);
      if (entry.description) {
        const desc = document.createElement('span');
        desc.className = 'popup-row-desc';
        desc.textContent = entry.description;
        b.append(desc);
      }

      b.onclick = () => select(i);
      list.append(b);
    });

    results.append(list);
    results.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  async function suggest() {
    const cid = chatId();
    const id = ++sequence;
    const cursor = input.selectionStart;
    const match = input.value.slice(0, cursor).match(/(?:^|\s)([/@])([^\s{}]*)$/u);
    if (!match || !cid) { close(); return; }
    marker = match[1];
    start = cursor - match[2].length - 1;
    end = cursor;
    const q = match[2].toLowerCase();

    try {
      if (marker === '/') {
        let cmdData = cachedCommandsByChat.get(cid);
        if (!cmdData) {
          const res = await load(`chats/${cid}/commands`);
          cmdData = res.commands || [];
          cachedCommandsByChat.set(cid, cmdData);
        }
        if (id !== sequence) return;
        const favSet = new Set(typeof getFavoriteSkills === 'function' ? (getFavoriteSkills() || []) : []);
        const mapped = cmdData.map(c => ({
          kind: 'command',
          value: c.name,
          displayName: c.displayName || '',
          description: c.description || '',
          group: favSet.has(c.name) ? 'fav' : (c.group || 'skill')
        }));
        const filtered = mapped.filter(item =>
          item.value.toLowerCase().includes(q) ||
          item.displayName.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
        const favItems = filtered.filter(x => x.group === 'fav');
        const restItems = filtered.filter(x => x.group !== 'fav');
        entries = [...favItems, ...restItems].slice(0, 80);
      } else {
        let fileList = cachedFilesByChat.get(cid);
        let dirList = cachedDirsByChat.get(cid);
        const loaders = [];
        if (!fileList) loaders.push(load(`chats/${cid}/files`).then(r => { fileList = r || []; cachedFilesByChat.set(cid, fileList); }));
        if (!dirList) loaders.push(load(`chats/${cid}/dirs`).then(r => { dirList = r?.dirs || []; cachedDirsByChat.set(cid, dirList); }).catch(() => { dirList = []; }));
        if (!cachedMcpList) loaders.push(load('mcp/catalog').then(r => { cachedMcpList = r?.mcp || []; }).catch(() => { cachedMcpList = []; }));
        if (loaders.length) await Promise.all(loaders);
        if (id !== sequence) return;

        const favMcps = new Set(typeof getFavoriteMcps === 'function' ? (getFavoriteMcps() || []) : []);
        const enabledMcps = (cachedMcpList || []).filter(m => m && m.enabled !== false);
        const mcpMatched = enabledMcps
          .filter(m => {
            if (!q) return true;
            return String(m.id || '').toLowerCase().includes(q)
              || String(m.displayName || '').toLowerCase().includes(q)
              || String(m.description || '').toLowerCase().includes(q)
              || 'mcp插件工具'.includes(q);
          })
          .sort((a, b) => (favMcps.has(b.id) ? 1 : 0) - (favMcps.has(a.id) ? 1 : 0))
          .slice(0, q ? 8 : 5)
          .map(m => ({
            kind: 'mention-mcp',
            mcpId: m.id,
            displayName: m.displayName || m.id,
            value: m.id,
            label: (favMcps.has(m.id) ? '★ ' : '') + (m.displayName || m.id),
            description: m.description || m.id,
            group: 'mcp'
          }));

        const ruleGroup = (!q || '规则rulesagents.md指令'.includes(q))
          ? [{
              kind: 'mention-rule',
              value: 'AGENTS.md',
              label: '项目指令 AGENTS.md',
              description: '显式强调当前工作区 AGENTS.md 规则',
              group: 'rule'
            }]
          : [];

        const chatEntry = {
          kind: 'link-chat',
          value: '会话',
          label: '引用其他会话…',
          description: '打开选择框插入历史对话摘要',
          group: 'chat'
        };
        const allChats = typeof getChats === 'function' ? (getChats() || []) : [];
        const currentChatObj = allChats.find(c => c && c.id === cid);
        const currentCwd = currentChatObj?.cwd || '';
        const others = allChats.filter(c => c && c.id && c.id !== cid);
        const matchChat = (c) => {
          if (!q) return true;
          const title = String(c.title || '').toLowerCase();
          const hist = Array.isArray(c.titleHistory) ? c.titleHistory.join(' ').toLowerCase() : '';
          const folder = String(c.cwd || '').split('/').filter(Boolean).pop()?.toLowerCase() || '';
          return title.includes(q) || hist.includes(q) || folder.includes(q) || String(c.id).toLowerCase().startsWith(q);
        };
        const sortChatPriority = (a, b) => {
          const aSame = currentCwd && a.cwd === currentCwd ? 1 : 0;
          const bSame = currentCwd && b.cwd === currentCwd ? 1 : 0;
          if (aSame !== bSame) return bSame - aSame;
          if (Boolean(a.archived) !== Boolean(b.archived)) return a.archived ? 1 : -1;
          return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
        };
        const matchedChats = (q ? others.filter(matchChat) : others.filter(c => !c.archived))
          .sort(sortChatPriority);
        const mentionChatEntries = matchedChats.slice(0, q ? 12 : 8).map(c => {
          const folderName = String(c.cwd || '').split('/').filter(Boolean).pop() || '';
          const descParts = [];
          if (currentCwd && c.cwd === currentCwd) descParts.push('当前项目');
          else if (folderName) descParts.push(folderName);
          if (c.archived) descParts.push('已归档');
          return {
            kind: 'mention-chat',
            chatId: c.id,
            title: c.title || '新对话',
            value: c.title || '新对话',
            label: c.title || '新对话',
            description: descParts.join(' · ') || '历史对话',
            group: 'chat'
          };
        });
        const chatGroup = [
          ...mentionChatEntries,
          ...((!q || '引用会话chat对话'.includes(q)) ? [chatEntry] : [])
        ];

        const dirEntries = (dirList || [])
          .filter(d => d !== '对话记录' && !d.endsWith('/对话记录') && (!q || d.toLowerCase().includes(q) || '目录folder文件夹'.includes(q)))
          .slice(0, q ? 12 : 6)
          .map(d => ({ kind: 'mention-dir', value: d, description: '目录结构上下文', group: 'dir' }));

        const UUID_ARCHIVE_RE = /(?:^|\/)对话记录\/([a-f0-9-]{32,})\.md$/i;
        const fileEntries = (fileList || [])
          .filter(f => !UUID_ARCHIVE_RE.test(f) && f.toLowerCase().includes(q))
          .slice(0, 60)
          .map(f => ({ kind: 'file', value: f, description: '', group: 'file' }));

        entries = [...mcpMatched, ...ruleGroup, ...chatGroup, ...dirEntries, ...fileEntries];
      }
      position = 0;
      results.hidden = false;
      draw();
    } catch (e) {
      if (id === sequence) {
        close();
        status(e.message, true);
      }
    }
  }

  input.addEventListener('input', suggest);
  input.addEventListener('keydown', (e) => {
    if (results.hidden || e.isComposing) return;
    if (e.key === 'Escape') { close(); return; }
    if (!entries.length) return;
    if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Enter' || e.key === 'Tab') { select(position); return; }
      position = (position + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
      draw();
    }
  }, true);

  function dismiss(event) {
    if (!menu.contains(event.target) && !add.contains(event.target)) menu.hidden = true;
    if (event.target !== input && !results.contains(event.target)) close();
  }
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('focusin', dismiss);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) { menu.hidden = true; add.focus(); }
  });
  window.addEventListener('blur', () => { menu.hidden = true; close(); });

  add.onclick = () => { close(); menu.hidden = !menu.hidden; };
  document.querySelector('#upload').onclick = () => { menu.hidden = true; picker.click(); };

  function insertMarker(mark) {
    menu.hidden = true;
    const at = input.selectionStart;
    const prefix = at && !/\s/.test(input.value[at - 1]) ? ' ' : '';
    input.setRangeText(prefix + mark, at, input.selectionEnd, 'end');
    input.focus();
    input.dispatchEvent(new Event('input'));
  }
  document.querySelector('#add-skill').onclick = () => insertMarker('/');
  document.querySelector('#add-reference').onclick = () => insertMarker('@');

  async function attach(files) {
    const owner = chatId();
    if (!owner) return;
    const list = byChat.get(owner) || [];
    byChat.set(owner, list);
    try {
      for (const file of files) {
        const isPreviewImage = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type);
        const isInlineImage = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
        const sizeLimit = isInlineImage ? 3000000 : 512000;
        let item;
        if (file.size > sizeLimit) {
          item = { name: file.name || '附件', mime: file.type || 'application/octet-stream', size: file.size, file };
          if (isPreviewImage) {
            const objectUrl = URL.createObjectURL(file);
            item.objectUrl = objectUrl;
            item.previewUrl = objectUrl;
          }
          list.push(item);
          persistDraftAttachment(owner, item, file);
          continue;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (isInlineImage) {
          let binary = '';
          for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          item = { name: file.name || 'image.png', mime: file.type, data: btoa(binary), size: file.size };
        } else if (file.type === 'image/gif') {
          const objectUrl = URL.createObjectURL(file);
          item = { name: file.name || 'image.gif', mime: file.type, size: file.size, file, objectUrl, previewUrl: objectUrl };
        } else {
          try {
            if (bytes.includes(0)) throw Error();
            item = {
              name: file.name || '附件',
              mime: 'text/plain',
              data: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
              size: file.size
            };
          } catch {
            let binary = '';
            for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
            item = { name: file.name || '附件', mime: 'application/octet-stream', data: btoa(binary), size: file.size };
          }
        }
        const inline = list.filter(attachment => !attachment.file && !attachment.draftId);
        if (!item.file && new Blob([JSON.stringify([...inline, item])]).size > 6000000) {
          item = { name: item.name, mime: file.type || 'application/octet-stream', size: file.size, file };
          if (isPreviewImage) {
            const objectUrl = URL.createObjectURL(file);
            item.objectUrl = objectUrl;
            item.previewUrl = objectUrl;
          }
        }
        list.push(item);
        persistDraftAttachment(owner, item, file);
      }
    } catch (e) {
      status(e.message, true);
    } finally {
      picker.value = '';
      if (owner === chatId()) render();
      onAttachmentsChange?.(owner);
      if (owner === chatId()) input.dispatchEvent(new Event('input'));
    }
  }

  picker.onchange = () => void attach(Array.from(picker.files));
  input.addEventListener('paste', (event) => {
    const files = Array.from(event.clipboardData?.files || []);
    if (files.length) {
      event.preventDefault();
      void attach(files);
    }
  });

  // Full-window drag-and-drop overlay
  let dragDepth = 0;
  function hasFiles(e) {
    return Array.from(e.dataTransfer?.types || []).includes('Files');
  }
  function hideDropOverlay() {
    dragDepth = 0;
    if (dropOverlay && !dropOverlay.hidden) dropOverlay.hidden = true;
  }
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e) || !chatId()) return;
    e.preventDefault();
    dragDepth++;
    if (dropOverlay) dropOverlay.hidden = false;
  });
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || !chatId()) return;
    e.preventDefault();
  });
  document.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) {
      hideDropOverlay();
      return;
    }
    if (dragDepth > 0) dragDepth--;
    if (dragDepth === 0 && dropOverlay) dropOverlay.hidden = true;
  });
  document.addEventListener('dragend', hideDropOverlay);
  window.addEventListener('blur', hideDropOverlay);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hideDropOverlay();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dropOverlay && !dropOverlay.hidden) hideDropOverlay();
  });
  if (dropOverlay) {
    dropOverlay.addEventListener('click', hideDropOverlay);
  }
  document.addEventListener('drop', (e) => {
    hideDropOverlay();
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length && chatId()) {
      e.preventDefault();
      void attach(files);
    }
  });

  return {
    pending,
    pendingFor,
    attach,
    hydrate(owner, serverAttachments = []) {
      if (!owner || !Array.isArray(serverAttachments) || !serverAttachments.length) return;
      const list = byChat.get(owner) || [];
      const existingIds = new Set(list.map(x => x.draftId).filter(Boolean));
      let added = false;
      for (const att of serverAttachments) {
        if (!att?.id || existingIds.has(att.id) || removedDraftIds.has(att.id)) continue;
        list.push({
          draftId: att.id,
          name: att.name || '附件',
          mime: att.mime || 'application/octet-stream',
          size: att.size || 0,
          previewUrl: att.isImage ? draftPreviewUrl(owner, att.id) : ''
        });
        existingIds.add(att.id);
        added = true;
      }
      if (list.length) byChat.set(owner, list);
      if (added) {
        if (owner === chatId()) render();
        onAttachmentsChange?.(owner);
      }
    },
    reset(owner = chatId()) {
      const list = byChat.get(owner);
      if (list) {
        for (const item of list) {
          if (item.objectUrl) {
            try { URL.revokeObjectURL(item.objectUrl); } catch {}
          }
        }
      }
      byChat.delete(owner);
      if (owner === chatId()) { render(); close(); }
      onAttachmentsChange?.(owner);
    },
    switchChat() {
      menu.hidden = true;
      render();
      close();
    },
    invalidateCommands(id) {
      if (id) cachedCommandsByChat.delete(id);
      else cachedCommandsByChat.clear();
    },
    invalidateFiles(id) {
      if (id) {
        cachedFilesByChat.delete(id);
        cachedDirsByChat.delete(id);
      } else {
        cachedFilesByChat.clear();
        cachedDirsByChat.clear();
      }
    },
    invalidateMcp() {
      cachedMcpList = null;
    },
    insertFileReference(relPath) {
      const at = input.selectionStart ?? input.value.length;
      const prefix = at && !/\s/.test(input.value[at - 1]) ? ' ' : '';
      input.setRangeText(`${prefix}@{${relPath}} `, at, input.selectionEnd ?? at, 'end');
      input.focus();
      input.dispatchEvent(new Event('input'));
    }
  };
}
