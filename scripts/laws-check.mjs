// «Проверить законы»: which laws changed on the forum since our snapshots, and their new texts — in a few minutes,
// instead of opening every thread by hand.
//
//   npm run laws:check        then open http://127.0.0.1:8788/check and follow it
//
// The forum lets a person's browser in and not a server, so the reading is done in the browser
// (scripts/laws-check-page.js): this helper gives it the list of threads with the checksums of our texts, and
// takes back the texts that differ. It writes them to data/<server>/sources/<doc>.txt, with the date of the edit
// and of the snapshot in the .meta.json beside, and stops. Then, as always: npm run import.
// The rules of the whole project are kept once, in data/_shared/sources — it is walked as one more «server».
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const PORT = 8788;
const BASE = `http://127.0.0.1:${PORT}`;
const FORUM = 'https://forum.russia.online/';
const SERVERS = ['tverskoi', 'arbatskiy', 'kutuzovskiy'];
/** Snapshot folders to walk: the servers' own and the one shared by the whole project. */
const DIRS = [...SERVERS, '_shared'];

const fnv = (text) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'n' + h;
};

const sourceDir = (server) => join(root, 'data', server, 'sources');

/** A text's lines as the page compares them: trimmed, no empty ones. */
const linesOf = (text) => text.split('\n').map((line) => line.trim()).filter((line) => line.length > 3);
/** At most this many lines of our text go to the page: enough to tell its post from a draft or a «было / стало». */
const SAMPLE = 300;

/**
 * Documents a person has looked at on the forum and found rewritten as a whole — a new edition, a thread laid out
 * anew — so that hardly a line of ours is left: their text is taken all the same, the author's post (or posts) as
 * the forum shows them. `npm run laws:check -- --accept tverskoi/fz12,arbatskiy/ch-fsb`
 */
const ACCEPT = new Set((process.argv[process.argv.indexOf('--accept') + 1] ?? '').split(',').filter((d) => process.argv.includes('--accept') && /^[a-z_]+\/[a-z0-9-]+$/.test(d)));

/** Every document we keep a snapshot of: its thread and the checksum of our text. */
function snapshots() {
  const docs = [];
  for (const server of DIRS) {
    for (const file of readdirSync(sourceDir(server)).filter((f) => f.endsWith('.meta.json'))) {
      const meta = JSON.parse(readFileSync(join(sourceDir(server), file), 'utf8'));
      if (!meta.thread) continue;
      const text = readFileSync(join(sourceDir(server), `${meta.id}.txt`), 'utf8').replace(/\r\n/g, '\n');
      const lines = linesOf(text);
      const step = Math.max(1, Math.floor(lines.length / SAMPLE));
      const sample = lines.filter((_, i) => i % step === 0).slice(0, SAMPLE).map(fnv);
      const accept = ACCEPT.has(`${server}/${meta.id}`);
      docs.push({ server, doc: meta.id, title: meta.title, thread: meta.thread, fnv: fnv(text), sample, ...(accept ? { accept } : {}) });
    }
  }
  return docs;
}

/** A forum time («2026-09-26T16:01:28+0700») as the snapshots keep it, by Moscow: «2026-09-26T12:01:28+03:00». */
function moscow(time) {
  const ms = Date.parse(String(time).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return Number.isNaN(ms) ? null : `${new Date(ms + 3 * 3600_000).toISOString().slice(0, 19)}+03:00`;
}

const now = () => `${new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 19)}+03:00`;
const today = () => now().slice(0, 10);
/** A text as read, not as laid out: zero-width spaces and runs of spaces and empty lines make no change to a law. */
const words = (text) => text.replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim();

/** The new text of a document, and its dates in the meta — changed in place, the rest of the file as it was. */
function save({ server, doc, text, edited, fnv: checksum }) {
  if (!DIRS.includes(server) || !/^[a-z0-9-]+$/.test(doc) || typeof text !== 'string' || !text.trim()) throw new Error(`bad document ${server}/${doc}`);
  if (checksum !== fnv(text)) throw new Error('Контрольная сумма текста не совпала');
  const dir = sourceDir(server);
  const metaFile = join(dir, `${doc}.meta.json`);
  // Only a document we already keep is rewritten: nothing new is made from what a page sent.
  if (!existsSync(metaFile)) throw new Error(`no such document ${server}/${doc}`);
  const changed = words(readFileSync(join(dir, `${doc}.txt`), 'utf8')) !== words(text);
  writeFileSync(join(dir, `${doc}.txt`), text);
  let meta = readFileSync(metaFile, 'utf8');
  let when = edited ? moscow(edited) : null;
  // The forum does not always date an edit (one by its staff, a law moved to a new thread): words changed with no
  // later date are dated by the check that found them — so «Что изменилось» tells of them, not only the parser.
  const before = Date.parse(JSON.parse(meta).lastEdited ?? '');
  if (changed && (!when || !(Date.parse(when) > before))) when = now();
  if (when) meta = meta.replace(/("lastEdited":\s*")[^"]*(")/, `$1${when}$2`);
  meta = meta.replace(/("snapshotAt":\s*")[^"]*(")/, `$1${today()}$2`);
  writeFileSync(metaFile, meta);
}

const page = (title, body) =>
  `<!doctype html><html lang="ru"><meta charset="utf-8"><title>${title}</title><style>
  body{font:15px/1.5 system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 16px;background:#111215;color:#eee}
  a.bm{display:inline-block;padding:10px 16px;border-radius:10px;background:#f0a2a2;color:#111;font-weight:700;text-decoration:none}
  button{padding:10px 16px;border-radius:10px;border:0;background:#8fb3ff;color:#111;font-weight:700;cursor:pointer;font:inherit}
  li{margin:4px 0} code{background:#222;padding:1px 5px;border-radius:5px} .bad{color:#f6a}</style><body>${body}</body></html>`;


createServer((request, response) => {
  const url = new URL(request.url ?? '/', BASE);
  const html = (body) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);

  if (request.method === 'GET' && url.pathname === '/recover') {
    const candidates = JSON.parse(readFileSync(join(root, 'docs/FORUM_REPLACEMENTS_2026-11-24.json'), 'utf8')).filter((candidate) => candidate.capturePending !== false);
    const docs = candidates.map((candidate) => ({ ...snapshots().find((doc) => doc.server === candidate.server && doc.doc === candidate.doc), thread: candidate.thread }));
    if (!docs.length) return html(page('Сбор обработан', '<h1>Результаты сбора обработаны</h1><p>Для повторной сверки сохранённой базы откройте <a href="/check">проверку законов</a>.</p>'));
    const job = { kind: 'laws-check', back: `${BASE}/result`, docs, capture: true, outputFile: 'laws-review-remaining.json', indexPages: [
      'https://forum.russia.online/forums/pravitel-stvo.1544/',
      'https://forum.russia.online/forums/fsb.1525/',
      'https://forum.russia.online/forums/mvd.1597/',
      'https://forum.russia.online/forums/vesti-moskvy.1600/',
    ] };
    const code = readFileSync(join(import.meta.dirname, 'laws-check-page.js'), 'utf8').replace('/* LAWS_CHECK_JOB */ null', JSON.stringify(job));
    return html(page('Проверить новые темы', `<h1>Проверить новые темы</h1><p>Остались${docs.length}темы для чтения, включая указатель ФСБ. Перетащите кнопку на панель закладок:</p><a class="bm" href="javascript:${encodeURIComponent(code)}">Прочитать оставшиеся темы · ${docs.length}</a><p>На форуме нажмите новую закладку. Скачанный laws-review-remaining.json передайте для проверки текстов. База не изменяется. Дополнительно читаются указатели4разделов для поиска остальных тем.</p>`));
  }

  if (request.method === 'GET' && url.pathname === '/discover') {
    const bookmark = 'javascript:' + encodeURIComponent(readFileSync(join(import.meta.dirname, 'laws-discover-page.js'), 'utf8'));
    return html(page('Найти перенесённые уставы', `<h1>Найти перенесённые уставы</h1><p>Перетащите кнопку на панель закладок Chrome:</p><a class="bm" href="${bookmark}">Найти перенесённые уставы</a><p>Затем откройте форум и нажмите новую закладку. Она прочитает указатели разделов организаций всех трёх серверов и скачает laws-discovery.json со ссылками. Тексты базы не изменяются.</p>`));
  }

  if (request.method === 'GET' && url.pathname === '/check') {
    const docs = snapshots();
    const job = JSON.stringify({ kind: 'laws-check', back: `${BASE}/result`, docs });
    const code = readFileSync(join(import.meta.dirname, 'laws-check-page.js'), 'utf8').replace('/* LAWS_CHECK_JOB */ null', job);
    const bookmark = 'javascript:' + encodeURIComponent(code);
    return html(
      page(
        'Проверить законы',
        `<h1>Проверить законы на форуме</h1>
        <p>Документов: <b>${docs.length}</b>, тем на форуме: <b>${new Set(docs.map((d) => d.thread)).size}</b>.</p>
        <ol>
          <li>Перетащите эту новую кнопку на панель закладок Chrome: <a class="bm" href="${bookmark}">Проверить все законы · 24.11</a></li>
          <li>Откройте <a href="${FORUM}" target="_blank" rel="noopener">форум в новой вкладке</a>.</li>
          <li>На форуме нажмите новую закладку «Проверить все законы · 24.11». Дождитесь скачивания <code>laws-result.json</code>. Консоль не нужна.</li>
          <li>Вернитесь сюда и выберите результат: <input id="result" type="file" accept=".json,application/json"></li>
        </ol>
        <details><summary>Скрипт для ручной проверки</summary><button id="copy">Скопировать скрипт проверки</button> <span id="copied"></span></details>
        <p>Скрипт читает публичные темы форума и скачивает итог. Данные сохраняются в репозитории только после выбора файла здесь. Старые закладки могут не работать: Chrome очищает window.name при смене сайта.</p>
        <pre id="out"></pre>
        <script>
        const code = ${JSON.stringify(code).replace(/</g, '\\u003c')};
        document.getElementById('copy').onclick = async () => {
          try { await navigator.clipboard.writeText(code); document.getElementById('copied').textContent = 'Скопировано'; }
          catch { document.getElementById('out').textContent = 'Не удалось скопировать. Разрешите копирование для локальной страницы и повторите.'; }
        };
        document.getElementById('result').onchange = async (event) => {
          const file = event.target.files[0]; if (!file) return;
          const out = document.getElementById('out'); out.textContent = 'Сохраняю…';
          try { const response = await fetch('/save', { method: 'POST', body: await file.text() }); out.innerHTML = await response.text(); }
          catch { out.textContent = 'Не удалось сохранить. Проверьте, что npm run laws:check ещё работает.'; }
        };
        </script>`,
      ),
    );
  }

  if (request.method === 'GET' && url.pathname === '/result') {
    return html(
      page(
        'Итог проверки',
        `<h1>Итог проверки</h1><div id="out">Сохраняю…</div><script>
        (async () => {
          const out = document.getElementById('out');
          const text = window.name; window.name = '';
          if (!text) { out.textContent = 'Пусто: начните с ${BASE}/check'; return; }
          const r = await fetch('/save', { method: 'POST', body: text });
          out.innerHTML = await r.text();
        })();
        </script>`,
      ),
    );
  }

  if (request.method === 'POST' && url.pathname === '/save') {
    // The texts of the laws are written from what is sent here, and they go on to every player: only this
    // helper's own page may send them — not some other site open in the browser while the check runs.
    if (request.headers.origin !== BASE) return response.writeHead(403).end('Только со страницы проверки.');
    const parts = [];
    request.on('data', (chunk) => parts.push(chunk));
    request.on('end', () => {
      let result;
      try {
        result = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (result?.kind !== 'laws-result') throw new Error('not a result');
        result.changed = Array.isArray(result.changed) ? result.changed : [];
        result.failed = Array.isArray(result.failed) ? result.failed : [];
        result.unsure = Array.isArray(result.unsure) ? result.unsure : [];
      } catch {
        return response.writeHead(400).end('Это не итог проверки.');
      }
      const lines = [];
      for (const doc of result.changed) {
        try {
          save(doc);
        } catch (error) {
          result.failed = [...result.failed, { server: String(doc?.server), doc: String(doc?.doc), error: String(error.message ?? error) }];
          continue;
        }
        lines.push(`${doc.server} · ${doc.doc}${doc.kept !== undefined ? ` (прежних строк ${doc.kept}%)` : ""}`);
      }
      const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
      console.log(`\nПроверено тем: ${result.checked}. Изменилось документов: ${lines.length}.`);
      for (const line of lines) console.log(`  изменён: ${line}`);
      for (const f of result.failed) console.log(`  не прочитан: ${f.server} · ${f.doc} — ${f.error}`);
      for (const u of result.unsure ?? []) console.log(`  проверить вручную: ${u.server} · ${u.doc} — ${u.why}`);
      const incomplete = result.failed.length > 0 || result.unsure.length > 0;
      if (incomplete) console.log('\nСверка неполная. Проверьте отмеченные темы вручную.');
      else if (!lines.length) console.log('\nВсе проверенные документы совпадают с форумом.');
      if (lines.length) console.log('\nДальше: npm run import, затем npm run charters:check.');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(
        `<p>Проверено тем: <b>${result.checked}</b>. Изменилось документов: <b>${lines.length}</b>.</p>` +
          (lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p>Тексты сохранены. Дальше: <code>npm run import</code>, затем <code>npm run charters:check</code>.</p>` : incomplete ? '<p>Сверка неполная. Проверьте отмеченные темы вручную.</p>' : '<p>Все проверенные документы совпадают с форумом.</p>') +
          ((result.unsure ?? []).length ? `<p class="bad">Не сохранены — тема сильно изменилась или в ней несколько похожих сообщений; откройте и проверьте вручную:</p><ul>${result.unsure.map((u) => `<li class="bad">${esc(`${u.server} · ${u.doc} — ${u.why}`)}</li>`).join('')}</ul>` : '') +
          (result.failed.length ? `<p class="bad">Не прочитаны (проверьте вручную):</p><ul>${result.failed.map((f) => `<li class="bad">${esc(`${f.server} · ${f.doc} — ${f.error}`)}</li>`).join('')}</ul>` : '') +
          '<p>Окно можно закрыть.</p>',
      );
      setTimeout(() => process.exit(incomplete ? 1 : 0), 500);
    });
    return;
  }

  response.writeHead(302, { Location: '/check' }).end();
}).listen(PORT, '127.0.0.1', () => console.log(`Откройте ${BASE}/check — там пошагово.`));
