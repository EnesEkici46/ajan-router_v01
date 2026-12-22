// Arayüz denemesi: sahte ajanlı panel + başsız Edge (Chrome DevTools protokolü, ek paket yok).
// Çalıştır: node arayuz-deneme.mjs
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { startPanel } from './server.mjs';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!EDGE) { console.log('ATLANDI: Edge bulunamadı'); process.exit(0); }

const root = mkdtempSync(join(tmpdir(), 'arayuz-deneme-')), repo = join(root, 'depo');
const git = (...p) => execFileSync('git', ['-c', 'user.name=d', '-c', 'user.email=d@example.invalid', ...p], { cwd: repo, encoding: 'utf8' });
execFileSync('git', ['init', '-q', '-b', 'ana', repo]);
writeFileSync(join(repo, 'a.txt'), 'a\n'); git('add', '.'); git('commit', '-q', '-m', 'ilk');

const seen = [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
async function runner(agent, { prompt, cwd, light, model, onLine, onUsage }) {
  seen.push({ agent, light, model, prompt });
  onUsage?.({ input: 1000, cached: 0, output: 10 });
  if (light && prompt.includes('resim')) return '{"tur":"tek","ajan":"claude"}';
  if (light) return prompt.includes('yavaş') ? '{"tur":"soru","ajan":"claude"}' : '{"tur":"sohbet","yanit":"merhaba"}';
  onLine('⚙ Read a.txt');
  if (prompt.includes('resim')) { writeFileSync(join(cwd, 'logo.png'), PNG); onLine('✎ add ' + join(cwd, 'logo.png'));
    writeFileSync(join(cwd, 'sayfa.html'), '<body style="background:#0a0;margin:0"><h1>Merhaba</h1></body>'); onLine('✎ add ' + join(cwd, 'sayfa.html'));
    return '## Yaptıklarım\n- Logo çizildi\n- Sayfa eklendi\n1. ilk adım\n2. ikinci adım\n```\nnode ciz.mjs\n```'; }
  if (prompt.includes('yavaş')) await new Promise(done => setTimeout(done, 9000));
  return 'cevap';
}
const panel = await startPanel({ port: 0, folder: repo, runner, home: join(root, 'calisma') });
const profile = join(root, 'profil');
const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(name + ' ' + (ok ? 'TAMAM' : 'HATA ' + detail)); };
let socket;
try {
  let port;
  for (let n = 0; n < 100 && !port; n++) { await new Promise(done => setTimeout(done, 100)); try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* bekle */ } }
  const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent(panel.url), { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(done => socket.once('open', done));
  let id = 0;
  const pending = new Map();
  socket.on('message', raw => { const m = JSON.parse(raw); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise(done => { pending.set(++id, done); socket.send(JSON.stringify({ id, method, params })); });
  const run = async code => {
    const reply = await send('Runtime.evaluate', { expression: '(async () => {' + code + '})()', awaitPromise: true, returnByValue: true });
    if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description || 'sayfa hatası');
    return reply.result?.result?.value;
  };
  const key = async (key, code = key, text) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text, windowsVirtualKeyCode: { Enter: 13, Tab: 9 }[key] || 0 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: { Enter: 13, Tab: 9 }[key] || 0 });
  };
  const wait = async (test, ms = 8000) => { for (let n = 0; n < ms / 100; n++) { if (await run('return ' + test)) return true; await new Promise(done => setTimeout(done, 100)); } return false; };
  await send('Runtime.enable');
  await wait("document.readyState === 'complete' && document.querySelector('#composer')");

  // 1. Enter ile gönderme; harcama ve yapılanlar satırı.
  await run("const t = document.querySelector('#input'); t.focus(); t.value = 'naber'; t.dispatchEvent(new Event('input', { bubbles: true }));");
  await key('Enter', 'Enter', '\r');
  check('ENTER ILE GONDERME', await wait("[...document.querySelectorAll('#chat .message.agent')].some(m => m.textContent.includes('merhaba'))"));
  check('HARCAMA SATIRI', await wait("(document.querySelector('.meta .usage summary')?.textContent || '').includes('Harcama')"));

  // 2. Seçilen model gönderilir ve hatırlanır.
  await run("const m = document.querySelector('#model'); m.value = 'opus'; m.dispatchEvent(new Event('change'));");
  await run("document.querySelector('#new').click(); const t = document.querySelector('#input'); t.value = 'yavaş soru'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#composer').requestSubmit();");
  let chosen = false;
  for (let n = 0; n < 50 && !chosen; n++) { chosen = seen.some(call => !call.light && call.model === 'opus'); await new Promise(done => setTimeout(done, 100)); }
  check('SECILEN MODEL', chosen, JSON.stringify(seen.map(call => call.model)));

  // 3. İş sürerken başka sohbette uyarı çıkar, gönder kapalıdır.
  await run("document.querySelector('#new').click(); const t = document.querySelector('#input'); t.value = 'ikinci'; t.dispatchEvent(new Event('input', { bubbles: true }));");
  check('MESGUL UYARISI', await wait(" !document.querySelector('#busy').hidden && document.querySelector('#send').disabled && document.querySelector('#busy').textContent.includes('yavaş soru')"), await run("return document.querySelector('#busy').hidden + ' ' + document.querySelector('#busy').textContent + ' ' + document.querySelector('#status').textContent"));
  await run("document.querySelector('#busy button').click();");
  check('ORAYA GIT', await run("return document.querySelector('#title').textContent === 'yavaş soru'"));
  check('GONDER DURDUR OLUR', await run("const b = document.querySelector('#send'); return b.textContent === 'Durdur' && !b.disabled"));
  await wait("document.querySelector('#status').textContent === 'Cevaplandı'", 15000);

  // 4. Arama ve tarih.
  await run("const s = document.querySelector('#search'); s.value = 'yavaş'; s.dispatchEvent(new Event('input'));");
  check('ARAMA', await run("const items = [...document.querySelectorAll('#tasks button')]; return items.length === 1 && items[0].querySelector('.name').textContent === 'yavaş soru' && /Bugün/.test(items[0].textContent)"), await run("return [...document.querySelectorAll('#tasks button')].map(b => b.textContent).join(' | ')"));
  await run("const s = document.querySelector('#search'); s.value = 'yokboylebirsey'; s.dispatchEvent(new Event('input'));");
  check('ARAMA BOS', await run("return document.querySelector('#tasks').textContent.includes('Eşleşen sohbet yok')"));
  await run("const s = document.querySelector('#search'); s.value = ''; s.dispatchEvent(new Event('input'));");

  // 5. Sohbeti sil ve geri al.
  await run("document.querySelector('#remove').click(); document.querySelector('#remove').click();");
  check('SILME', await wait("![...document.querySelectorAll('#tasks .name')].some(n => n.textContent === 'yavaş soru') && document.querySelector('#chat .removed')"));
  await run("document.querySelector('#chat .removed button').click();");
  check('SILMEYI GERI AL', await wait("[...document.querySelectorAll('#tasks .name')].some(n => n.textContent === 'yavaş soru') && document.querySelector('#title').textContent === 'yavaş soru'"), await run("return document.querySelector('#title').textContent + ' / ' + document.querySelector('#problem').textContent"));

  // 6. Widget'lar: kod kutusu, adım önizlemesi, dosya kartı (iş projene eklendikten sonra da görünür).
  await run("document.querySelector('#new').click(); const t = document.querySelector('#input'); t.value = 'resim yap'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#composer').requestSubmit();");
  check('KOD KUTUSU', await wait("document.querySelector('.codebox pre')?.textContent === 'node ciz.mjs' && document.querySelector('.codebox .copy')"));
  check('ADIM ONIZLEMESI', await wait("[...document.querySelectorAll('.mini img')].some(i => i.complete && i.naturalWidth > 0)"),
    await run("return document.querySelector('.steps-list summary')?.textContent + ' | ' + [...document.querySelectorAll('.mini img')].map(i => i.src).join(' ')"));
  check('DOSYA KARTI', await wait("[...document.querySelectorAll('.file-card img')].some(i => i.complete && i.naturalWidth > 0) && document.querySelector('.file-card .file-name').textContent === 'logo.png'"));
  check('YABANCI DOSYA KAPALI', await run("const r = await fetch('/dosya?t=yanlis&klasor=x&ajan=claude&yol=logo.png'); const q = await fetch('/dosya?t=' + encodeURIComponent(sessionStorage.getItem('token')) + '&klasor=' + encodeURIComponent('C:\\Windows') + '&ajan=claude&yol=win.ini'); return r.status === 404 && q.status === 404"));
  check('BASLIK VE LISTE', await run("return document.querySelector('.md-h')?.textContent === 'Yaptıklarım' && document.querySelectorAll('ul.md-list li').length === 2 && document.querySelectorAll('ol.md-list li').length === 2"));
  check('HTML ONIZLEMESI', await wait("[...document.querySelectorAll('.file-card img')].some(i => i.src.includes('/onizleme?') && i.complete && i.naturalWidth > 100)", 30000));
  // Durdurulan iş: Yeniden dene kartı çıkar ve işi tekrar gönderir. Önce önceki iş (ekleme dahil) bitsin.
  for (let n = 0; n < 300 && panel.orchestra.busy; n++) await new Promise(done => setTimeout(done, 100));
  await run("document.querySelector('#new').click(); const t = document.querySelector('#input'); t.value = 'yavaş durdur'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#composer').requestSubmit();");
  await wait("document.querySelector('#send').textContent === 'Durdur'");
  await run("document.querySelector('#send').click();");
  check('YENIDEN DENE KARTI', await wait("document.querySelector('.plan.retry button')?.textContent === 'Yeniden dene'"),
    await run("return document.querySelector('#title').textContent + ' | ' + document.querySelector('#status').textContent + ' | ' + document.querySelector('#send').textContent + ' | ' + [...document.querySelectorAll('#chat .plan strong, #chat .message')].map(n => n.textContent.slice(0, 40)).join(' / ')"));
  const before = seen.length;
  await run("document.querySelector('.plan.retry button').click();");
  check('YENIDEN GONDERIR', await wait("document.querySelector('#send').textContent === 'Durdur'") && seen.length > before);
  await run("document.querySelector('#send').click();");
  await wait("document.querySelector('.plan.retry')");
  // 7. Kısayol: Ctrl+K aramaya götürür.
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 });
  check('CTRL K', await run("return document.activeElement.id === 'search'"));

  // 8. Klavye: Tab her etkileşimli öğeye gider ve odak halkası görünür.
  await run("document.activeElement.blur(); document.body.focus();");
  const stops = [];
  for (let n = 0; n < 40; n++) {
    await key('Tab');
    stops.push(await run("const e = document.activeElement; const s = getComputedStyle(e); return { name: (e.id || e.className || e.tagName) + ':' + (e.textContent || e.value || '').trim().slice(0, 18), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0, visible: e.getBoundingClientRect().width > 0 }"));
  }
  const reached = new Set(stops.map(stop => stop.name.split(':')[0]));
  // Sayfa gövdesi tarayıcıya geçiştir; yazı kutusunun odağı çerçevenin rengiyle gösterilir.
  const missing = stops.filter(stop => !/^(BODY|input):/.test(stop.name) && (!stop.ring || !stop.visible)).map(stop => stop.name);
  // Gönder düğmesi boş kutuda kapalıdır, sıraya girmez.
  check('KLAVYE SIRASI', ['new', 'search', 'input', 'target', 'path', 'model'].every(name => reached.has(name)), [...reached].join(' '));
  check('ODAK HALKASI', missing.length === 0, missing.join(' | '));

  // 7. Hata yok.
  const errors = await run("return window.__hatalar || []");
  check('KONSOL', errors.length === 0, errors.join(' | '));
} catch (error) {
  console.log('HATA', error.message); results.push(false);
} finally {
  socket?.close(); edge.kill(); panel.close();
  setTimeout(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* Edge dosyayı tutuyor olabilir */ } process.exit(results.every(Boolean) ? 0 : 1); }, 800);
}
