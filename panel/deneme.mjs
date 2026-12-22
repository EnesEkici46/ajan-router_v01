import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { WebSocket } from 'ws';
import { startPanel } from './server.mjs';

const panel = await startPanel({ port: 0 });
const connect = (agent, token, origin = 'http://' + panel.host) => new Promise(done => {
  const socket = new WebSocket('ws://' + panel.host, { origin });
  let output = '', ready = false;
  const finish = () => { socket.terminate(); done({ ready, output: stripVTControlCharacters(output) }); };
  socket.on('open', () => socket.send(JSON.stringify({ type: 'open', token, agent, cols: 90, rows: 30 })));
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (message.type === 'ready') ready = true;
    output += message.data || message.text || '';
  });
  socket.on('error', finish);
  socket.on('close', finish);
  setTimeout(() => { socket.close(); }, 10000);
});

const [claude, codex, badToken, badOrigin] = await Promise.all([
  connect('claude', panel.token), connect('codex', panel.token),
  connect('claude', 'yanlis'), connect('claude', panel.token, 'http://example.test'),
]);
for (const [name, result] of Object.entries({ claude, codex })) {
  console.log('== ' + name, 'acildi=' + result.ready, 'karakter=' + result.output.length);
  console.log(result.output.replace(/\s+/g, ' ').slice(0, 450));
}
console.log('yanlis anahtar reddedildi=' + !badToken.ready, 'yabanci kaynak reddedildi=' + !badOrigin.ready);
// Klasör ve Git: kendi ürettiğimiz geçici depo üzerinde.
const repo = mkdtempSync(join(tmpdir(), 'panel-deneme-'));
const git = (...parameters) => execFileSync('git', ['-C', repo, '-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', ...parameters], { stdio: 'pipe' });
git('init', '-q', '-b', 'ana');
writeFileSync(join(repo, 'a.txt'), 'bir\niki\n');
git('add', 'a.txt');
git('commit', '-q', '-m', 'ilk');
writeFileSync(join(repo, 'a.txt'), 'bir\nüç\ndört\n');
writeFileSync(join(repo, 'türkçe ad.txt'), 'x\n');

const control = new WebSocket('ws://' + panel.host, { origin: 'http://' + panel.host });
const waiting = [];
control.on('message', raw => { const answer = JSON.parse(raw); if (answer.type === 'status' || answer.type === 'error') waiting.shift()?.(answer); });
const reply = message => new Promise(done => { waiting.push(done); control.send(JSON.stringify(message)); });
await new Promise(done => control.once('open', done));
await reply({ type: 'open', token: panel.token, agent: 'control' });
const state = await reply({ type: 'setFolder', path: repo });
console.log('git', JSON.stringify(state.git));
const wrong = await reply({ type: 'setFolder', path: 'goreli/yol' });
console.log('gecersiz klasor:', wrong.type, wrong.text);
const gitOk = state.git.branch === 'ana' && state.git.added === 2 && state.git.removed === 1 &&
  state.git.files.some(file => file.untracked && file.path === 'türkçe ad.txt') && wrong.type === 'error' && panel.folder === state.folder;
console.log('klasor ve git dogru=' + gitOk);
control.close();
rmSync(repo, { recursive: true, force: true });

panel.close();
setTimeout(() => {
  console.log('acik kalan terminal=' + panel.running.size);
  process.exit(claude.ready && codex.ready && !badToken.ready && !badOrigin.ready && gitOk && !panel.running.size ? 0 : 1);
}, 4000);
