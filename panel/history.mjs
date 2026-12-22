// Sohbet geçmişi: yalnız bu bilgisayarda, tek JSON dosyasında. Ekler ve diff’ler kaydedilmez.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const MAX_CONVERSATIONS = 50;
const MAX_ENTRY = 8000;
const CONTEXT_LIMIT = 8000;

export class History {
  constructor(file) {
    this.file = file;
    this.list = [];
    if (!file) return;
    try {
      this.list = JSON.parse(readFileSync(file, 'utf8')).filter(item => typeof item?.id === 'string' && Array.isArray(item.turns));
    } catch (error) {
      // Bozuk dosyanın üzerine yazılmaz; kenara alınır.
      if (error.code !== 'ENOENT') try { renameSync(file, file + '.bozuk'); } catch { /* okunamıyorsa dokunma */ this.file = null; }
    }
  }

  find(id) { return this.list.find(item => item.id === id); }

  record(run) {
    let item = this.find(run.conversation);
    if (!item) item = { id: run.conversation, title: run.task.split('\n')[0].replace(/[*`]/g, '').slice(0, 60), turns: [] };
    item.folder = run.folder;
    let turn = item.turns.find(entry => entry.id === run.id);
    if (!turn) item.turns.push(turn = { id: run.id });
    turn.log = run.log.map(({ author, text, kind }) => ({ author, text: String(text).slice(0, MAX_ENTRY), kind }));
    turn.usage = run.usage;
    turn.steps = run.steps;
    this.list = [item, ...this.list.filter(other => other !== item)].slice(0, MAX_CONVERSATIONS);
    this.save();
  }

  remove(id) {
    const index = this.list.findIndex(item => item.id === id);
    if (index < 0) return null;
    const [item] = this.list.splice(index, 1);
    this.save();
    return { item, index };
  }

  restore({ item, index }) {
    if (this.find(item.id)) return;
    this.list.splice(Math.min(index, this.list.length), 0, item);
    this.list = this.list.slice(0, MAX_CONVERSATIONS);
    this.save();
  }

  // Ajanlara verilecek önceki konuşma: en yeni satırlar, sınır kadar.
  context(id, limit = CONTEXT_LIMIT) {
    const lines = (this.find(id)?.turns || []).flatMap(turn => turn.log)
      .map(entry => (entry.kind === 'user' ? 'Kullanıcı' : entry.author) + ': ' + entry.text);
    return lines.join('\n').slice(-limit);
  }

  // Uzun sohbetin devamı: yalnız özetle başlayan yeni bir sohbet açar.
  branch(source, summary) {
    const stamp = Date.now().toString(36);
    const item = { id: 'devam-' + stamp, title: 'Devam: ' + source.title.replace(/^Devam: /, ''), folder: source.folder,
      turns: [{ id: 'ozet-' + stamp, log: [{ author: 'Özet', text: summary.slice(0, MAX_ENTRY), kind: 'agent' }] }] };
    this.list = [item, ...this.list].slice(0, MAX_CONVERSATIONS);
    this.save();
    return item.id;
  }

  save() {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file + '.yeni', JSON.stringify(this.list));
      renameSync(this.file + '.yeni', this.file);
    } catch { /* geçmiş yazılamazsa iş sürer */ }
  }
}
