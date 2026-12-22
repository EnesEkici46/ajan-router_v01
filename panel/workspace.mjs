import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const LIMIT = 200;

export function checkFolder(path) {
  if (typeof path !== 'string' || !isAbsolute(path.trim())) throw new Error('Tam bir klasör yolu yaz.');
  const folder = resolve(path.trim());
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Klasör bulunamadı: ' + folder);
  return folder;
}

async function git(folder, ...parameters) {
  // Salt okuma: depo ayarındaki harici diff/izleyici programları çalıştırılmaz.
  const { stdout } = await run('git', ['-C', folder, '--no-optional-locks', '-c', 'core.fsmonitor=false', ...parameters],
    { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

export async function gitStatus(folder) {
  try {
    await git(folder, 'rev-parse', '--show-toplevel');
  } catch (error) {
    return { repo: false, reason: error.code === 'ENOENT' ? 'Git bulunamadı.' : 'Bu klasör bir Git deposu değil.' };
  }
  const [branch, status, numbers] = await Promise.all([
    git(folder, 'branch', '--show-current'),
    git(folder, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'),
    git(folder, 'diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', 'HEAD')
      .catch(() => ''), // henüz commit yok
  ]);
  const counts = new Map();
  let added = 0, removed = 0;
  for (const line of numbers.split('\0').filter(Boolean)) {
    const [plus, minus, ...path] = line.split('\t');
    counts.set(path.join('\t'), { plus: Number(plus) || 0, minus: Number(minus) || 0 });
    added += Number(plus) || 0;
    removed += Number(minus) || 0;
  }
  const changes = status.split('\0').filter(Boolean).map(line => ({ code: line.slice(0, 2), path: line.slice(3) }));
  return {
    repo: true, branch: branch.trim() || '(dal yok)', added, removed, total: changes.length,
    files: changes.slice(0, LIMIT).map(({ code, path }) => ({ path, untracked: code === '??', ...counts.get(path) })),
  };
}

const SECRET = /(^|\/)(\.env(\.[^/]*)?|[^/]*\.(pem|key|pfx|p12)|id_rsa|id_ed25519|credentials(\.json)?|settings\.local\.json)$/i;

// Panelden seçilen dosyaları kullanıcının kendi Git kimliğiyle commit eder; seçilmeyenlere dokunmaz.
export async function commitFiles(folder, paths) {
  const top = (await git(folder, 'rev-parse', '--show-toplevel')).trim();
  const changed = new Set((await git(top, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'))
    .split('\0').filter(Boolean).map(line => line.slice(3)));
  if (!Array.isArray(paths) || !paths.length || paths.some(path => !changed.has(path))) throw new Error('Commit edilecek dosyalar değişmiş; listeyi yeniden kontrol et.');
  const secret = paths.find(path => SECRET.test(path));
  if (secret) throw new Error('Gizli bilgi içerebilecek dosya panelden commit edilmez: ' + secret);
  const write = (...parameters) => run('git', ['-C', top, '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...parameters], { windowsHide: true, timeout: 60000 });
  await write('add', '-A', '--', ...paths);
  await write('commit', '-q', '-m', 'Ajan Router: kaydedilmemiş değişiklikler (' + paths.length + ' dosya)', '--', ...paths);
}

// Windows'un modern klasör seçicisi (Gezgin görünümü, adres çubuğu, arama); verilen klasörden açılır.
const PICKER = fileURLToPath(new URL('./klasor-sec.ps1', import.meta.url));
export async function pickFolder(start = '', title = 'Klasör seç') {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', PICKER, '-Start', start, '-Title', title],
    { timeout: 300000, windowsHide: true, encoding: 'utf8' });
  return stdout.trim();
}
