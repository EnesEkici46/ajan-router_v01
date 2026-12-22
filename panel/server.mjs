import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, extname, join, resolve, sep } from 'node:path';
import pty from 'node-pty';
import { WebSocketServer } from 'ws';
import { claudeCommand, codexCommand } from '../router.mjs';
import { checkFolder, commitFiles, gitStatus, pickFolder } from './workspace.mjs';
import { Orchestra, cleanEnvironment, listSkills } from './orchestra.mjs';
import { History } from './history.mjs';

const local = path => fileURLToPath(new URL(path, import.meta.url));
const files = {
  '/': ['public/index.html', 'text/html'],
  '/client.js': ['public/client.js', 'text/javascript'],
  '/xterm.js': ['node_modules/@xterm/xterm/lib/xterm.js', 'text/javascript'],
  '/xterm.css': ['node_modules/@xterm/xterm/css/xterm.css', 'text/css'],
  '/ikon.png': ['public/ikon.png', 'image/png'],
  '/gsap.js': ['node_modules/gsap/dist/gsap.min.js', 'text/javascript'],
  '/fit.js': ['node_modules/@xterm/addon-fit/lib/addon-fit.js', 'text/javascript'],
};
const agents = { claude: claudeCommand, codex: codexCommand };
const IMAGES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
// Aç düğmesiyle varsayılan programda açılabilecek türler; çalıştırılabilir dosya açılmaz.
const OPENABLE = new Set([...Object.keys(IMAGES), '.html', '.htm', '.pdf', '.md', '.txt', '.svg', '.mp4', '.mp3', '.wav', '.csv', '.json']);

function sameToken(expected, received) {
  const left = Buffer.from(expected);
  const right = Buffer.from(String(received));
  return left.length === right.length && timingSafeEqual(left, right);
}

// Son kullanılan proje klasörleri (yalnız yollar; görev ve yanıt kaydedilmez).
const isFolder = path => { try { return statSync(path).isDirectory(); } catch { return false; } };
function readRecent(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')).filter(path => typeof path === 'string' && isFolder(path)); } catch { return []; }
}

export async function startPanel({ folder, port = 5321, onEmpty, runner, home, remember } = {}) {
  let recent = remember ? readRecent(remember) : [];
  const start = folder || recent[0] || local('deneme-klasoru');
  if (!folder && !recent[0]) mkdirSync(start, { recursive: true });
  let workingDirectory = checkFolder(resolve(start));
  const keep = path => {
    recent = [path, ...recent.filter(other => other !== path)].slice(0, 6);
    if (!remember) return;
    try { mkdirSync(dirname(remember), { recursive: true }); writeFileSync(remember, JSON.stringify(recent)); } catch { /* hatırlamak şart değil */ }
  };
  const token = randomBytes(24).toString('hex');
  const running = new Set();
  const controls = new Set();
  const flowLog = { claude: [], codex: [] };
  const broadcast = message => { const text = JSON.stringify(message); for (const socket of controls) socket.readyState === 1 && socket.send(text); };
  const history = new History(remember ? join(dirname(remember), 'gecmis.json') : null);
  let summarizing = false, lastRemoved = null; // son silinen sohbet, kısa süre geri getirilebilir
  const orchestra = new Orchestra({
    runner, home,
    health: agents => broadcast({ type: 'agents', agents }),
    publish: run => { history.record(run); broadcast({ type: 'run', run }); },
    flow: (agent, text) => {
      flowLog[agent].push(text);
      if (flowLog[agent].length > 2000) flowLog[agent].splice(0, 500);
      broadcast({ type: 'flow', agent, text });
    },
  });
  let host;

  // Ajanın dokunduğu dosya: yalnız bilinen proje klasörlerinin (ve süren işin kopyalarının) içinden.
  const locate = (folder, agent, rel) => {
    const known = new Set([workingDirectory, ...recent, ...history.list.map(item => item.folder)].filter(Boolean));
    if (typeof folder !== 'string' || typeof rel !== 'string' || !rel || !known.has(folder)) return null;
    const run = orchestra.run, roots = [];
    if (run?.folder === folder) { if (run.worktrees?.[agent]) roots.push(run.worktrees[agent]); if (run.repo) roots.push(run.repo); }
    roots.push(folder);
    for (const root of roots) {
      const path = resolve(root, rel);
      if ((path.startsWith(root + sep)) && existsSync(path) && statSync(path).isFile()) return path;
    }
    return null;
  };
  // HTML sayfasının ekran görüntüsü: başsız Edge, ayrı profil; aynı dosya ve tarih için bir kez üretilir.
  const shots = join(orchestra.home, '..', 'onizleme');
  const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  const making = new Map();
  const snapshot = path => {
    const key = createHash('sha1').update(path + ':' + statSync(path).mtimeMs).digest('hex').slice(0, 20);
    const out = join(shots, key + '.png');
    if (existsSync(out)) return Promise.resolve(readFileSync(out));
    if (!EDGE) return Promise.reject(new Error('Edge yok'));
    if (!making.has(key)) {
      mkdirSync(shots, { recursive: true });
      making.set(key, new Promise((done, fail) => execFile(EDGE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
        '--user-data-dir=' + join(shots, 'profil'), '--window-size=880,560', '--virtual-time-budget=2000', '--screenshot=' + out, pathToFileURL(path).href],
        { timeout: 30000, windowsHide: true }, () => existsSync(out) ? done(readFileSync(out)) : fail(new Error('önizleme yok'))))
        .finally(() => making.delete(key)));
    }
    return making.get(key);
  };
  const server = createServer((request, response) => {
    const address = new URL(request.url, 'http://yerel');
    if (request.headers.host === host && address.pathname === '/onizleme') {
      const allowed = sameToken(token, address.searchParams.get('t') || '');
      const path = allowed && locate(address.searchParams.get('klasor'), address.searchParams.get('ajan'), address.searchParams.get('yol'));
      if (!path || !/\.html?$/i.test(path)) return response.writeHead(404).end();
      snapshot(path).then(image => response.writeHead(200, { 'Content-Type': 'image/png', 'Content-Security-Policy': "default-src 'none'", 'Cache-Control': 'no-store' }).end(image),
        () => response.writeHead(404).end());
      return;
    }
    if (request.headers.host === host && address.pathname === '/dosya') {
      const allowed = sameToken(token, address.searchParams.get('t') || '');
      const path = allowed && locate(address.searchParams.get('klasor'), address.searchParams.get('ajan'), address.searchParams.get('yol'));
      const type = path && IMAGES[extname(path).toLowerCase()];
      if (!type || statSync(path).size > 20 * 1024 * 1024) return response.writeHead(404).end();
      return response.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': "default-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' })
        .end(readFileSync(path));
    }
    const entry = request.headers.host === host && files[request.url];
    if (!entry) return response.writeHead(404).end();
    response.writeHead(200, {
      'Content-Type': entry[1] + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
      'Cache-Control': 'no-store',
    }).end(readFileSync(local(entry[0])));
  });

  // Terminal açmak komut çalıştırmak demek: yalnız bu bilgisayar, bu sayfa ve bu oturumun anahtarı.
  const sockets = new WebSocketServer({
    server,
    maxPayload: 30 * 1024 * 1024, // 4 görsel × 5 MB (base64)
    verifyClient: ({ origin, req }) => req.headers.host === host && origin === 'http://' + host,
  });

  // Klasör ve Git bilgisi için ayrı bağlantı; aynı anda tek istek işlenir.
  async function handleControl(message) {
    if (message.type === 'setFolder') keep(workingDirectory = checkFolder(message.path));
    else if (message.type === 'startRun') {
      const conversation = history.find(message.conversation)?.id;
      await orchestra.start(message.task, workingDirectory, message.mode === 'auto' ? 'auto' : 'ekip',
        { files: message.files, folders: message.folders, skill: message.skill, conversation, earlier: conversation ? history.context(conversation) : '',
          model: message.model,
          force: ['claude', 'codex'].includes(message.agent) ? { agent: message.agent, kind: message.kind === 'soru' ? 'soru' : 'tek' } : undefined });
    } else if (message.type === 'continueConversation') {
      const source = history.find(message.id);
      if (!source) throw new Error('Sohbet bulunamadı.');
      if (summarizing) throw new Error('Bir sohbet zaten özetleniyor.');
      summarizing = true;
      // Kuyrukta beklenmez: özet sürerken diğer düğmeler çalışsın.
      orchestra.summarize(history.context(source.id, 30000))
        .then(summary => broadcast({ type: 'history', select: history.branch(source, summary), conversations: history.list }),
          error => broadcast({ type: 'error', text: 'Yeni sohbet açılamadı: ' + error.message }))
        .finally(() => { summarizing = false; });
    } else if (message.type === 'deleteConversation') {
      if (orchestra.busy && orchestra.run.conversation === message.id) throw new Error('Süren sohbet silinemez.');
      if (orchestra.run?.conversation === message.id) orchestra.run = null;
      lastRemoved = history.remove(message.id);
      return { type: 'history', conversations: history.list, removed: lastRemoved ? { id: message.id, title: lastRemoved.item.title } : null };
    } else if (message.type === 'restoreConversation') {
      if (!lastRemoved || lastRemoved.item.id !== message.id) throw new Error('Bu sohbet artık geri getirilemiyor.');
      history.restore(lastRemoved); lastRemoved = null;
      return { type: 'history', conversations: history.list, select: message.id };
    }
    else if (message.type === 'commitFiles') {
      if (orchestra.run?.merging) throw new Error('Birleştirme sürerken commit edilemez.');
      await commitFiles(workingDirectory, message.paths);
    }
    else if (message.type === 'openFile') {
      const path = locate(message.folder, message.agent, message.file);
      if (!path) throw new Error('Dosya bulunamadı; iş projene eklenmemiş ya da silinmiş olabilir.');
      if (!OPENABLE.has(extname(path).toLowerCase())) throw new Error('Bu tür dosya panelden açılmaz: ' + extname(path));
      execFile('explorer.exe', [path], () => {}); // varsayılan programla açar
    }
    else if (message.type === 'openUrl') {
      // Yalnız yerel geliştirme adresleri; varsayılan tarayıcıda açılır.
      const url = String(message.url || '');
      if (!/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:[/?#][^\s]*)?$/.test(url)) throw new Error('Yalnız yerel site adresleri açılır.');
      execFile('explorer.exe', [url], () => {});
    }
    else if (message.type === 'approvePlan') orchestra.approve(message.assignment);
    else if (message.type === 'cancelRun') orchestra.cancel();
    else if (message.type === 'mergeRun') await orchestra.merge(message.agents);
    else if (message.type === 'undoRun') await orchestra.undo(message.id);
    else if (message.type === 'commands') return { type: 'commands', skills: listSkills(workingDirectory).map(({ name }) => name) };
    else if (message.type === 'pickExtra') {
      const picked = await pickFolder(workingDirectory, 'Ajanların okuyacağı klasörü seç');
      return { type: 'extra', path: picked ? checkFolder(picked) : '' };
    } else if (message.type === 'pickFolder') {
      const picked = await pickFolder(workingDirectory, 'Proje klasörünü seç');
      if (picked) keep(workingDirectory = checkFolder(picked));
    } else if (message.type !== 'status') throw new Error('Bilinmeyen istek.');
    return { type: 'status', recent, folder: workingDirectory, git: await gitStatus(workingDirectory).catch(() => ({ repo: false, reason: 'Git okunamadı.' })) };
  }

  sockets.on('connection', socket => {
    let terminal, control = false, pending = 0, queue = Promise.resolve();
    const send = message => socket.readyState === 1 && socket.send(JSON.stringify(message));
    const deadline = setTimeout(() => socket.close(), 5000);
    socket.on('message', async raw => {
      try {
        const message = JSON.parse(raw);
        if (control) {
          if (message.type === 'status' && pending) return;
          pending++;
          queue = queue.then(() => handleControl(message)).then(send, error => send({ type: 'error', text: error.message }))
            .finally(() => pending--);
        } else if (!terminal) {
          if (message.type !== 'open' || !sameToken(token, message.token) ||
              !(message.agent === 'control' || Object.hasOwn(agents, message.agent))) return socket.close();
          clearTimeout(deadline);
          if (message.agent === 'control') {
            control = true;
            controls.add(socket);
            for (const agent of Object.keys(flowLog)) for (const text of flowLog[agent]) send({ type: 'flow', agent, text });
            send({ type: 'history', conversations: history.list });
            send({ type: 'agents', agents: orchestra.health });
            if (orchestra.run) send({ type: 'run', run: orchestra.run });
            return send(await handleControl({ type: 'status' }));
          }
          const [program, ...parameters] = agents[message.agent]();
          terminal = pty.spawn(program, parameters, {
            name: 'xterm-256color', cols: message.cols || 80, rows: message.rows || 24,
            cwd: workingDirectory, env: cleanEnvironment({ TERM: 'xterm-256color' }),
          });
          running.add(terminal.pid);
          terminal.onData(data => send({ type: 'data', data }));
          terminal.onExit(({ exitCode }) => { running.delete(terminal.pid); send({ type: 'exit', exitCode }); socket.close(); });
          send({ type: 'ready', folder: workingDirectory });
        } else if (message.type === 'input') {
          terminal.write(message.data);
        } else if (message.type === 'resize' && message.cols > 0 && message.rows > 0) {
          terminal.resize(message.cols, message.rows);
        }
      } catch (error) {
        send({ type: 'error', text: error.message });
        if (!control) socket.close();
      }
    });
    socket.on('close', () => {
      clearTimeout(deadline);
      controls.delete(socket);
      // node-pty'nin kill() yardımcısı bu makinede AttachConsole hatası veriyor; süreç ağacı doğrudan kapatılır.
      if (terminal && running.has(terminal.pid)) execFile('taskkill.exe', ['/PID', String(terminal.pid), '/T', '/F'], () => {});
      if (onEmpty) setTimeout(() => sockets.clients.size === 0 && onEmpty(), 10000);
    });
  });

  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  host = '127.0.0.1:' + server.address().port;
  return {
    url: 'http://' + host + '/#' + token, host, token, get folder() { return workingDirectory; }, running, orchestra,
    close: () => { orchestra.cancel(); orchestra.forgetImages(); for (const socket of sockets.clients) socket.close(); server.close(); },
  };
}
