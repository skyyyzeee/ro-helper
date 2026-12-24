import { execFileSync } from 'node:child_process';
const { BEFORE, DISCORD_LAWS_WEBHOOK: hook } = process.env;
const preview = process.argv.includes('--preview');
if (!hook && !preview) throw Error('DISCORD_LAWS_WEBHOOK is not configured');
if (!/^[a-f0-9]{40}$/.test(BEFORE)) throw Error('Invalid base revision');
const read = (rev, id) => JSON.parse(execFileSync('git', ['show', rev + ':src/data/' + id + '.json'], { maxBuffer: 32e6 }));
const old = read(BEFORE, 'manifest').packs;
const current = read('HEAD', 'manifest').packs;
const lines = [];
for (const [id, label] of Object.entries({ tverskoi: 'Тверской', arbatskiy: 'Арбатский', kutuzovskiy: 'Кутузовский', presnenskiy: 'Пресненский' })) {
  const prior = old[id]?.version;
  const version = current[id]?.version;
  if (!version || prior === version) continue;
  const pack = read('HEAD', id);
  if (pack.version !== version) throw Error('Pack mismatch: ' + id);
  const titles = new Set();
  for (const change of pack.changes) {
    if (change.version === prior || (prior && Date.parse(change.version) <= Date.parse(prior))) break;
    for (const doc of change.documents) titles.add(doc.title || doc.short || doc.documentId);
  }
  if (!titles.size) continue;
  const summary = [...titles].slice(0, 3).map(t => t.replace(/[\r\n<@>*_`]/g, ' ').slice(0, 95)).join(', ');
  lines.push('**' + label + '** — ' + summary + (titles.size > 3 ? ' и ещё ' + (titles.size - 3) : ''));
}
if (!lines.length) { console.log('No new documents'); process.exit(0); }
const content = ['<@&1585635443334979648>', '## ⚖️ Обновления законов и уставов', ...lines, '', 'Откройте настройки Ассистента и проверьте обновления законов. Переустанавливать программу не нужно.'].join('\n');
if (preview) console.log(content);
else {
  const url = new URL(hook);
  if (url.origin !== 'https://discord.com' || !url.pathname.startsWith('/api/webhooks/')) throw Error('Invalid webhook');
  url.searchParams.set('wait', 'true');
  const res = await fetch(url, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, allowed_mentions: { parse: [], roles: ['1585635443334979648'] } }) });
  if (!res.ok) throw Error('Discord HTTP ' + res.status);
}
