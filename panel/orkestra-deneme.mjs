// Ekip akışını sahte ajanlarla uçtan uca sınar (gerçek ajan çağrısı yok).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { extractJson, readAttachments, readStep, readUsage } from './orchestra.mjs';
import { commitFiles } from './workspace.mjs';
import { startPanel } from './server.mjs';

const root = mkdtempSync(join(tmpdir(), 'orkestra-deneme-'));
const repo = join(root, 'depo');
const git = (...parameters) => execFileSync('git', ['-c', 'user.name=d', '-c', 'user.email=d@example.invalid', ...parameters], { cwd: repo, encoding: 'utf8' });
execFileSync('git', ['init', '-q', '-b', 'ana', repo]);
writeFileSync(join(repo, 'README.md'), 'deneme\n');
git('add', '.'); git('commit', '-q', '-m', 'ilk');

const calls = [];
let fail = null, overlap = false;
let triage = null;
let seen = null;
const models = [];
async function runner(agent, { prompt, cwd, write, light, model, images, folders, onLine, onUsage }) {
  if (!light) models.push((prompt.includes('ekip arkadaşın') ? 'ekip ' : 'tek ') + agent + ' ' + (model || '-'));
  if (prompt.includes('<<<SORU') && prompt.includes('kota dene') && agent === 'claude') throw new Error('Claude kota ya da kapasite sınırına ulaştı.');
  onUsage?.({ input: 100, cached: 40, output: 10 });
  if (images?.length) seen = { agent, light, exists: images.every(existsSync), named: prompt.includes(images[0]), folders, prompt };
  if (light) { calls.push('haiku'); return triage; }
  if (prompt.includes('<<<SORU')) {
    calls.push(agent + (write ? ':yaz' : ':soru'));
    seen = { cwd, fresh: existsSync(join(cwd, 'taze.txt')) };
    return 'Kullanılan: x\n\ntaze bilgi';
  }
  if (triage && prompt.includes('<<<GÖREV')) {
    calls.push(agent + ':tek');
    if (prompt.includes('ekip arkadaşın')) throw new Error('tek ajana ekip istemi gitti');
    if (prompt.includes('soru var')) return 'cevap';
    writeFileSync(join(cwd, 'tek.txt'), 'tek\n'); return 'yaptım';
  }
  calls.push(agent + (write ? ':yaz' : ':oku'));
  onLine('⚙ Read README.md');
  if (fail === agent && prompt.includes('SENİN_MADDELERİN')) {
    writeFileSync(join(cwd, agent + '-yarim.txt'), 'yarim\n');
    throw new Error(agent + ' kota sınırı');
  }
  if (!prompt.startsWith('[ÇAĞRI: Ajan Router→')) throw new Error('çağrı etiketi yok');
  if (prompt.includes('<<<SON_KONTROL')) {
    if (write || !existsSync(join(cwd, 'claude.txt')) || cwd.includes('calisma')) throw new Error('kontrol yanlış yerde');
    return 'Geçti';
  }
  if (prompt.includes('maddeye böl')) return 'Kullanılan: x\n```json\n{"maddeler":[{"id":"A","metin":"Toplama işlevi","ben_alirim":false,"neden":"kod"},{"id":"B","metin":"README kullanım","ben_alirim":true,"neden":"metin"},{"id":"C","metin":"Test","ben_alirim":true}],"ortak_kurallar":["Türkçe yorum"],"son_kontrol":"iki dosya birlikte duruyor"}\n```';
  if (prompt.includes('Claude görevi maddelere ayırdı')) return '{"secimler":[{"id":"A","ben_alirim":true},{"id":"B","ben_alirim":false},{"id":"C","ben_alirim":true}],"kurallara_ek":["ESM"],"itiraz":""}';
  if (prompt.includes('SENİN_MADDELERİN')) { writeFileSync(join(cwd, agent + '.txt'), 'ilk\n'); return agent + ' işini yaptı'; }
  if (/Somut bulgular|<<<İNCELEME/.test(prompt) && !prompt.includes('eksik görünmeleri normaldir')) throw new Error('sınır uyarısı yok');
  if (prompt.includes('Dosya değiştirme. Somut bulgular')) {
    if (!fail && !overlap && !prompt.includes('+ilk')) throw new Error('inceleme diff almadı');
    return 'Uygun';
  }
  if (prompt.includes('<<<İNCELEME')) { writeFileSync(join(cwd, agent + '.txt'), 'ilk\nduzeltildi\n' + (fail ? 'ikinci\n' : '')); if (overlap) writeFileSync(join(cwd, 'ortak.txt'), agent + '\n'); return 'Katıldım, düzelttim'; }
  throw new Error('beklenmeyen istem: ' + calls.join(' ') + ' | ' + prompt.slice(150, 330));
}

const home = join(root, 'calisma');
const panel = await startPanel({ port: 0, folder: repo, runner, home });
const socket = new WebSocket('ws://' + panel.host, { origin: 'http://' + panel.host });
let run, flows = 0;
const waitFor = phase => new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error('zaman aşımı: ' + phase + ' (son: ' + run?.phase + ')')), 15000);
  const check = () => { if (run?.phase === phase) { clearTimeout(timer); done(run); } else if (run?.phase === 'hata') { clearTimeout(timer); fail(new Error(run.log.at(-1).text)); } };
  socket.on('message', check); check();
});
socket.on('message', raw => { const message = JSON.parse(raw); if (message.type === 'run') run = message.run; if (message.type === 'flow') flows++; });
await new Promise(done => socket.once('open', done));
socket.send(JSON.stringify({ type: 'open', token: panel.token, agent: 'control' }));
socket.send(JSON.stringify({ type: 'startRun', task: 'A ve B ve C' }));
await waitFor('dagilim');
const plan = run.items.map(item => item.id + '=' + item.agent).join(' ');
console.log('dagilim:', plan, '| kurallar:', run.conventions.join(', '));
socket.send(JSON.stringify({ type: 'approvePlan', assignment: { A: 'codex', B: 'claude' } }));
await new Promise(done => setTimeout(done, 300));
const refused = run.phase === 'dagilim';
socket.send(JSON.stringify({ type: 'approvePlan', assignment: { A: 'codex', B: 'claude', C: 'claude' } }));
await waitFor('bitti');
const log = (branch, path) => execFileSync('git', ['-C', repo, 'show', branch + ':' + path], { encoding: 'utf8' });
// Koşullar ayrı ayrı: düşen olursa adıyla yazılır.
const conditions = {
  dagilim: plan === 'A=codex B=claude C=null', red: refused,
  claudeDuzeltti: log(run.branches.claude, 'claude.txt').includes('duzeltildi'), codexDuzeltti: log(run.branches.codex, 'codex.txt').includes('duzeltildi'),
  anaDal: git('rev-parse', '--abbrev-ref', 'HEAD').trim() === 'ana', readmeTemiz: !readFileSync(join(repo, 'README.md'), 'utf8').includes('x'),
  akis: flows > 5,
  // Aynı aşamadaki iki ajan yan yana çalışır: sıraları aşama içinde değişebilir, aşamaların sırası değişmez.
  sira: [0, 2, 4, 6].map(at => calls.slice(at, at + 2).sort().join(' ')).join(' ') === 'claude:oku codex:oku claude:yaz codex:yaz claude:oku codex:oku claude:yaz codex:yaz',
  json: extractJson('a {"b":1} c').b === 1,
};
const ok = Object.values(conditions).every(Boolean);
if (!ok) console.log('dusen kosullar:', Object.keys(conditions).filter(name => !conditions[name]).join(', '));
console.log('cagrilar:', calls.join(' '));
console.log('eksik secim reddedildi=' + refused, 'akis satiri=' + flows, 'son mesaj:', run.log.at(-1).text.split('\n')[0]);
console.log('EKIP AKISI ' + (ok ? 'TAMAM' : 'HATA'));

const until = async test => { for (let n = 0; n < 300; n++) { if (run && test(run)) return; await new Promise(done => setTimeout(done, 50)); } throw new Error('zaman aşımı: ' + run?.phase + ' ' + run?.log.at(-1).text); };
const merge = agents => socket.send(JSON.stringify({ type: 'mergeRun', agents }));
const clean = () => { for (const path of Object.values(run.worktrees)) if (existsSync(path)) git('worktree', 'remove', '--force', path); };
// Kirli depoda birleştirme reddedilir, temizlenince iki dal birden gelir.
writeFileSync(join(repo, 'README.md'), 'kirli\n');
const before = git('rev-parse', 'HEAD');
merge(['claude', 'codex']);
await until(r => !r.merging && r.log.at(-1).text.includes('kaydedilmemiş'));
const dirty = git('rev-parse', 'HEAD') === before;
git('checkout', '-q', '--', 'README.md');
merge(['claude', 'codex']);
await until(r => r.merged && !r.merging);
const checked = run.status === 'Projene eklendi' && run.log.at(-1).author.includes('birleştirme sonrası') && run.log.at(-1).text === 'Geçti';
console.log('SON KONTROL ' + (checked ? 'TAMAM' : 'HATA'));
const merged = existsSync(join(repo, 'claude.txt')) && existsSync(join(repo, 'codex.txt'));
// Birleşmeden sonra kopyalar ve birleşen dallar temizlenir.
const tidied = Object.values(run.worktrees).every(path => !existsSync(path)) && Object.values(run.branches).every(branch => git('branch', '--list', branch).trim() === '');
console.log('TEMIZLIK ' + (tidied ? 'TAMAM' : 'HATA'));
console.log('BIRLESTIRME ' + (dirty && merged ? 'TAMAM' : 'HATA'));
clean();

// Bir ajan düşer: diğerinin işi incelenir, yarım iş dalda kalır; çakışmada ana dal değişmez.
fail = 'claude';
const first = run.id;
await new Promise(done => setTimeout(done, 1100));
socket.send(JSON.stringify({ type: 'startRun', task: 'ikinci' }));
await until(r => r.id !== first && r.phase === 'dagilim');
socket.send(JSON.stringify({ type: 'approvePlan', assignment: { A: 'codex', B: 'claude', C: 'claude' } }));
await until(r => r.phase === 'bitti');
const survived = run.status === 'Bir ajan yarıda kaldı' && run.failed.claude && !run.failed.codex &&
  run.results.map(r => r.agent).join() === 'claude,codex' && run.results[0].warning && log(run.branches.claude, 'claude-yarim.txt').includes('yarim');
console.log('DUSEN AJAN ' + (survived ? 'TAMAM' : 'HATA'));
writeFileSync(join(repo, 'codex.txt'), 'baska\n'); git('commit', '-q', '-am', 'cakisma');
const head = git('rev-parse', 'HEAD');
merge(['claude', 'codex']);
await until(r => !r.merging && r.log.at(-1).text.includes('birleşmedi'));
const conflict = git('rev-parse', 'HEAD') === head && !run.merged && !existsSync(join(repo, 'claude-yarim.txt')) && git('status', '--porcelain') === '';
console.log('CAKISMA ' + (conflict ? 'TAMAM' : 'HATA'));
const quiet = run.overlap.length === 0;
// İki ajan aynı dosyaya yazarsa uyarı çıkar.
clean();
fail = null; overlap = true;
const second = run.id;
await new Promise(done => setTimeout(done, 1100));
socket.send(JSON.stringify({ type: 'startRun', task: 'ucuncu' }));
await until(r => r.id !== second && r.phase === 'dagilim');
socket.send(JSON.stringify({ type: 'approvePlan', assignment: { A: 'codex', B: 'claude', C: 'claude' } }));
await until(r => r.phase === 'bitti');
const warned = quiet && run.overlap.join() === 'ortak.txt' && run.log.at(-1).text.includes('aynı dosyaya');
console.log('ORTAK DOSYA UYARISI ' + (warned ? 'TAMAM' : 'HATA'));
const all = tidied && checked && ok && dirty && merged && survived && conflict && warned;

// Otomatik kip: sohbet tek Haiku çağrısı; küçük iş tek ajan; soru ise dal bırakmaz.
const auto = async (task, reply) => {
  const previous = run.id; triage = reply; calls.length = 0;
  await new Promise(done => setTimeout(done, 1100));
  socket.send(JSON.stringify({ type: 'startRun', task, mode: 'auto' }));
  await until(r => r.id !== previous && ['bitti', 'hata'].includes(r.phase) && !r.merging);
  return calls.join(' ');
};
clean();
const branches = () => git('branch', '--list', 'ajan-router/*').split('\n').length;
const chat = await auto('naber', '{"tur":"sohbet","yanit":"iyiyim"}') === 'haiku' && run.kind === 'sohbet' && run.log.at(-1).text === 'iyiyim' && !run.repo;
const small = await auto('dosya ekle', '{"tur":"tek","ajan":"claude"}') === 'haiku claude:tek' && run.results.map(r => r.agent).join() === 'claude' && !run.worktrees.codex;
const kept = run.worktrees.claude;
const added = Boolean(run.merged) && existsSync(join(repo, 'tek.txt'));
socket.send(JSON.stringify({ type: 'undoRun', id: run.id }));
await until(r => r.undone && !r.merging);
const undone = added && !existsSync(join(repo, 'tek.txt')) && git('status', '--porcelain') === '';
console.log('OTOMATIK EKLEME VE GERI AL ' + (undone ? 'TAMAM' : 'HATA'));
const count = branches();
const question = await auto('soru var', '{"tur":"tek","ajan":"codex"}') === 'haiku codex:tek' && run.results.length === 0 && run.status === 'Tamamlandı' && branches() === count && !existsSync(run.worktrees.codex);
if (existsSync(kept)) git('worktree', 'remove', '--force', kept);
console.log('SOHBET ' + (chat ? 'TAMAM' : 'HATA'), '| TEK AJAN ' + (small ? 'TAMAM' : 'HATA'), '| SORU ' + (question ? 'TAMAM' : 'HATA'));
// Soru: kopya açılmaz, asıl klasör yalnız okunur; commit edilmemiş dosya görünür.
writeFileSync(join(repo, 'taze.txt'), 'commit edilmedi\n');
const earlierBranches = branches();
const asked = await auto('nerede kaldık', '{"tur":"soru","ajan":"claude"}') === 'haiku claude:yaz' && run.kind === 'soru' && seen.cwd === repo && seen.fresh &&
  run.log.at(-1).text === 'taze bilgi' && !Object.keys(run.worktrees).length && branches() === earlierBranches && !run.log.some(entry => entry.kind === 'warn');
rmSync(join(repo, 'taze.txt'));
console.log('GUNCEL DOSYA SORUSU ' + (asked ? 'TAMAM' : 'HATA'));
// Panelden seçilen model her Claude çağrısına gider.
{
  const mark = models.length, previous = run.id;
  await new Promise(done => setTimeout(done, 1100));
  socket.send(JSON.stringify({ type: 'startRun', mode: 'auto', task: 'nerede kaldık', agent: 'claude', kind: 'soru', model: 'opus' }));
  await until(r => r.id !== previous && r.phase === 'bitti');
  var overridden = models.slice(mark).join() === 'tek claude opus';
  models.splice(mark);
}
console.log('SECILEN MODEL ' + (overridden ? 'TAMAM' : 'HATA'));
// Harcama ve işlem listesi göreve yazılır; düşen ajanın durumu tutulur, aynı iş diğerine verilebilir.
writeFileSync(join(repo, 'taze.txt'), 'x\n');
let health = null;
socket.on('message', raw => { const message = JSON.parse(raw); if (message.type === 'agents') health = message.agents; });
await auto('kota dene', '{"tur":"soru","ajan":"claude"}');
const fell = run.phase === 'hata' && run.agent === 'claude' && health.claude.ok === false && /kota/.test(health.claude.text) && run.usage.haiku.input === 100;
{
  const previous = run.id; calls.length = 0;
  await new Promise(done => setTimeout(done, 1100));
  socket.send(JSON.stringify({ type: 'startRun', mode: 'auto', task: 'kota dene', agent: 'codex', kind: 'soru' }));
  await until(r => r.id !== previous && r.phase === 'bitti');
}
const handed = fell && calls.join(' ') === 'codex:yaz' && health.codex.ok === true && run.usage.codex.output === 10 && !run.usage.haiku;
const step = readStep('⚙ Read README.md'), command = readStep('$ npm test');
const tidy = readStep('$ "C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command "node --test"').detail === 'node --test' &&
  readStep('⚙ Read ' + join(root, 'src.js'), root).detail === 'src.js';
const counted = tidy && step.verb === 'Okudu' && command.verb === 'Komut' && readStep('› metin') === null &&
  readUsage('claude', { type: 'result', usage: { input_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: 5, output_tokens: 7 } }).input === 10 &&
  readUsage('codex', { type: 'turn.completed', usage: { input_tokens: 20, cached_input_tokens: 5, output_tokens: 1 } }).input === 20;
console.log('HARCAMA VE DIGERINE VER ' + (handed && counted ? 'TAMAM' : 'HATA'));
// Commit: yalnız seçilen dosya girer; listede olmayan ve gizli dosya reddedilir.
writeFileSync(join(repo, 'secili.txt'), 'a\n'); writeFileSync(join(repo, '.env'), 'x\n');
const blocked = await commitFiles(repo, ['.env']).then(() => false, () => true) && await commitFiles(repo, ['yok.txt']).then(() => false, () => true);
await commitFiles(repo, ['secili.txt']);
const left = git('status', '--porcelain');
const committed = blocked && git('show', '--name-only', '--format=', 'HEAD').trim() === 'secili.txt' && left.includes('taze.txt') && left.includes('.env');
rmSync(join(repo, '.env')); rmSync(join(repo, 'taze.txt'));
console.log('SECILENI COMMIT ' + (committed ? 'TAMAM' : 'HATA'));
// Görselli mesaj Haiku’ya uğramadan Claude’a, dosya yoluyla gider; görsel olmayan veri reddedilir.
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]).toString('base64');
const last = run.id;
triage = '{"tur":"sohbet","yanit":"x"}'; calls.length = 0;
await new Promise(done => setTimeout(done, 1100));
socket.send(JSON.stringify({ type: 'startRun', task: 'soru var', mode: 'auto', files: [{ name: 'a.png', data: png }, { name: '../../x?.txt', data: Buffer.from('not').toString('base64') }], folders: [repo] }));
await until(r => r.id !== last && r.phase === 'bitti' && !r.merging);
const pictured = calls.join(' ') === 'claude:tek' && seen.agent === 'claude' && !seen.light && seen.exists && seen.named &&
  seen.folders.includes(repo) && /2-x_\.txt/.test(seen.prompt) && seen.prompt.includes('Yalnız oku');
let rejected = false;
try { readAttachments(Array(5).fill({ name: 'a', data: '' })); } catch { rejected = true; }
console.log('EKLER ' + (pictured && rejected ? 'TAMAM' : 'HATA'));
socket.close(); panel.close();

// Sohbet devamı: ikinci mesaj aynı sohbete eklenir, önceki konuşma Haiku’ya gider, yeniden açılışta geçmiş gelir.
const remember = join(root, 'hafiza', 'klasorler.json');
const prompts = [];
const talker = async (agent, { prompt }) => { prompts.push(prompt); return '{"tur":"sohbet","yanit":"cevap ' + prompts.length + '"}'; };
const open = async () => {
  const app = await startPanel({ port: 0, folder: repo, runner: talker, home: join(root, 'h2'), remember });
  const link = new WebSocket('ws://' + app.host, { origin: 'http://' + app.host });
  const got = { history: null, run: null };
  link.on('message', raw => { const message = JSON.parse(raw); if (message.type === 'history') got.history = message.conversations; if (message.type === 'run') got.run = message.run; });
  await new Promise(done => link.once('open', done));
  link.send(JSON.stringify({ type: 'open', token: app.token, agent: 'control' }));
  const wait = async test => { for (let n = 0; n < 200; n++) { if (test()) return; await new Promise(done => setTimeout(done, 50)); } throw new Error('sohbet zaman aşımı'); };
  await wait(() => got.history);
  return { app, link, got, wait, say: async (task, conversation) => {
    await new Promise(done => setTimeout(done, 1100));
    const previous = got.run?.id;
    link.send(JSON.stringify({ type: 'startRun', mode: 'auto', task, conversation }));
    await wait(() => got.run && got.run.id !== previous && got.run.phase === 'bitti');
    return got.run;
  } };
};
let session = await open();
const one = await session.say('selam');
const two = await session.say('devam et', one.conversation);
session.link.close(); session.app.close();
session = await open();
const stored = session.got.history;
const remembered = two.conversation === one.conversation && !prompts[0].includes('ÖNCEKİ') && prompts[1].includes('Kullanıcı: selam') && prompts[1].includes('cevap 1') &&
  stored.length === 1 && stored[0].turns.length === 2;
// Özetle devam: yeni sohbet yalnız özetle açılır, eskisi durur; sonraki mesaj özeti bağlam alır.
session.link.send(JSON.stringify({ type: 'continueConversation', id: one.conversation }));
await session.wait(() => session.got.history.length === 2);
const fork = session.got.history[0];
const summaryAsked = prompts.at(-1).includes('<<<KONUŞMA') && prompts.at(-1).includes('Kullanıcı: selam');
const next = await session.say('sürdür', fork.id);
const forked = summaryAsked && fork.title.startsWith('Devam: ') && fork.turns[0].log[0].author === 'Özet' && next.conversation === fork.id &&
  prompts.at(-1).includes('Özet: ') && !prompts.at(-1).includes('Kullanıcı: selam');
console.log('OZETLE DEVAM ' + (forked ? 'TAMAM' : 'HATA'));
session.link.send(JSON.stringify({ type: 'deleteConversation', id: fork.id }));
await session.wait(() => session.got.history.length === 1);
// Silinen sohbet geri getirilebilir.
session.link.send(JSON.stringify({ type: 'deleteConversation', id: one.conversation }));
await session.wait(() => session.got.history.length === 0);
session.link.send(JSON.stringify({ type: 'restoreConversation', id: one.conversation }));
await session.wait(() => session.got.history.length === 1);
const restored = session.got.history[0].id === one.conversation && session.got.history[0].turns.length === 2;
console.log('SILMEYI GERI AL ' + (restored ? 'TAMAM' : 'HATA'));
session.link.send(JSON.stringify({ type: 'deleteConversation', id: one.conversation }));
await session.wait(() => session.got.history.length === 0);
console.log('GECMIS ' + (remembered ? 'TAMAM' : 'HATA'));
session.link.close(); session.app.close();
rmSync(root, { recursive: true, force: true });
const picked = models.includes('tek claude sonnet') && models.includes('ekip claude -') && models.every(entry => entry.endsWith('sonnet') === entry.startsWith('tek claude'));
console.log('MODEL SECIMI ' + (picked ? 'TAMAM' : 'HATA'));
setTimeout(() => process.exit(overridden && restored && picked && handed && counted && committed && forked && asked && remembered && all && chat && small && question && undone && pictured && rejected ? 0 : 1), 500);
