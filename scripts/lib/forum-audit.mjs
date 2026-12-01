// Shared by the browser collector and its offline replay. No DOM nodes are mounted into the live forum.
export const AUDIT_REVISION = 'catalog-posts-5';
const normalized = text => text.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
export async function sourceHash(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized(text)));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'UL', 'OL']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'BUTTON', 'IFRAME', 'SVG', 'FORM', 'INPUT']);
function contentText(node) {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node.nodeType !== 1 && node.nodeType !== 11) return '';
  // Spoiler headings can name the normative section. Other controls are not law text.
  if (node.classList?.contains('bbCodeSpoiler-button')) return '\n' + node.textContent.trim().toLocaleUpperCase('ru') + '\n';
  if (SKIP.has(node.tagName)) return '';
  if (node.tagName === 'BR') return '\n';
  if (node.tagName === 'IMG') return /^[★☆]+$/.test(node.getAttribute('alt') ?? '') ? node.getAttribute('alt') : '';
  const body = [...node.childNodes].map(contentText).join('');
  if (node.tagName === 'TR') return '\n' + [...node.children].map(cell => contentText(cell).trim()).join('\t') + '\n';
  if (node.tagName === 'LI') {
    // Match the source snapshot contract (innerText): CSS list markers are not typed article numbers.
    // Never synthesize numbered points which the existing importer could mistake for legal provisions.
    return '\n' + body.trim() + '\n';
  }
  return BLOCK.has(node.tagName) ? '\n' + body + '\n' : body;
}
const snapshotText = node => contentText(node).split(/\r?\n/).map(line => line.replace(/[ \u00a0]+/g, ' ').trim()).filter(Boolean).join('\n') + '\n';
const parse = (html, document) => {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
};
const topicNumber = url => Number(/\/threads\/[^/]*?\.?(\d+)(?:\/|$)/.exec(new URL(url).pathname)?.[1]);
const excludedCatalog = title => /отмен[её]н|архив|проект.*обсужден|рассмотренн.*(?:жалоб|заявлен)/i.test(title);
const normativeTitle = title => /устав|регламент|положени|конституц|кодекс|закон|правил|редактирован/i.test(title) && !/проект.*редакц|обсуждени.*законопроект|^(?:проект|обсуждени)/i.test(title.trim());
const postNumber = node => Number(/(?:post[-_])(\d+)/.exec(node.getAttribute('data-content') ?? node.id)?.[1]);

/** Current catalogs establish authority; stable post identifiers establish which text is normative. */
export async function auditSources(job, env) {
  const { document, fetch, onProgress = () => {}, delay = () => new Promise(resolve => setTimeout(resolve, 200)) } = env;
  const origin = job.origin ?? 'https://forum.russia.online';
  if (origin !== 'https://forum.russia.online') throw new Error('Проверка разрешена только для форума проекта');
  const revision = AUDIT_REVISION;
  const previous = job.cache?.revision === revision ? job.cache : {};
  const cache = { revision, catalogs: {}, sources: {} };
  const stats = { requests: 0, notModified: 0, parsedPages: 0, postsRead: 0 };
  const checks = [], updates = [], candidates = [], catalogIssues = [];
  const inventories = new Map();
  const safe = value => {
    const url = new URL(value, origin);
    if (url.origin !== origin || !/^\/(?:forums|categories|threads)\//.test(url.pathname)) throw new Error('Недопустимый адрес источника');
    return url.href;
  };
  async function request(url, etag) {
    stats.requests++;
    const response = await fetch(url, { credentials: 'include', cache: 'no-cache', headers: etag ? { 'If-None-Match': etag } : {}, signal: AbortSignal.timeout(20000) });
    if (response.url && new URL(response.url).origin !== origin) throw new Error('Форум перенаправил запрос на другой сайт');
    if (response.status === 304) { stats.notModified++; return { unchanged: true, etag }; }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    stats.parsedPages++;
    return { html: await response.text(), etag: response.headers.get('etag') ?? undefined };
  }
  for (const root of job.catalogs) {
    const rootUrl = safe(root.url);
    const queue = [{ url: rootUrl, depth: 0 }], visited = new Set(), topics = new Map();
    let valid = true;
    while (queue.length && visited.size < (job.maxCatalogPages ?? 80)) {
      const { url, depth } = queue.shift();
      if (visited.has(url)) continue;
      visited.add(url);
      onProgress({ stage: 'catalogs', url, checked: visited.size });
      try {
        const before = previous.catalogs?.[url];
        const response = await request(url, before?.etag);
        let extracted = before?.page;
        if (!response.unchanged) {
          const page = parse(response.html, document);
          const rows = [...page.querySelectorAll('.structItem-title a[href]')].map(a => ({ title: a.textContent.trim(), url: new URL(a.getAttribute('href'), url).href })).filter(row => row.url.startsWith(origin + '/threads/')).map(row => ({ ...row, thread: topicNumber(row.url) }));
          const children = [...page.querySelectorAll('.node-title a[href]')].filter(a => !excludedCatalog(a.textContent)).map(a => new URL(a.getAttribute('href'), url).href);
          if (!page.querySelector('h1') || (!rows.length && !children.length && !page.querySelector('.block-container'))) throw new Error('Не получен каталог форума');
          const currentCatalog = url.replace(/page-\d+\/?$/, '');
          const next = [...page.querySelectorAll('a[href]')].map(a => new URL(a.getAttribute('href'), url).href).filter(href => href.startsWith(currentCatalog) && /\/page-\d+(?:\/|$)/.test(href));
          extracted = { topics: rows, next: [...new Set(next)], children: [...new Set(children)] };
        }
        if (!extracted) throw new Error('Ответ 304 без сохранённого каталога');
        cache.catalogs[url] = { etag: response.etag, page: extracted };
        for (const topic of extracted.topics) topics.set(topic.thread, topic);
        for (const next of extracted.next) queue.push({ url: safe(next), depth });
        if (root.children && depth < 3) for (const child of extracted.children) queue.push({ url: safe(child), depth: depth + 1 });
      } catch (error) { valid = false; catalogIssues.push({ url, error: String(error.message ?? error) }); }
      await delay();
    }
    if (queue.length) { valid = false; catalogIssues.push({ url: rootUrl, error: 'Достигнут лимит страниц; каталог проверен не полностью' }); }
    inventories.set(rootUrl, { valid, topics });
    const registered = new Set([...(job.knownThreads?.[rootUrl] ?? []), ...job.sources.filter(source => source.catalog === rootUrl).map(source => source.thread)]);
    for (const topic of topics.values()) if (!registered.has(topic.thread) && normativeTitle(topic.title)) candidates.push({ catalog: rootUrl, ...topic });
  }
  for (const [index, source] of job.sources.entries()) {
    const key = source.server + '/' + source.doc;
    const base = { key, server: source.server, doc: source.doc, thread: source.thread, ...(source.watchOnly ? { watchOnly: true, reason: source.reason } : {}) };
    const inventory = inventories.get(source.catalog);
    onProgress({ stage: 'sources', key, checked: index + 1, total: job.sources.length });
    if (!inventory?.valid) { checks.push({ ...base, status: 'catalog-unavailable' }); continue; }
    if (!inventory.topics.has(source.thread)) { checks.push({ ...base, status: 'not-listed' }); continue; }
    try {
      const before = previous.sources?.[key];
      const reusable = before?.hash === source.hash && before?.thread === source.thread && JSON.stringify(before.selection) === JSON.stringify(source.postIds ?? source.postIndexes ?? 'first');
      const response = await request(safe('/threads/' + source.thread + '/'), reusable ? before.etag : undefined);
      if (response.unchanged) {
        if (!reusable) throw new Error('Ответ 304 без подтверждённого снимка');
        cache.sources[key] = before;
        checks.push({ ...base, status: 'unchanged', hash: before.hash, postIds: before.postIds });
        continue;
      }
      const page = parse(response.html, document);
      const posts = [...page.querySelectorAll('article.message')];
      if (!posts.length) throw new Error('Форум не вернул сообщения темы');
      let selected = source.postIds ? source.postIds.map(id => posts.find(post => postNumber(post) === id)) : source.postIndexes ? source.postIndexes.map(i => posts[i]) : [posts[0]];
      if (source.baselineValid === false) {
        checks.push({ ...base, status: 'selection-required', error: 'Сохранённый снимок не проходит проверку разбора', availablePostIds: posts.map(postNumber).filter(Boolean) }); continue;
      }
      if (selected.some(post => !post || !postNumber(post) || !post.querySelector('.bbWrapper'))) {
        checks.push({ ...base, status: 'selection-required', availablePostIds: posts.map(postNumber).filter(Boolean) }); continue;
      }
      stats.postsRead += selected.length;
      let text = selected.map(post => snapshotText(post.querySelector('.bbWrapper')).trimEnd()).join('\n\n') + '\n';
      if (!text.trim()) throw new Error('Пустой нормативный текст');
      let hash = await sourceHash(text);
      // Initial binding may use an exact reviewed snapshot, never similarity, author or post length.
      if (!source.capture && !source.postIds && !source.postIndexes && hash !== source.hash) {
        const exact = [];
        for (const post of posts.slice(1)) {
          const wrapper = post.querySelector('.bbWrapper');
          if (!wrapper || !postNumber(post)) continue;
          const candidate = snapshotText(wrapper);
          stats.postsRead++;
          if (await sourceHash(candidate) === source.hash) exact.push({ post, text: candidate });
        }
        if (exact.length !== 1) {
          checks.push({ ...base, status: 'selection-required', availablePostIds: posts.map(postNumber).filter(Boolean) }); continue;
        }
        selected = [exact[0].post]; text = exact[0].text; hash = source.hash;
      }
      const postIds = selected.map(postNumber);
      // Indexes are a one-time migration aid, bound to the previously reviewed text, never an evolving selector.
      if (source.postIndexes && !source.postIds && hash !== source.hash) {
        checks.push({ ...base, status: 'selection-required', availablePostIds: postIds }); continue;
      }
      const posted = selected[0].querySelector('.message-attribution-main time')?.getAttribute('datetime') ?? null;
      const edited = selected.map(post => post.querySelector('.message-lastEdit time')?.getAttribute('datetime')).filter(Boolean).sort().at(-1) ?? null;
      const status = hash === source.hash ? 'unchanged' : 'changed';
      const evidence = { ...base, status, hash, postIds, posted, edited, url: inventory.topics.get(source.thread).url };
      checks.push(evidence);
      cache.sources[key] = { thread: source.thread, hash, postIds, selection: source.postIds ?? source.postIndexes ?? 'first', etag: response.etag };
      if (status === 'changed') updates.push({ ...evidence, text });
    } catch (error) { checks.push({ ...base, status: 'unavailable', error: String(error.message ?? error) }); }
    finally { await delay(); }
  }
  return { kind: 'laws-audit', schema: 2, runId: job.runId, checkedAt: new Date().toISOString(), complete: !catalogIssues.length && checks.every(check => ['changed', 'unchanged'].includes(check.status)), stats, checks, candidates, catalogIssues, updates, cache };
}
