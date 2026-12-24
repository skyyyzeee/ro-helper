// A single catalog-first audit. Uploading a receipt never edits the source snapshots.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createJob, browserCode, validateResult, applyResult } from './lib/forum-job.mjs';

const root = join(import.meta.dirname, '..');
const base = 'http://127.0.0.1:8788';
const cacheDir = join(root, '.cache', 'forum-audit');
mkdirSync(cacheDir, { recursive: true });
const reviewAt = process.argv.indexOf('--review-file');
if (reviewAt >= 0) {
  const result = JSON.parse(readFileSync(process.argv[reviewAt + 1], 'utf8'));
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(result.runId)) throw new Error('Нет номера задания');
  const saved = JSON.parse(readFileSync(join(cacheDir, result.runId + '.job.json'), 'utf8'));
  const verified = await validateResult(saved, result);
  console.log(JSON.stringify({
    complete: verified.complete, checked: verified.checks.length,
    changed: [...verified.updates.keys()],
    issues: verified.checks.filter(row => !['changed', 'unchanged'].includes(row.status)),
    candidates: result.candidates, catalogIssues: result.catalogIssues,
  }, null, 2));
  process.exitCode = verified.complete ? 0 : 1;
  process.exit();
}
let cache;
try { cache = JSON.parse(readFileSync(join(cacheDir, 'latest.json'), 'utf8')); } catch { /* A missing cache is normal. */ }
const job = await createJob(root, cache);
job.knownThreads = Object.fromEntries(job.catalogs.map(catalog => [catalog.url, job.sources.filter(source => source.catalog === catalog.url).map(source => source.thread)]));
const captureAt = process.argv.indexOf('--capture');
if (captureAt >= 0) {
  const report = JSON.parse(readFileSync(process.argv[captureAt + 1], 'utf8'));
  const registered = job.sources;
  job.sources = report.candidates.map(candidate => {
    const owner = registered.find(source => source.catalog === candidate.catalog);
    if (!owner || !Number.isSafeInteger(candidate.thread)) throw new Error('Неизвестный раздел кандидата');
    return { server: owner.server, doc: 'candidate-' + candidate.thread, title: candidate.title, thread: candidate.thread, catalog: candidate.catalog, hash: '', capture: true };
  });
  job.catalogs = job.catalogs.filter(catalog => job.sources.some(source => source.catalog === catalog.url));
  delete job.cache;
}
const onlyAt = process.argv.indexOf('--only');
if (onlyAt >= 0) {
  const selected = (process.argv[onlyAt + 1] ?? '').split(',');
  const registered = new Set(job.sources.map(source => source.server + '/' + source.doc));
  if (!selected.length || selected.some(key => !registered.has(key))) throw new Error('После --only укажите server/doc через запятую.');
  job.sources = job.sources.filter(source => selected.includes(source.server + '/' + source.doc));
  job.catalogs = job.catalogs.filter(catalog => job.sources.some(source => source.catalog === catalog.url));
}
writeFileSync(join(cacheDir, job.runId + '.job.json'), JSON.stringify(job));
const code = browserCode();
const launch = 'https://forum.russia.online/#ro-helper-audit=' + encodeURIComponent(JSON.stringify(job));
let receipt;
let busy = false;
const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const labels = { unchanged: 'Совпадает', changed: 'Изменилось', 'not-listed': 'Нет в действующем разделе', 'catalog-unavailable': 'Раздел не проверен', 'selection-required': 'Нужен выбор сообщений', unavailable: 'Не удалось прочитать' };
const page = body => '<!doctype html><html lang="ru"><meta charset="utf-8"><title>Проверка источников</title><style>body{font:15px/1.5 system-ui;max-width:960px;margin:40px auto;padding:0 20px;background:#111215;color:#eee}a{color:#aac9ff}button,.bm{display:inline-block;padding:10px 16px;border:0;border-radius:6px;background:#aac9ff;color:#111;cursor:pointer}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:8px;border-bottom:1px solid #444}pre{white-space:pre-wrap}details{margin:16px 0}</style><body>' + body + '</body></html>';
const script = value => JSON.stringify(value).replace(/</g, '\\u003c');
const readBody = async request => {
  const chunks = []; let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > 32 * 1024 * 1024) throw new Error('Файл превышает 32 МБ'); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};
const instructions = `
      <h1>Проверка законов, правил и уставов</h1>
      <p>${job.sources.length} документов; ${job.catalogs.length} действующих разделов. Общие правила читаются один раз для всех серверов.</p>
      <ol><li>Перетащите ссылку на панель закладок, если такой версии ещё нет: <a class="bm" href="javascript:${encodeURIComponent(code)}">Проверить источники · ${esc(job.collectorRevision)}</a>. Обновлять её нужно только при изменении проверяющего скрипта.</li>
      <li>Нажмите <a href="${esc(launch)}" target="_blank" rel="noopener">Перейти на форум для этой проверки</a>, затем закладку «Проверить источники · ${esc(job.collectorRevision)}». Повторное нажатие не запускает второй обход.</li>
`;
if (process.argv.includes('--file')) {
  const path = join(cacheDir, job.runId + '.html');
  writeFileSync(path, page(instructions + '<li>Сохраните laws-result.json и выполните <code>npm run laws:check -- --review-file путь-к-файлу</code>. Номер задания ' + esc(job.runId) + '.</li></ol>'));
  console.log(path);
  process.exit(0);
}
createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', base);
  const send = (body, status = 200) => response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(page(body));
  if (request.headers.host !== new URL(base).host) return send('Недопустимый адрес.', 403);
  try {
    if (request.method === 'GET' && url.pathname === '/check') return send(`
${instructions}      <li>Выберите скачанный <code>laws-result.json</code>: <input id="file" type="file" accept=".json"></li></ol>
      <p>Загрузка результата открывает отчёт. Исходники сохраняются только после выбора подтверждённых документов.</p>
      <pre id="error"></pre><script>document.getElementById('file').onchange=async event=>{try{const file=event.target.files[0];if(!file)return;const response=await fetch('/review',{method:'POST',body:await file.text()});if(!response.ok)throw new Error(await response.text());location.href='/review';}catch(error){document.getElementById('error').textContent=error.message;}};</script>`);
    if (request.method === 'POST') {
      if (request.headers.origin !== base) return send('Только со страницы проверки.', 403);
      if (busy) return send('Предыдущая операция ещё выполняется.', 409);
      busy = true;
      try {
        const body = await readBody(request);
        if (url.pathname === '/review') {
          await validateResult(job, body);
          receipt = body;
          writeFileSync(join(cacheDir, job.runId + '.json'), JSON.stringify(body));
          // Cache is merely a request optimization, never a claim that the source is current.
          if (body.cache) writeFileSync(join(cacheDir, 'latest.json'), JSON.stringify(body.cache));
          return send('Отчёт принят. Исходники не изменены.');
        }
        if (url.pathname === '/apply') {
          if (!receipt || body.runId !== job.runId) throw new Error('Сначала загрузите результат текущей проверки.');
          const verified = await validateResult(job, receipt);
          if (!Array.isArray(body.keys) || body.keys.some(key => !verified.checks.some(row => row.key === key && row.status === 'changed' && !row.watchOnly))) throw new Error('Выберите только проверенные новые редакции нормативных документов.');
          const keys = [...new Set([...verified.checks.filter(row => row.status === 'unchanged' && !row.watchOnly).map(row => row.key), ...body.keys])];
          const count = await applyResult(root, job, receipt, keys);
          console.log(`Подтверждено документов: ${count}. Далее: npm run import и npm run charters:check.`);
          return send(`<p>Подтверждено документов: ${count}.</p><p>Далее: <code>npm run import</code> и <code>npm run charters:check</code>. Ошибки и новые темы остаются в отчёте; они не считаются исправленными.</p>`);
        }
      } finally { busy = false; }
    }
    if (request.method === 'GET' && url.pathname === '/review') {
      if (!receipt) return send('<p>Сначала <a href="/check">загрузите результат проверки</a>.</p>');
      const verified = await validateResult(job, receipt);
      return send(`<h1>${verified.complete ? 'Все сохранённые источники прочитаны' : 'Сверка неполная'}</h1>
      <p>Изменений: ${receipt.updates.length}. Новых тем для разбора: ${receipt.candidates.length}. Ошибок разделов: ${receipt.catalogIssues.length}.</p>
      <table><thead><tr><th>Принять новую редакцию</th><th>Источник</th><th>Результат</th></tr></thead><tbody>${receipt.checks.map(row => `<tr><td>${row.status === 'changed' && !row.watchOnly ? `<input type="checkbox" name="source" value="${esc(row.key)}">` : '—'}</td><td><a href="https://forum.russia.online/threads/${row.thread}/" target="_blank" rel="noopener">${esc(row.key)}</a></td><td>${esc(labels[row.status])}${row.watchOnly ? ' · наблюдение: ' + esc(row.reason) : ''}${row.error ? ': ' + esc(row.error) : ''}</td></tr>${row.status === 'changed' ? `<tr><td colspan="3"><details><summary>Новая редакция · сообщения ${row.postIds.join(', ')}</summary><pre>${esc(verified.updates.get(row.key).text)}</pre></details></td></tr>` : ''}`).join('')}</tbody></table>
      <details><summary>Новые темы и ошибки разделов</summary><pre>${esc(JSON.stringify({ candidates: receipt.candidates, errors: receipt.catalogIssues }, null, 2))}</pre></details>
      <p>Совпавшие тексты не заменяются; для них сохраняется отметка сверки. Галочки ниже нужны только для принятия новых редакций после чтения.</p><button id="apply">Применить выбранные редакции и сохранить сверку</button><div id="out"></div><script>document.getElementById('apply').onclick=async()=>{const button=document.getElementById('apply');button.disabled=true;try{const response=await fetch('/apply',{method:'POST',body:JSON.stringify({runId:${script(job.runId)},keys:[...document.querySelectorAll('input[name=source]:checked')].map(input=>input.value)})});document.getElementById('out').innerHTML=await response.text();}finally{button.disabled=false;}};</script>`);
    }
    if (request.method === 'GET' && ['/', '/discover', '/recover', '/result'].includes(url.pathname)) { response.writeHead(302, { Location: '/check' }).end(); return; }
    return send('Страница не найдена.', 404);
  } catch (error) { send('<p>' + esc(error.message ?? error) + '</p>', 400); }
}).listen(8788, '127.0.0.1', () => console.log(`Откройте ${base}/check — единая проверка ${job.sources.length} источников.`));
