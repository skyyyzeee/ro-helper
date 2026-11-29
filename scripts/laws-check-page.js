// Runs on a page of forum.russia.online — from the bookmark «Проверить законы» or pasted into the browser's
// console. The helper embeds the current job; legacy bookmarks may still read window.name.
//
// The forum lets a person's browser in and not a server, so the threads are read here, in the person's own
// session: each is fetched like a page they open (one at a time, with a pause), its text taken the way a snapshot
// takes it — the longest post of the thread's author, as the browser lays it out — and compared with ours by its
// checksum. Results are downloaded as JSON and selected on the local helper page. Cross-site navigation
// may clear window.name, so it is not used to transport the current job or its result.
(async (providedJob) => {
  const PAUSE_MS = 400;
  let job = providedJob;
  try {
    job ??= JSON.parse(window.name || 'null');
  } catch {
    job = null;
  }
  // The list comes in window.name, which any page could have set: only the helper's own address is gone back to.
  if (!job || job.kind !== 'laws-check' || !/^http:\/\/127\.0\.0\.1:8788\//.test(String(job.back)) || !Array.isArray(job.docs)) {
    alert('Сначала запустите «npm run laws:check» и откройте http://127.0.0.1:8788/check — оттуда браузер сам перейдёт на форум.');
    return;
  }
  if (location.hostname !== 'forum.russia.online') {
    alert('Откройте любую страницу forum.russia.online и нажмите закладку там.');
    return;
  }

  const fnv = (text) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return 'n' + h;
  };

  // Laid out off screen with the forum's own styles, so innerText is what the page itself shows.
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:-100000px;top:0;width:900px';
  document.body.appendChild(box);
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;z-index:99999;right:16px;bottom:16px;padding:14px 18px;border-radius:12px;background:#15151a;color:#fff;font:14px/1.4 sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.5);max-width:360px';
  document.body.appendChild(panel);
  const say = (text) => (panel.textContent = text);

  /** A text's lines as our side samples them: trimmed, no empty ones. */
  const linesOf = (text) => text.split('\n').map((line) => line.trim()).filter((line) => line.length > 3);

  /** The posts of the thread's author, each as a snapshot takes it — laid out by the browser — with its edit time. */
  async function read(thread) {
    const response = await fetch(`/threads/${thread}/`, { credentials: 'include' });
    if (!response.ok) throw new Error(`код ${response.status}`);
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const posts = [...page.querySelectorAll('article.message')];
    if (!posts.length) throw new Error('нет сообщений — форум не пустил или тема пуста');
    const author = posts[0].getAttribute('data-author');
    const own = [];
    for (const post of posts) {
      if (post.getAttribute('data-author') !== author) continue;
      const wrapper = post.querySelector('.bbWrapper');
      if (!wrapper) continue;
      box.replaceChildren(document.importNode(wrapper, true));
      const raw = box.innerText.replace(/\r\n/g, '\n');
      if (!raw.trim()) continue;
      const text = raw.endsWith('\n') ? raw : `${raw}\n`;
      own.push({ posted: post.querySelector('.message-attribution-main time')?.getAttribute('datetime') ?? null, links: [...wrapper.querySelectorAll('a[href]')].map(a => ({ title: a.textContent.trim(), url: new URL(a.getAttribute('href'), location.origin).href })), text, fnv: fnv(text), lines: new Set(linesOf(text).map(fnv)), edited: post.querySelector('.message-lastEdit time')?.getAttribute('datetime') ?? null });
    }
    if (!own.length) throw new Error('пустой текст');
    // A law posted in several posts (a charter, chapter after chapter) is kept as all of them, one after another:
    // last in the list, so a law in one post is still that post when the two are as close.
    if (own.length > 1) {
      const text = `${own.map((post) => post.text.trimEnd()).join('\n\n')}\n`;
      own.push({ text, fnv: fnv(text), lines: new Set(linesOf(text).map(fnv)), edited: own.map((post) => post.edited).filter(Boolean).sort().at(-1) ?? null });
    }
    return own;
  }

  /**
   * Which post is our document, and whether it changed: the one holding most of our lines. The same text — nothing
   * to do; most lines kept — its new edition; few — a draft, a «было / стало» or a new thread layout: told, not taken.
   */
  function judge(doc, posts) {
    if (posts.some((post) => post.fnv === doc.fnv)) return { same: true };
    const score = (post) => (doc.sample.length ? doc.sample.filter((h) => post.lines.has(h)).length / doc.sample.length : 0);
    const scored = posts.map((post) => ({ post, score: score(post) }));
    const top = Math.max(...scored.map((s) => s.score));
    // Rewritten as a whole, and a person has looked (--accept): the author's text all the same — all the posts when
    // there are several, the one post when there is one.
    if (top < 0.5 && doc.accept) {
      const single = posts.length > 1 ? posts.slice(0, -1) : posts;
      const longest = single.reduce((a, b) => (b.text.length > a.text.length ? b : a));
      // One post holding nearly all of it (a link under it is no part of the law): that post; else all of them —
      // a charter split 78 / 22 between two posts (ВМ Кутузовского: главы 1–6 и 7–13) is the two of them.
      return { post: longest.text.length >= posts.at(-1).text.length * 0.9 ? longest : posts.at(-1), score: top };
    }
    if (top < 0.5) return { unsure: `совпадает строк ${Math.round(top * 100)}% — нужный пост не найден` };
    // Nearly as close as the closest, the earlier post: a draft or a «было / стало» posted after it holds our lines too.
    const best = scored.find((s) => s.score >= top - 0.1);
    // A draft is not the law yet: «Проект редакции…» at its head is told, not taken.
    // «правила проекта» is the game's project, not a draft: only «проект редакции / устава / закона…» is one.
    if (/проект\s+(?:редакции|устава|закона|изменени|положения|правил)/i.test(best.post.text.slice(0, 300))) return { unsure: 'похоже на проект редакции, а не на действующий текст' };
    return { post: best.post, score: best.score };
  }

  const review = [];
  const indexes = [];
  const changed = [];
  const failed = [];
  const unsure = [];
  const threads = [...new Set(job.docs.map((d) => d.thread))];
  for (const [i, thread] of threads.entries()) {
    say(`Проверяю законы на форуме: ${i + 1} из ${threads.length}…\nНайдено изменений: ${changed.length}`);
    let posts = null;
    let error = null;
    try {
      posts = await read(thread);
    } catch (e) {
      error = String(e.message ?? e);
    }
    for (const doc of job.docs.filter((d) => d.thread === thread)) {
      if (error) {
        failed.push({ server: doc.server, doc: doc.doc, error });
        continue;
      }
      if (job.capture) { review.push({ server: doc.server, doc: doc.doc, thread, posts: posts.map(({ text, fnv, edited, posted, links }) => ({ text, fnv, edited, posted, links })) }); continue; }
      const verdict = judge(doc, posts);
      if (verdict.unsure) unsure.push({ server: doc.server, doc: doc.doc, why: verdict.unsure });
      else if (verdict.post) changed.push({ server: doc.server, doc: doc.doc, text: verdict.post.text, fnv: verdict.post.fnv, edited: verdict.post.edited, kept: Math.round(verdict.score * 100) });
    }
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
  for (const url of job.indexPages ?? []) {
    const target = new URL(url);
    if (target.origin !== location.origin) continue;
    try {
      const response = await fetch(target.href, { credentials: 'include' });
      if (!response.ok) throw new Error(`код ${response.status}`);
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      indexes.push({ url, title: page.querySelector('h1')?.textContent.trim(), threads: [...page.querySelectorAll('.structItem-title a')].map(a => ({ title: a.textContent.trim(), url: new URL(a.getAttribute('href'), target).href })).filter(a => /\/threads\//.test(a.url)) });
    } catch (error) { indexes.push({ url, error: String(error.message ?? error) }); }
    await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
  }
  box.remove();
  const result = JSON.stringify({ kind: job.capture ? 'laws-review' : 'laws-result', checked: threads.length, changed, failed, unsure, ...(job.capture ? { review, indexes } : {}) });
  const download = document.createElement('a');
  download.href = URL.createObjectURL(new Blob([result], { type: 'application/json' }));
  download.download = job.outputFile ?? (job.capture ? 'laws-review.json' : 'laws-result.json');
  document.body.appendChild(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(download.href), 1000);
  say(`Готово: проверено ${threads.length}, изменилось ${changed.length}, проверить вручную ${unsure.length + failed.length}. Скачан ${download.download}. ${job.capture ? 'Передайте файл для проверки новых редакций; база не изменена.' : 'Вернитесь на страницу проверки и выберите этот файл.'}`);
})(/* LAWS_CHECK_JOB */ null);
