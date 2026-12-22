import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startPanel } from './server.mjs';

// --app: AjanRouter.exe başlatır; adresi yazar, standart girdi kapanınca terminalleri kapatıp çıkar.
// --no-open: geliştirme için sabit 5321 portu. Hiçbiri yoksa Edge uygulama penceresi açılır.
const parameters = process.argv.slice(2);
const app = parameters.includes('--app');
const noOpen = parameters.includes('--no-open');
const folder = parameters.find(value => !value.startsWith('--'));
const panel = await startPanel({
  folder,
  remember: join(process.env.LOCALAPPDATA || '.', 'AjanRouter', 'klasorler.json'),
  port: noOpen ? 5321 : 0,
  onEmpty: app || noOpen ? undefined : () => { panel.close(); setTimeout(() => process.exit(0), 1000); },
});

if (app) {
  console.log('Panel: ' + panel.url);
  process.stdin.resume();
  process.stdin.on('close', () => { panel.close(); setTimeout(() => process.exit(0), 1500); });
} else {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean).map(root => join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(existsSync);
  if (noOpen || !edge) console.log('Panel: ' + panel.url);
  else spawn(edge, ['--app=' + panel.url, '--window-size=1400,850'], { detached: true, stdio: 'ignore' }).unref();
  console.log('Klasör: ' + panel.folder);
}
