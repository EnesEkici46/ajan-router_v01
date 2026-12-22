const token = location.hash.slice(1) || sessionStorage.getItem('token');
sessionStorage.setItem('token', token);
history.replaceState(null, '', '/');
const byId = id => document.getElementById(id);
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};
const names = { claude: 'Claude Code', codex: 'Codex' };
let folder = '';
let removed = null; // son silinen sohbet: birkaç saniye geri alınabilir
let lastGit = {}, gitKey = '';

// Sohbetteki kaydırma çubuğu yer kapladığı kadar sağ boşluktan düşülür; kartlar yazı kutusuyla aynı hizada kalır.
const measureBar = () => {
  const chat = byId('chat');
  if (chat.offsetWidth) document.documentElement.style.setProperty('--bar', chat.offsetWidth - chat.clientWidth + 'px');
};
addEventListener('resize', measureBar);
requestAnimationFrame(measureBar);

// --- Görünüm: sohbet ve terminaller ayrı sayfalarda ---
const dot = (agent, on) => document.querySelector('[data-dot="' + agent + '"]').classList.toggle('on', on);
function showView(view, focusAgent) {
  for (const button of document.querySelectorAll('.view')) button.setAttribute('aria-current', button.dataset.view === view);
  byId('terminals').hidden = view !== 'terminals';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    gsap.from(view === 'terminals' ? '#terminals' : '#chat', { opacity: 0, duration: .25, ease: 'power2.out', clearProps: 'opacity' });
  }
  for (const part of document.querySelectorAll('.chat-only')) part.hidden = view !== 'chat';
  if (focusAgent) panes[focusAgent].show('live');
}
for (const button of document.querySelectorAll('.view')) button.onclick = () => showView(button.dataset.view);

// --- Terminaller ---
const panes = {};
for (const section of document.querySelectorAll('section')) {
  const agent = section.dataset.agent;
  const state = section.querySelector('.state');
  const button = section.querySelector('.restart');
  const screen = section.querySelector('.live');
  const flowScreen = section.querySelector('.flow');
  const terminal = new Terminal({ fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: 12, theme: { background: '#0f0d13', cursor: '#f26b2c', selectionBackground: '#3a3445' } });
  const fit = new FitAddon.FitAddon();
  terminal.loadAddon(fit);
  terminal.open(screen);
  fit.fit();
  const flow = new Terminal({ fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: 12, disableStdin: true, convertEol: true,
    scrollback: 5000, theme: { background: '#0f0d13', cursor: '#f26b2c', selectionBackground: '#3a3445' } });
  const flowFit = new FitAddon.FitAddon();
  flow.loadAddon(flowFit);
  flow.open(flowScreen);
  new ResizeObserver(() => flowScreen.clientHeight && flowFit.fit()).observe(flowScreen);
  const pane = panes[agent] = { terminal, flow, folder: '', socket: undefined };
  pane.show = tab => {
    for (const tabButton of section.querySelectorAll('.tab')) tabButton.setAttribute('aria-pressed', tabButton.dataset.tab === tab);
    flowScreen.hidden = tab !== 'flow';
    screen.hidden = tab !== 'live';
    if (tab === 'live') {
      if (!pane.socket) pane.start();
      setTimeout(() => terminal.focus(), 0);
    }
  };
  for (const tabButton of section.querySelectorAll('.tab')) tabButton.onclick = () => pane.show(tabButton.dataset.tab);
  const send = message => pane.socket?.readyState === 1 && pane.socket.send(JSON.stringify(message));
  pane.running = () => state.textContent === 'Çalışıyor';
  pane.start = () => {
    const previous = pane.socket;
    pane.socket = undefined;
    previous?.close();
    terminal.reset();
    pane.folder = '';
    const current = pane.socket = new WebSocket('ws://' + location.host);
    state.textContent = 'Bağlanıyor…';
    current.onopen = () => send({ type: 'open', token, agent, cols: terminal.cols, rows: terminal.rows });
    current.onmessage = event => {
      if (current !== pane.socket) return;
      const message = JSON.parse(event.data);
      if (message.type === 'data') terminal.write(message.data);
      if (message.type === 'ready') { state.textContent = 'Çalışıyor'; dot(agent, true); pane.folder = message.folder; showStale(); }
      if (message.type === 'exit') { state.textContent = 'Kapandı (' + message.exitCode + ')'; dot(agent, false); }
      if (message.type === 'error') { state.textContent = 'Hata'; terminal.writeln(message.text); }
    };
    current.onclose = () => {
      if (current === pane.socket && /Çalışıyor|Bağlanıyor/.test(state.textContent)) { state.textContent = 'Bağlantı kesildi'; dot(agent, false); }
    };
  };
  terminal.onData(data => send({ type: 'input', data }));
  terminal.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }));
  new ResizeObserver(() => screen.clientHeight && fit.fit()).observe(screen);
  button.onclick = pane.start;
}

// --- Klasör ve Git ---
const control = new WebSocket('ws://' + location.host);
const ask = message => control.readyState === 1 && control.send(JSON.stringify(message));
control.onopen = () => ask({ type: 'open', token, agent: 'control' });
control.onclose = () => { byId('problem').textContent = 'Panel sunucusuna bağlantı kesildi. Paneli yeniden aç.'; };
control.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.type === 'error') {
    byId('problem').textContent = message.text;
    pendingRun = false;
    if (tasks.some(task => task.continuing)) { for (const task of tasks) task.continuing = false; render(); }
    return;
  }
  if (message.type === 'flow') { writeFlow(message.agent, message.text); return; }
  if (message.type === 'run') { updateRun(message.run); return; }
  if (message.type === 'history') { if (message.removed) removed = { ...message.removed, until: Date.now() + 10000 }; loadHistory(message.conversations, message.select); return; }
  if (message.type === 'agents') { showAgents(message.agents); return; }
  if (message.type === 'commands') { skills = message.skills; if (!byId('menu').hidden && menuPage === 'commands') drawMenu(); return; }
  if (message.type === 'extra') { if (message.path && !extra.folders.includes(message.path) && extra.folders.length < 4) extra.folders.push(message.path); showPending(); return; }
  byId('problem').textContent = '';
  if (message.folder !== folder) {
    const path = byId('path');
    path.value = folder = message.folder;
    path.title = folder;
    // Uzun yolda seçilen klasör sonda kalır: kutu yolun sonunu göstersin.
    requestAnimationFrame(() => { if (document.activeElement !== path) path.scrollLeft = path.scrollWidth; });
  }
  showGit(message.git);
  const changed = JSON.stringify([message.folder, message.git.files]);
  if (changed !== gitKey) { gitKey = changed; lastGit = message.git; render(); }
  showRecent(message.recent || []);
  showStale();
};
setInterval(() => document.hidden || ask({ type: 'status' }), 4000);
byId('apply').onclick = () => ask({ type: 'setFolder', path: byId('path').value });
byId('path').onkeydown = event => { if (event.key === 'Enter') byId('apply').click(); };
byId('pick').onclick = () => ask({ type: 'pickFolder' });
byId('stale').querySelector('button').onclick = () => Object.values(panes).forEach(pane => pane.socket && pane.start());

function showRecent(paths) {
  const select = byId('recent');
  const key = paths.join('|') + '#' + folder;
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    const first = element('option', 'Son projeler…');
    first.value = '';
    select.replaceChildren(first, ...paths.filter(path => path !== folder).map(path => {
      const option = element('option', path.split(/[\\/]/).filter(Boolean).pop());
      option.value = path;
      option.title = path;
      return option;
    }));
    select.hidden = select.options.length < 2;
  }
  const parts = folder.split(/[\\/]/).filter(Boolean);
  byId('project').textContent = parts.pop() || folder;
  byId('where').textContent = parts.length ? (parts.length > 2 ? '… › ' : '') + parts.slice(-2).join(' › ') : '';
  byId('where').title = folder;
}
byId('recent').onchange = event => { if (event.target.value) ask({ type: 'setFolder', path: event.target.value }); };

function showStale() {
  const stale = Object.values(panes).some(pane => pane.folder && pane.folder !== folder);
  byId('stale').style.display = stale ? 'block' : 'none';
}

function showGit(git) {
  byId('branch').textContent = git.repo ? git.branch : git.reason;
  const summary = byId('summary');
  summary.replaceChildren();
  if (git.repo && git.total) {
    summary.append(git.total + ' dosya  ', element('span', '+' + git.added, 'plus'), element('span', '−' + git.removed, 'minus'));
  } else if (git.repo) summary.textContent = 'Değişiklik yok';
  byId('files').replaceChildren(...(git.files || []).map(file => {
    const row = element('li', '');
    const name = element('bdi', file.path);
    const wrapper = element('span', '', 'name');
    wrapper.title = file.path;
    wrapper.append(name);
    const count = element('span', '');
    if (file.untracked) count.append(element('span', 'yeni', 'plus'));
    else count.append(element('span', '+' + (file.plus ?? 0), 'plus'), element('span', '−' + (file.minus ?? 0), 'minus'));
    row.append(wrapper, count);
    return row;
  }));
}

// --- Sohbetler (geçmişi sunucu bu bilgisayarda saklar; terminale yazılanlar kaydedilmez) ---
const tasks = [];
let selected;
const input = byId('input');

function render() {
  const query = byId('search').value.trim().toLocaleLowerCase('tr-TR');
  const shown = tasks.filter(task => !query || (task.title + ' ' + (task.turns ? [...task.turns.values()].flat().map(entry => entry.text).join(' ') : ''))
    .toLocaleLowerCase('tr-TR').includes(query));
  byId('tasks').replaceChildren(...(query && !shown.length ? [element('li', 'Eşleşen sohbet yok', 'none')] : []), ...shown.map(task => {
    const button = element('button', '');
    button.append(element('span', task.title, 'name'));
    const when = lastTime(task);
    if (when) button.append(element('span', when, 'when'));
    button.title = task.title;
    button.type = 'button';
    button.setAttribute('aria-current', task === selected);
    button.onclick = () => {
      selected = task;
      showView('chat');
      if (task.folder && task.folder !== folder) ask({ type: 'setFolder', path: task.folder });
      render();
    };
    const row = element('li', '');
    row.append(button);
    return row;
  }));
  byId('title').textContent = selected?.title || 'Yeni sohbet';
  const remove = byId('remove');
  remove.hidden = !selected?.turns || busy(selected.run) || selected.run?.phase === 'dagilim';
  if (remove.dataset.id !== (selected?.id || '')) { remove.dataset.id = selected?.id || ''; remove.textContent = 'Sohbeti sil'; }
  const run = selected?.run;
  byId('steps').hidden = !run || run.kind !== 'ekip';
  const order = ['istisare', 'dagilim', 'calisma', 'inceleme', 'duzeltme', 'birlestirme'];
  const waiting = run?.phase === 'bitti' && !run.merged && run.results.length > 0;
  const at = run ? (run.phase === 'bitti' ? (waiting ? order.length - 1 : order.length) : order.indexOf(run.phase)) : selected?.sent ? 2 : -1;
  if (run && at >= 0) selected.reached = at;
  const reached = run ? selected.reached ?? -1 : at;
  for (const [index, step] of document.querySelectorAll('#steps li[data-phase]').entries()) {
    const finished = run?.phase === 'bitti' && !waiting && (index < order.length - 1 || run.merged);
    step.className = index === reached && (run?.phase !== 'bitti' || waiting) && !(run && ['hata', 'iptal'].includes(run.phase)) ? 'active'
      : index < reached || finished ? 'done' : '';
  }
  byId('status').textContent = run ? run.status : '';
  byId('cancel').hidden = !run || !['karar', 'istisare', 'dagilim', 'calisma', 'inceleme', 'duzeltme'].includes(run.phase);
  const chat = byId('chat');
  const follow = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80 || chat.dataset.task !== String(tasks.indexOf(selected)) + (selected?.title || '');
  chat.dataset.task = String(tasks.indexOf(selected)) + (selected?.title || '');
  const messages = selected?.turns ? [...selected.turns].flatMap(([id, log]) => [...log.map(entry => ({ text: entry.text,
    author: entry.kind === 'user' ? null : entry.author, note: entry.kind === 'note' || entry.kind === 'warn', warn: entry.kind === 'warn',
    images: selected.pictures?.[id] })), ...(hasMeta(selected.meta?.get(id)) ? [{ meta: selected.meta.get(id), id }] : [])]) : selected?.messages;
  chat.replaceChildren(...(messages || [])
    .map(message => {
      if (message.meta) return metaBlock(selected, message.id, message.meta);
      const node = element('div', '',
        message.warn ? 'message note warn' : message.note ? 'message note' : message.author ? 'message agent' : 'message');
      if (message.author && !message.note) node.append(element('strong', message.author), rich(message.text), copyButton(message.text, 'message-copy'));
      else node.append(rich(message.text));
      // Ajan yerel bir site adresi verdiyse tıklayıp gitmek için kart.
      if (message.author && !message.note) {
        const sites = [...new Set(String(message.text).match(/https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?[^\s)\]>"']*/g) || [])].slice(0, 3);
        for (const url of sites) {
          const card = element('div', '', 'file-card site-card');
          const open = element('button', 'Siteyi aç');
          open.type = 'button';
          open.onclick = () => ask({ type: 'openUrl', url });
          card.append(element('span', 'SİTE', 'kind'), element('span', url, 'file-name'), open);
          node.append(card);
        }
      }
      if (!message.author && !message.note && message.images?.length) node.append(thumbs(message.images));
      if (message.go) {
        const go = element('button', 'Terminale git →', 'go');
        go.type = 'button';
        go.onclick = () => showView('terminals', message.go);
        node.append(go);
      }
      return node;
    }));
  if (!messages) {
    const empty = element('div', '', 'empty');
    empty.append(element('strong', 'Ne yapalım?'), element('span', 'Bir soru sor ya da iş ver. Küçük işi tek ajan yapar; büyük ya da riskli işte Ekip’i seç, iki ajan birlikte çalışsın.'), quickAsks());
    if (removed && Date.now() < removed.until) {
      const back = element('div', '', 'removed');
      const undo = element('button', 'Geri al');
      undo.type = 'button';
      undo.onclick = () => { ask({ type: 'restoreConversation', id: removed.id }); removed = null; };
      back.append(element('span', '“' + removed.title + '” silindi.'), undo);
      empty.append(back);
      setTimeout(() => { if (removed && Date.now() >= removed.until) { removed = null; render(); } }, removed.until - Date.now() + 50);
    }
    chat.replaceChildren(empty);
  }
  if (run?.phase === 'dagilim') chat.append(planCard(selected));
  if (waiting) chat.append(mergeCard(selected));
  if (run?.kind === 'tek' && run.merged && !run.undone) chat.append(undoCard(selected));
  if (run && canHandOver(run)) chat.append(handOverCard(selected));
  else if (run && ['hata', 'iptal'].includes(run.phase) && !busy(run)) chat.append(retryCard(selected));
  if (run?.dirty && !busy(run) && run.folder === folder && lastGit.files?.length) chat.append(commitCard(selected));
  if (selected && isLong(selected) && !selected.stay && !waiting && !busy(run) && run?.phase !== 'dagilim') chat.append(longCard(selected));
  if (selected) reveal(selected, [...chat.children]);

  if (busy(run)) chat.append(working(run));
  if (follow) chat.scrollTop = chat.scrollHeight;
  updateSend();
}

// **kalın** ve `kod` dışında her şey düz metin; HTML hiç yorumlanmaz.
function rich(text) {
  const node = element('span', '');
  // ``` ile çevrili kod ayrı kutuda, Kopyala düğmesiyle.
  const pieces = String(text).split(/```[^\n]*\n?([\s\S]*?)```/);
  if (pieces.length > 1) {
    pieces.forEach((piece, index) => {
      if (index % 2) {
        const box = element('div', '', 'codebox');
        const copy = copyButton(piece.replace(/\n$/, ''));
        box.append(element('pre', piece.replace(/\n$/, '')), copy);
        node.append(box);
      } else if (piece) node.append(rich(piece));
    });
    return node;
  }
  // Satır satır: # başlık, - / * / 1. listeler; geri kalanı düz yazı (HTML hiç yorumlanmaz).
  let list = null, kind = '', paragraph = [];
  const flush = () => { if (paragraph.length) { node.append(inline(paragraph.join('\n') + '\n')); paragraph = []; } };
  for (const line of String(text).split('\n')) {
    const heading = /^#{1,4}\s+(.+)$/.exec(line), bullet = /^\s*[-*•]\s+(.+)$/.exec(line), number = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    const item = bullet || number, type = bullet ? 'ul' : 'ol';
    if (item) {
      flush();
      if (!list || kind !== type) { list = document.createElement(type); list.className = 'md-list'; kind = type; node.append(list); }
      const entry = document.createElement('li'); entry.append(inline(item[1])); list.append(entry);
      continue;
    }
    list = null;
    if (heading) { flush(); const title = element('div', '', 'md-h'); title.append(inline(heading[1])); node.append(title); continue; }
    paragraph.push(line);
  }
  if (paragraph.length) node.append(inline(paragraph.join('\n')));
  return node;
}
// Satır içi: **kalın** ve `kod`.
function inline(text) {
  const node = element('span', '');
  for (const part of String(text).split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) node.append(element('b', part.slice(2, -2)));
    else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) node.append(element('code', part.slice(1, -1)));
    else if (part) node.append(part);
  }
  return node;
}

// --- Hareket: yalnız yeni gelen öğe belirir; sistem “hareketi azalt” diyorsa hiç oynamaz. ---
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const shown = new WeakMap();
function reveal(task, nodes) {
  const before = shown.get(task);
  shown.set(task, nodes.length);
  if (before === undefined) return;
  const fresh = nodes.slice(before);
  if (fresh.length && !calm.matches && !document.hidden) {
    gsap.from(fresh, { opacity: 0, y: 12, duration: .35, ease: 'power3.out', stagger: .05, clearProps: 'opacity,transform' });
  }
}

// --- Süren iş göstergesi ---
const busy = run => Boolean(run && (run.merging || !['bitti', 'hata', 'iptal'].includes(run.phase)) && run.phase !== 'dagilim');
let lastLine = '', startedAt = 0;
const clock = () => { const seconds = Math.floor((Date.now() - startedAt) / 1000); return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'); };
function working(run) {
  const node = element('div', '', 'working');
  node.setAttribute('role', 'status');
  node.append(element('i', ''), element('span', run.status || 'Çalışıyor', 'what'), element('span', clock(), 'time'), element('span', lastLine, 'last'));
  return node;
}
setInterval(() => { const time = document.querySelector('.working .time'); if (time) time.textContent = clock(); }, 1000);

// --- Ekler: yapıştır, sürükle ya da “+” menüsü ---
let pending = [];
const extra = { folders: [], skill: '' };
const lastPart = path => path.split(/[\\/]/).filter(Boolean).pop();
function thumbs(files, remove) {
  const strip = element('div', '', 'thumbs');
  files.forEach((file, index) => {
    const item = element('figure', '');
    if (file.image) {
      const picture = document.createElement('img');
      picture.src = file.url;
      picture.alt = file.name;
      item.append(picture);
    } else item.append(element('figcaption', file.name, 'chip'));
    if (remove) {
      const button = element('button', 'Kaldır');
      button.type = 'button';
      button.setAttribute('aria-label', file.name + ' ekini kaldır');
      button.onclick = () => remove(index);
      item.append(button);
    }
    strip.append(item);
  });
  return strip;
}
function showPending() {
  const parts = [];
  if (pending.length) parts.push(thumbs(pending, index => { pending.splice(index, 1); showPending(); }));
  const tags = [...extra.folders.map(path => ({ name: 'Klasör: ' + lastPart(path), drop: () => extra.folders.splice(extra.folders.indexOf(path), 1) })),
    ...(extra.skill ? [{ name: '/' + extra.skill, drop: () => { extra.skill = ''; } }] : [])];
  if (tags.length) parts.push(thumbs(tags, index => { tags[index].drop(); showPending(); }));
  byId('attached').replaceChildren(...parts);
  updateSend();
}
async function addFiles(files) {
  for (const file of files) {
    if (pending.length >= 4) { byId('problem').textContent = 'En fazla 4 dosya eklenebilir.'; break; }
    if (file.size > 5 * 1024 * 1024) { byId('problem').textContent = 'Dosya 5 MB’tan büyük olamaz.'; continue; }
    const url = await new Promise((done, fail) => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.onerror = fail; reader.readAsDataURL(file); });
    pending.push({ name: file.name || 'yapıştırılan görsel', image: /^image\/(png|jpeg|gif|webp)$/.test(file.type), url, data: url.slice(url.indexOf(',') + 1) });
  }
  showPending();
}
document.addEventListener('paste', event => {
  if (byId('terminals').hidden && event.clipboardData?.files.length) { event.preventDefault(); addFiles(event.clipboardData.files); }
});

// --- “+” menüsü ve eğik çizgi komutları ---
let skills = [], menuPage = 'main', filter = '';
const icons = {
  file: 'M21 11.5 12.5 20a5 5 0 0 1-7-7l9-9a3.3 3.3 0 0 1 4.7 4.7l-9 9a1.7 1.7 0 0 1-2.4-2.4L16 7.5',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  slash: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM14.5 8.5l-5 7',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', icons[name]);
  svg.append(path);
  return svg;
}
function entry(label, action, { symbol, hint } = {}) {
  const button = element('button', '');
  button.type = 'button';
  button.setAttribute('role', 'menuitem');
  if (symbol) button.append(icon(symbol));
  button.append(element('span', label));
  if (hint) button.append(element('kbd', hint));
  button.onclick = action;
  return button;
}
function pickTarget(value) { byId('target').value = value; byId('target').onchange(); }
const commands = [
  ['/yeni', 'Yeni sohbet', () => byId('new').click()],
  ['/otomatik', 'Haiku karar versin', () => pickTarget('auto')],
  ['/ekip', 'Claude ve Codex birlikte', () => pickTarget('team')],
  ['/terminal', 'Terminalleri aç', () => showView('terminals')],
  ['/durdur', 'Süren görevi durdur', () => ask({ type: 'cancelRun' })],
];
function drawMenu() {
  const menu = byId('menu');
  if (menuPage === 'main') {
    menu.replaceChildren(
      entry('Dosya veya fotoğraf ekle', () => { closeMenu(); byId('file').click(); }, { symbol: 'file', hint: 'Ctrl+U' }),
      entry('Klasör ekle', () => { closeMenu(); ask({ type: 'pickExtra' }); }, { symbol: 'folder' }),
      entry('Eğik çizgi komutları', () => openMenu('commands'), { symbol: 'slash', hint: '/' }));
    return;
  }
  const done = action => () => { if (input.value.startsWith('/')) input.value = ''; closeMenu(); action(); input.focus(); updateSend(); };
  const match = name => name.toLocaleLowerCase('tr-TR').includes(filter);
  const rows = commands.filter(([name, label]) => match(name + ' ' + label)).map(([name, label, action]) => entry(name, done(action), { hint: label }));
  const found = skills.filter(name => match('/' + name));
  if (found.length) rows.push(element('div', 'Skill’ler', 'heading'), ...found.map(name => entry('/' + name, done(() => { extra.skill = name; showPending(); }))));
  menu.replaceChildren(...(rows.length ? rows : [element('div', 'Eşleşen komut yok', 'heading')]));
}
function openMenu(page, text = '') {
  menuPage = page;
  filter = text.toLocaleLowerCase('tr-TR');
  if (page === 'commands' && byId('menu').dataset.page !== 'commands') ask({ type: 'commands' });
  byId('menu').dataset.page = page;
  byId('menu').hidden = false;
  byId('plus').setAttribute('aria-expanded', 'true');
  drawMenu();
}
function closeMenu() {
  byId('menu').hidden = true;
  byId('menu').dataset.page = '';
  byId('plus').setAttribute('aria-expanded', 'false');
}
byId('plus').onclick = () => { if (byId('menu').hidden) { openMenu('main'); byId('menu').querySelector('button').focus(); } else closeMenu(); };
document.addEventListener('pointerdown', event => { if (!byId('menu').contains(event.target) && !byId('plus').contains(event.target)) closeMenu(); });
document.addEventListener('keydown', event => {
  if (event.ctrlKey && event.key.toLowerCase() === 'u' && byId('terminals').hidden) { event.preventDefault(); closeMenu(); byId('file').click(); return; }
  if (byId('menu').hidden) return;
  if (event.key === 'Escape') { closeMenu(); input.focus(); return; }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const buttons = [...byId('menu').querySelectorAll('button')];
  const at = buttons.indexOf(document.activeElement), step = event.key === 'ArrowDown' ? 1 : -1;
  buttons[at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length]?.focus();
});

const hasFiles = event => [...event.dataTransfer.types].includes('Files');
document.addEventListener('dragover', event => { if (hasFiles(event)) { event.preventDefault(); byId('center').classList.add('dragging'); } });
document.addEventListener('dragleave', event => { if (!event.relatedTarget) byId('center').classList.remove('dragging'); });
document.addEventListener('drop', event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  byId('center').classList.remove('dragging');
  showView('chat');
  addFiles(event.dataTransfer.files);
});
byId('file').onchange = event => { addFiles(event.target.files); event.target.value = ''; };
// Sohbetin son mesaj zamanı: iş kimlikleri yyyymmddhhmmss[sss] biçiminde (UTC).
function lastTime(task) {
  const ids = task.turns ? [...task.turns.keys()].filter(id => /^\d{14,17}$/.test(id)) : [];
  if (!ids.length) return '';
  const id = ids.sort().at(-1);
  const date = new Date(Date.UTC(+id.slice(0, 4), +id.slice(4, 6) - 1, +id.slice(6, 8), +id.slice(8, 10), +id.slice(10, 12)));
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const clock = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const gap = Math.round((today - day) / 86400000);
  return gap === 0 ? 'Bugün ' + clock : gap === 1 ? 'Dün ' + clock : date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}
function updateSend() {
  const runner = tasks.find(task => task.run && (task.run.merging || !['bitti', 'hata', 'iptal'].includes(task.run.phase)));
  const running = Boolean(runner);
  const team = ['auto', 'team'].includes(byId('target').value);
  // Aynı anda tek iş: başka sohbette iş sürerken bunu açıkça söyle ve oraya götür.
  const note = byId('busy');
  note.hidden = !(team && runner && runner !== selected);
  if (note.hidden) note.dataset.id = '';
  if (!note.hidden && note.dataset.id !== runner.id) {
    note.dataset.id = runner.id;
    const go = element('button', 'Oraya git');
    go.type = 'button';
    go.onclick = () => { selected = runner; showView('chat'); render(); };
    note.replaceChildren(element('span', '“' + runner.title + '” sohbetinde iş sürüyor; bitince buradan gönderebilirsin.'), go);
  }
  // Bu sohbette iş sürüyorsa gönder düğmesi durdurma düğmesine döner.
  const stop = team && runner && runner === selected && runner.run.phase !== 'dagilim' && !runner.run.merging;
  const send = byId('send');
  send.dataset.stop = stop ? '1' : '';
  send.textContent = stop ? 'Durdur' : { auto: 'Gönder', team: 'Ekibe gönder' }[byId('target').value] || 'Terminale aktar';
  send.classList.toggle('stop', Boolean(stop));
  send.disabled = !stop && (!(input.value.trim() || pending.length || extra.folders.length || extra.skill) || (team && running));
  byId('send').title = team && running ? 'Süren iş bitince gönderebilirsin.' : '';
}

// --- Ekip görevi ---
const colors = { '✗': '31', '⚙': '36', '$': '36', '✎': '32', '─': '33', '✓': '32' };
function writeFlow(agent, text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean && !clean.startsWith('──')) {
    lastLine = clean.slice(0, 110);
    const last = document.querySelector('.working .last');
    if (last) last.textContent = lastLine;
  }
  const color = colors[text.trim()[0]];
  panes[agent].flow.write((color ? '\x1b[' + color + 'm' + text + '\x1b[0m' : text) + '\r\n');
}
let pendingRun = false;
function loadHistory(conversations, select) {
  const known = new Map(tasks.filter(task => task.id).map(task => [task.id, task]));
  const loaded = conversations.map(item => Object.assign(known.get(item.id) || { id: item.id, messages: [], choice: {}, pictures: {} },
    { title: item.title, folder: item.folder, turns: new Map(item.turns.map(turn => [turn.id, turn.log])),
      meta: new Map(item.turns.map(turn => [turn.id, { usage: turn.usage, steps: turn.steps }])) }));
  tasks.splice(0, tasks.length, ...tasks.filter(task => !task.id), ...loaded);
  if (selected?.id && !tasks.includes(selected)) selected = undefined;
  if (select) {
    for (const task of tasks) task.continuing = false;
    selected = tasks.find(task => task.id === select);
    byId('problem').textContent = '';
    showView('chat');
  }
  render();
}
function updateRun(run) {
  const before = tasks.find(entry => entry.id === run.conversation)?.run;
  if (before?.id === run.id && busy(before) && !busy(run) && !document.hasFocus()) document.title = '● Bitti · Ajan Router';
  let task = tasks.find(entry => entry.id === run.conversation);
  if (!task) tasks.push(task = { id: run.conversation, title: run.task.split('\n')[0].replace(/[*`]/g, '').slice(0, 60), messages: [], choice: {}, pictures: {}, turns: new Map() });
  const fresh = !task.turns.has(run.id);
  task.turns.set(run.id, run.log);
  (task.meta ??= new Map()).set(run.id, { usage: run.usage, steps: run.steps });
  task.folder = run.folder;
  if (task.run?.id !== run.id) { task.choice = {}; task.merge = {}; task.reached = undefined; }
  task.run = run;
  if (fresh) tasks.splice(0, 0, ...tasks.splice(tasks.indexOf(task), 1));
  if (fresh && busy(run)) { startedAt = Date.now(); lastLine = ''; }
  if (fresh && pendingRun) { selected = task; pendingRun = false; input.value = ''; task.pictures[run.id] = pending; pending = []; extra.folders = []; extra.skill = ''; showPending(); }
  render();
}
function planCard(task) {
  const card = element('div', '', 'plan');
  card.append(element('strong', 'Dağılımı onayla'));
  const selects = [];
  for (const item of task.run.items) {
    const row = element('div', '', 'item');
    const select = document.createElement('select');
    select.setAttribute('aria-label', item.id + ' maddesinin ajanı');
    for (const [value, label] of [['', 'Seç…'], ['claude', 'Claude'], ['codex', 'Codex']]) {
      const option = element('option', label);
      option.value = value;
      select.append(option);
    }
    select.value = task.choice[item.id] ?? item.agent ?? '';
    const mark = () => { task.choice[item.id] = select.value; select.classList.toggle('empty', !select.value); };
    select.onchange = mark;
    mark();
    selects.push(select);
    row.append(element('span', item.id + ') ' + item.text), select,
      element('span', 'Claude: ' + (item.claude ? 'alırım' : 'Codex’e uygun') + ' · Codex: ' + (item.codex ? 'alırım' : 'Claude’a uygun'), 'why'));
    card.append(row);
  }
  if (task.run.check) card.append(element('div', 'Birleştirmeden sonra kontrol: ' + task.run.check, 'soft'));
  const actions = element('div', '', 'actions');
  const approve = element('button', 'Onayla ve başlat');
  approve.type = 'button';
  approve.onclick = () => {
    if (selects.some(select => !select.value)) { byId('problem').textContent = 'Her madde için ajan seç.'; return; }
    ask({ type: 'approvePlan', assignment: task.choice });
  };
  actions.append(approve, element('span', 'Her ajan ayrı bir kopyada çalışır; sen onaylamadan projen değişmez.', 'soft'));
  card.append(actions);
  return card;
}
function changes(task, result) {
  task.open ??= {};
  const details = document.createElement('details');
  details.open = Boolean(task.open[result.agent]);
  details.ontoggle = () => { task.open[result.agent] = details.open; };
  const patch = element('pre', '');
  patch.append(...result.patch.split('\n').map(line => element('span', line + '\n',
    /^\+(?!\+\+ )/.test(line) ? 'add' : /^-(?!-- )/.test(line) ? 'del' : '')));
  details.append(element('summary', 'Değişiklikleri göster'), patch);
  return details;
}
// Ajanlara geçmişin yalnız son 8.000 karakteri gider (history.mjs); aşılınca yeni sohbet önerilir.
const isLong = task => Boolean(task.turns) && [...task.turns.values()].flat()
  .reduce((total, entry) => total + entry.author.length + entry.text.length + 3, 0) > 8000;

function longCard(task) {
  const card = element('div', '', 'plan long');
  card.append(element('strong', 'Sohbet uzadı'), element('p', 'Ajanlar artık en eski mesajları görmüyor. Kısa bir özetle yeni sohbete geçebilirsin.'));
  const actions = element('div', '', 'actions');
  const go = element('button', task.continuing ? 'Özetleniyor…' : 'Özetle ve yeni sohbet aç');
  go.type = 'button';
  go.disabled = Boolean(task.continuing);
  go.onclick = () => { task.continuing = true; ask({ type: 'continueConversation', id: task.id }); render(); };
  const stay = element('button', 'Burada kal');
  stay.type = 'button';
  stay.disabled = go.disabled;
  stay.onclick = () => { task.stay = true; render(); };
  actions.append(go, stay);
  card.append(actions);
  return card;
}

// --- Harcama satırı ve “Yapılanlar” listesi ---
const AGENTS = { claude: 'Claude', codex: 'Codex', haiku: 'Haiku' };
const hasMeta = meta => Boolean(meta?.steps?.length || Object.keys(meta?.usage || {}).length);
const amount = count => count < 1000 ? String(count) : (count / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' bin';

// Açık bırakılan bölümler yeniden çizimde açık kalır.
function fold(task, key, label, className) {
  task.open ??= {};
  const details = document.createElement('details');
  details.className = className;
  details.open = Boolean(task.open[key]);
  details.ontoggle = () => { task.open[key] = details.open; };
  details.append(element('summary', label));
  return details;
}

function metaBlock(task, id, meta) {
  const block = element('div', '', 'meta');
  if (meta.steps?.length) {
    const count = verb => meta.steps.filter(step => step.verb === verb).length;
    const known = [['Değiştirdi', n => n + ' dosya değiştirdi'], ['Okudu', n => n + ' dosya okudu'], ['Komut', n => n + ' komut çalıştırdı'], ['Aradı', n => n + ' arama yaptı']];
    const parts = known.filter(([verb]) => count(verb)).map(([verb, say]) => [count(verb), say(count(verb))]);
    const shownCount = parts.slice(0, 2).reduce((total, [n]) => total + n, 0), others = meta.steps.length - shownCount;
    const sentence = parts.slice(0, 2).map(([, text]) => text).join(', ') + (others > 0 ? ' ve ' + others + ' işlem daha' : '') || meta.steps.length + ' işlem';
    const list = fold(task, id, sentence.charAt(0).toLocaleUpperCase('tr-TR') + sentence.slice(1), 'steps-list');
    const pictures = files(meta.steps).filter(step => isImage(step.file)).slice(0, 4);
    if (pictures.length) {
      const strip = element('span', '', 'mini');
      for (const step of pictures) strip.append(picture(task, step));
      list.querySelector('summary').append(strip);
    }
    meta.steps.forEach((step, index) => {
      const row = fold(task, id + ':' + index, AGENTS[step.agent] + ' · ' + step.verb + '  ' + step.detail, 'step');
      row.append(element('pre', step.detail || '(ayrıntı yok)'));
      list.append(row);
    });
    block.append(list);
    // Ajanın yarattığı ya da değiştirdiği, açılabilen dosyalar kart olarak.
    const made = files(meta.steps.filter(step => step.verb === 'Değiştirdi')).filter(step => isImage(step.file) || /\.(html?|pdf|md|svg|mp4)$/i.test(step.file)).slice(0, 6);
    if (made.length) {
      const cards = element('div', '', 'file-cards');
      for (const step of made) cards.append(fileCard(task, step));
      block.append(cards);
    }
  }
  const used = Object.entries(meta.usage || {});
  if (used.length) {
    const total = used.reduce((all, [, sum]) => all + sum.input + sum.output, 0);
    const spent = fold(task, id + ':usage', 'Harcama: ' + amount(total) + ' token', 'usage');
    spent.append(...used.map(([key, sum]) => element('div', AGENTS[key] + ': ' + amount(sum.input + sum.output) + ' token' +
      (sum.cached ? ', bunun ' + amount(sum.cached) + ' kadarı tekrar okunan' : ''))));
    block.append(spent);
  }
  return block;
}

// --- Dosya önizlemeleri ve kartları ---
const isImage = file => /\.(png|jpe?g|gif|webp)$/i.test(file || '');
const files = steps => [...new Map(steps.filter(step => step.file).map(step => [step.file, step])).values()];
const fileUrl = (task, step) => '/dosya?t=' + encodeURIComponent(token) + '&klasor=' + encodeURIComponent(task.folder || folder) +
  '&ajan=' + encodeURIComponent(step.agent) + '&yol=' + encodeURIComponent(step.file);
function picture(task, step) {
  const image = document.createElement('img');
  image.src = fileUrl(task, step); image.alt = ''; image.loading = 'lazy';
  image.onerror = () => image.remove(); // dosya artık yoksa iz bırakmaz
  return image;
}
function fileCard(task, step) {
  const card = element('div', '', 'file-card');
  const name = step.file.split(/[\\/]/).pop();
  if (isImage(step.file)) card.append(picture(task, step));
  else if (/\.html?$/i.test(step.file)) {
    // Sayfanın küçük ekran görüntüsü (sunucu üretir); olmazsa tür etiketi kalır.
    const shot = document.createElement('img');
    shot.alt = ''; shot.loading = 'lazy'; shot.src = fileUrl(task, step).replace('/dosya?', '/onizleme?');
    const label = element('span', 'HTML', 'kind');
    shot.onerror = () => shot.replaceWith(label);
    card.append(shot);
  }
  else card.append(element('span', (name.split('.').pop() || 'dosya').toUpperCase(), 'kind'));
  const open = element('button', 'Aç');
  open.type = 'button';
  open.onclick = () => ask({ type: 'openFile', folder: task.folder || folder, agent: step.agent, file: step.file });
  const label = element('span', name, 'file-name'); label.title = step.file;
  card.append(label, open);
  return card;
}
function copyButton(text, className = 'copy') {
  const button = element('button', 'Kopyala', className);
  button.type = 'button';
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(text); button.textContent = 'Kopyalandı'; } catch { button.textContent = 'Kopyalanamadı'; }
    setTimeout(() => { button.textContent = 'Kopyala'; }, 1500);
  };
  return button;
}

// --- Ajan durumu: yalnız son çağrının sonucu; denemek için ayrıca token harcanmaz. ---
function showAgents(agents) {
  byId('agents').replaceChildren(...['claude', 'codex'].map(agent => {
    const state = agents[agent];
    const time = state ? new Date(state.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
    const row = element('li', '', state ? state.ok ? 'ok' : 'bad' : '');
    row.append(element('strong', AGENTS[agent]), element('span', !state ? 'Henüz kullanılmadı' : state.ok ? 'Son çağrı tamam · ' + time : state.text + ' · ' + time));
    return row;
  }));
}

// Tek ajanlık iş ya da soru yarıda kaldıysa diğer ajana tek tıkla verilir. Ekler saklanmadığı için ekli işlerde çıkmaz.
const canHandOver = run => ['', 'tek', 'soru'].includes(run.kind) && !run.merging && !run.files?.length &&
  (run.phase === 'hata' || (run.phase === 'bitti' && Object.keys(run.failed || {}).length > 0));

// Yarıda kalan ya da durdurulan işi aynı biçimde yeniden gönderir.
function retryCard(task) {
  const run = task.run;
  const card = element('div', '', 'plan retry');
  const again = element('button', 'Yeniden dene');
  again.type = 'button';
  again.onclick = () => {
    again.disabled = true;
    pendingRun = true;
    ask({ type: 'startRun', model: byId('model').value, mode: run.kind === 'ekip' ? 'ekip' : 'auto', conversation: task.id, task: run.task,
      folders: run.extraFolders, skill: run.skill?.name });
  };
  const edit = element('button', 'Düzenle');
  edit.type = 'button';
  edit.onclick = () => { input.value = run.task; input.focus(); updateSend(); };
  const actions = element('div', '', 'actions');
  actions.append(again, edit, element('span', run.phase === 'iptal' ? 'İş durduruldu.' : 'İş yarıda kaldı.', 'soft'));
  card.append(actions);
  return card;
}

function handOverCard(task) {
  const run = task.run;
  const other = (Object.keys(run.failed || {})[0] || run.agent || 'claude') === 'claude' ? 'codex' : 'claude';
  const card = element('div', '', 'plan long');
  const go = element('button', AGENTS[other] + '’' + (other === 'claude' ? 'a' : 'e') + ' ver');
  go.type = 'button';
  go.onclick = () => {
    go.disabled = true;
    pendingRun = true;
    ask({ type: 'startRun', model: byId('model').value, mode: 'auto', conversation: task.id, task: run.task, agent: other, kind: run.kind,
      folders: run.extraFolders, skill: run.skill?.name });
  };
  const actions = element('div', '', 'actions');
  actions.append(go, element('span', 'Aynı istek diğer ajana gönderilir.', 'soft'));
  card.append(element('strong', 'İş yarıda kaldı'), actions);
  return card;
}

// --- Kaydedilmemiş değişiklikler: ajanların değişiklik işleri yalnız son commit’i görür. ---
function commitCard(task) {
  task.pick ??= new Map();
  const list = element('div', '', 'picks');
  const chosen = () => lastGit.files.filter(file => task.pick.get(file.path) ?? !file.untracked).map(file => file.path);
  const go = element('button', '');
  go.type = 'button';
  const label = () => { go.textContent = 'Kaydet (' + chosen().length + ' dosya)'; go.disabled = !chosen().length; go.dataset.sure = ''; };
  for (const file of lastGit.files) {
    const row = element('label', '');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = task.pick.get(file.path) ?? !file.untracked;
    box.onchange = () => { task.pick.set(file.path, box.checked); label(); };
    row.append(box, element('span', file.path), element('span', file.untracked ? 'yeni' : '', 'soft'));
    list.append(row);
  }
  go.onclick = () => {
    // İlk tık sorar, ikinci tık commit eder.
    if (!go.dataset.sure) { go.dataset.sure = '1'; go.textContent = 'Emin misin? ' + chosen().length + ' dosya kaydedilecek'; return; }
    go.disabled = true;
    ask({ type: 'commitFiles', paths: chosen() });
  };
  label();
  const card = fold(task, 'commit', lastGit.total + ' dosya kaydedilmemiş · ajanlar bunları görmedi', 'plan long files-list');
  const actions = element('div', '', 'actions');
  actions.append(go, element('span', 'Seçtiklerin Git’e kaydedilir. Yeni dosyalar seçili gelmez.', 'soft'));
  card.append(list, actions);
  return card;
}

// --- Hazır istekler ---
function quickAsks() {
  const row = element('div', '', 'quick');
  for (const text of ['Nerede kaldık?', 'Son değişiklikleri incele', 'Testleri çalıştır']) {
    const button = element('button', text);
    button.type = 'button';
    button.onclick = () => {
      input.value = text;
      byId('target').value = 'auto';
      byId('target').onchange();
      byId('composer').requestSubmit();
    };
    row.append(button);
  }
  return row;
}

function undoCard(task) {
  const card = element('div', '', 'plan');
  const row = element('div', '', 'item');
  for (const result of task.run.results) row.append(changes(task, result));
  const actions = element('div', '', 'actions');
  const undo = element('button', 'Geri al');
  undo.type = 'button';
  undo.disabled = task.run.merging;
  undo.onclick = () => { undo.disabled = true; ask({ type: 'undoRun', id: task.run.id }); };
  actions.append(undo);
  card.append(row, actions);
  return card;
}
function mergeCard(task) {
  const card = element('div', '', 'plan');
  card.append(element('strong', 'Projene eklemeyi onayla'));
  const boxes = [];
  task.merge ??= {};
  for (const result of task.run.results) {
    const row = element('div', '', 'item');
    const label = element('label', '');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = result.agent;
    box.checked = task.merge[result.agent] ?? !result.warning;
    box.onchange = () => { task.merge[result.agent] = box.checked; };
    boxes.push(box);
    label.append(box, AGENTS[result.agent] + (result.warning ? ' (' + result.warning + ')' : ''));
    const details = changes(task, result);
    row.append(label, details);
    card.append(row);
  }
  if (task.run.overlap?.length) card.append(element('div', 'İki ajan da aynı dosyaya yazdı: ' + task.run.overlap.join(', '), 'message note warn'));
  const actions = element('div', '', 'actions');
  const approve = element('button', task.run.merging ? 'Ekleniyor…' : 'Seçilenleri projene ekle');
  approve.type = 'button';
  approve.disabled = task.run.merging;
  approve.onclick = () => {
    const agents = boxes.filter(box => box.checked).map(box => box.value);
    if (!agents.length) { byId('problem').textContent = 'En az bir ajanın işini seç.'; return; }
    approve.disabled = true;
    ask({ type: 'mergeRun', agents });
  };
  actions.append(approve, element('span', 'Seçtiklerin projene eklenir. Çakışma olursa hiçbir şey değişmez.', 'soft'));
  card.append(actions);
  return card;
}
byId('cancel').onclick = () => ask({ type: 'cancelRun' });
byId('target').onchange = () => updateSend();
byId('send').onclick = event => { if (byId('send').dataset.stop) { event.preventDefault(); ask({ type: 'cancelRun' }); } };
// En alta in düğmesi: yukarı kaydırınca belirir.
byId('chat').addEventListener('scroll', () => { const chat = byId('chat'); byId('down').hidden = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 240; });
byId('down').onclick = () => { const chat = byId('chat'); chat.scrollTo({ top: chat.scrollHeight, behavior: calm.matches ? 'auto' : 'smooth' }); };
// Kısayollar: Ctrl+N yeni sohbet, Ctrl+K sohbet arama.
document.addEventListener('keydown', event => {
  if (!event.ctrlKey || event.altKey || event.shiftKey) return;
  if (event.key.toLowerCase() === 'n') { event.preventDefault(); byId('new').click(); }
  if (event.key.toLowerCase() === 'k') { event.preventDefault(); showView('chat'); byId('search').focus(); byId('search').select(); }
});
// Pencere arkadayken iş biterse başlık söyler; pencereye dönünce eski hâline gelir.
addEventListener('focus', () => { document.title = 'Ajan Router'; });

byId('search').oninput = () => render();
byId('model').value = localStorage.getItem('model') || '';
byId('model').onchange = () => localStorage.setItem('model', byId('model').value);
byId('remove').onclick = event => {
  // İlk tık sorar, ikinci tık siler.
  if (event.target.textContent !== 'Silinsin mi?') { event.target.textContent = 'Silinsin mi?'; return; }
  ask({ type: 'deleteConversation', id: selected.id });
};
byId('new').onclick = () => { selected = undefined; showView('chat'); render(); input.focus(); };
input.oninput = () => {
  const typed = /^\/(\S*)$/.exec(input.value);
  if (typed) openMenu('commands', typed[1]);
  else closeMenu();
  updateSend();
};
input.onkeydown = event => {
  const first = !byId('menu').hidden && byId('menu').querySelector('button');
  if (event.key === 'Enter' && first) { event.preventDefault(); first.click(); return; }
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); byId('composer').requestSubmit(); }
};
byId('composer').onsubmit = event => {
  event.preventDefault();
  if (byId('send').disabled) return;
  const text = input.value.trim() || 'Eklediklerime bak.';
  const target = byId('target').value;
  if (target === 'team' || target === 'auto') {
    pendingRun = true;
    ask({ type: 'startRun', model: byId('model').value, conversation: selected?.id, task: text, mode: target === 'auto' ? 'auto' : 'ekip', files: pending.map(({ name, data }) => ({ name, data })), folders: extra.folders, skill: extra.skill || undefined });
    return;
  }
  if (pending.length || extra.folders.length || extra.skill) { byId('problem').textContent = 'Ekler terminale aktarılamaz; Otomatik ya da Ekip seç.'; return; }
  const chosen = target === 'both' ? ['claude', 'codex'] : [target];
  if (!selected) tasks.unshift(selected = { title: text.split('\n')[0].slice(0, 60), messages: [], sent: false });
  selected.messages.push({ text });
  const delivered = [], refused = [];
  for (const agent of chosen) {
    const { terminal, running } = panes[agent];
    // Yalnız "yapıştırma" kipi açıkken aktarılır ve Enter gönderilmez: açık bir onay sorusu kendiliğinden yanıtlanmaz.
    if (running() && terminal.modes.bracketedPasteMode) { terminal.paste(text); delivered.push(agent); }
    else {
      if (!panes[agent].socket) panes[agent].start();
      refused.push(agent);
    }
  }
  const list = agents => agents.map(agent => names[agent]).join(' ve ');
  if (delivered.length) {
    selected.sent = true;
    selected.messages.push({ note: true, text: list(delivered) + ' terminaline yazıldı. Terminaller sayfasında kontrol edip Enter’a bas.', go: delivered[0] });
    input.value = '';
    byId('send').disabled = true;
  }
  if (refused.length) selected.messages.push({ note: true, text: list(refused) + ' henüz yazı kabul etmiyor. Terminaldeki soruyu yanıtlayıp yeniden dene.' });
  render();
};
render();
