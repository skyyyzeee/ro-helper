// The AI server against a fake GigaChat and a fake paid API: who answers, and when the paid one takes over.
// `node --test server/` — plain Node, like the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const listen = (handler) =>
  new Promise((resolve) => {
    const server = createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const read = (request) => new Promise((resolve) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => resolve(body));
});
const json = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};

/** GigaChat: a token that lasts `life` ms; answers by what the question says. */
async function fakeGigachat({ life = 30 * 60_000, delay = 0, statuses = [], oauthStatuses = [], finish = 'stop' } = {}) {
  const seen = { tokens: 0, chats: 0 };
  const server = await listen(async (request, response) => {
    const body = await read(request);
    if (request.url === '/oauth') {
      seen.tokens += 1;
      const status = oauthStatuses[seen.tokens - 1];
      if (status) return json(response, status, { message: 'test OAuth failure' });
      assert.equal(request.headers.authorization, 'Basic Z2lnYTprZXk=');
      return json(response, 200, { access_token: `t${seen.tokens}`, expires_at: Date.now() + life });
    }
    seen.chats += 1;
    const status = statuses[seen.chats - 1];
    if (status) return json(response, status, { message: 'test upstream failure' });
    const question = JSON.parse(body).messages.at(-1).content;
    seen.models = [...(seen.models ?? []), JSON.parse(body).model];
    seen.maxTokens = [...(seen.maxTokens ?? []), JSON.parse(body).max_tokens];
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (question.includes('травка')) return json(response, 200, { choices: [{ message: { content: 'Генеративные языковые модели не обладают собственным мнением…' }, finish_reason: 'blacklist' }] });
    if (question.includes('сломай')) return json(response, 200, { choices: [{ message: { content: '{"phra e": [' }, finish_reason: 'stop' }] });
    if (question.includes('со словами')) return json(response, 200, { choices: [{ message: { content: 'Вот разбор: {"from": "gigachat"} Надеюсь, помог.' }, finish_reason: 'stop' }] });
    if (question.includes('закрыл рано')) return json(response, 200, { choices: [{ message: { content: '{"from": "gigachat", "steps": [1]}","summary": "хвост"}' }, finish_reason: 'stop' }] });
    if (question.includes('лимит')) return json(response, 402, { message: 'Payment Required' });
    return json(response, 200, { choices: [{ message: { content: '{"from": "gigachat"}' }, finish_reason: finish }] });
  });
  return { url: `http://127.0.0.1:${server.address().port}`, seen, server };
}

async function fakePaid() {
  const seen = { chats: 0 };
  const server = await listen(async (request, response) => {
    await read(request);
    seen.chats += 1;
    json(response, 200, { choices: [{ message: { content: '{"from": "paid"}' } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } });
  });
  return { url: `http://127.0.0.1:${server.address().port}`, seen, server };
}

/** The AI server itself, on a free port, with these settings. */
async function aiServer(env) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const dir = mkdtempSync(join(tmpdir(), 'ai-'));
  const child = spawn(process.execPath, [join(import.meta.dirname, 'server.mjs')], {
    env: { ...process.env, PAID_API_ENABLED: '1', BUDGET_RUB_PER_DAY: '20', PORT: String(port), STATE_FILE: join(dir, 'state.json'), FEEDBACK_FILE: join(dir, 'feedback.jsonl'), REVIEWS_FILE: join(dir, 'reviews.json'), CACHE_FILE: join(dir, 'cache.json'), SURVEY_FILE: join(dir, 'survey.jsonl'), CRASH_FILE: join(dir, 'crashes.jsonl'), EARNINGS_FILE: join(dir, 'earnings.jsonl'), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => d.toString().includes('AI server') && resolve());
    child.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
  let n = 0;
  const ask = async (text, { device = 'device-0001', cache, token, think } = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device': device, 'X-Forwarded-For': `10.0.0.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ system: 's', messages: [{ role: 'user', content: text }], json: true, ...(think ? { think: true } : {}), ...(cache ? { cache: true, question: cache } : {}) }),
    });
    return { status: response.status, body: await response.json() };
  };
  const status = async () => (await fetch(`http://127.0.0.1:${port}/v1/status`)).json();
  const mark = async (body, { device = 'device-0001' } = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}/v1/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device': device },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const marks = () => readFileSync(join(dir, 'feedback.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const post = async (path, body, { device = 'device-0001' } = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device': device }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const lines = (name) => readFileSync(join(dir, name), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  return { ask, status, mark, marks, post, lines, base: `http://127.0.0.1:${port}`, stop: () => child.kill() };
}

const gigaEnv = (giga) => ({ GIGACHAT_AUTH_KEY: 'Basic Z2lnYTprZXk=\n', GIGACHAT_OAUTH_URL: `${giga.url}/oauth`, GIGACHAT_API_URL: giga.url });

test('GigaChat gets twice the room for an answer that thinks: a detention weighed step by step is long', async () => {
  const giga = await fakeGigachat();
  const ai = await aiServer({ ...gigaEnv(giga), MAX_OUTPUT_TOKENS: '2000' });
  try {
    await ai.ask('украл телефон');
    await ai.ask('задержал за маску', { think: true });
    assert.deepEqual(giga.seen.maxTokens, [2000, 4000]);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('GigaChat answers first; the paid API only what it declines — Sber’s filter, broken JSON, used-up tokens', async () => {
  const giga = await fakeGigachat();
  const paid = await fakePaid();
  const ai = await aiServer({ ...gigaEnv(giga), AI_BASE_URL: paid.url, AI_API_KEY: 'paid-key' });
  try {
    assert.equal((await ai.ask('украл телефон')).body.text, '{"from": "gigachat"}');
    assert.equal((await ai.ask('продавал травка у школы')).body.text, '{"from": "paid"}');
    assert.equal((await ai.ask('сломай формат')).body.text, '{"from": "paid"}');
    assert.equal((await ai.ask('лимит кончился')).body.text, '{"from": "paid"}');
    const { answered, spent, timing } = await ai.status();
    assert.deepEqual(answered, { gigachat: 1, paid: 3, cached: 0, why: { blacklist: 1, format: 1, http: 1 } });
    // Each model's calls and their time, the failed ones too: what makes an answer slow shows in the status.
    const giga4 = Object.entries(timing).find(([model]) => model.startsWith('gigachat:'))[1];
    assert.equal(giga4.calls, 4);
    assert.equal(giga4.failed, 3);
    assert.ok(giga4.runMs >= 0 && giga4.maxMs >= 0);
    assert.equal(Object.entries(timing).filter(([model]) => !model.startsWith('gigachat:')).reduce((n, [, t]) => n + t.calls, 0), 3);
    // Only the paid answers cost anything; the key was taken once, «Basic » and the line break dropped.
    assert.ok(spent > 0);
    assert.equal(giga.seen.tokens, 1);
  } finally {
    ai.stop();
    giga.server.close();
    paid.server.close();
  }
});

test('a token about to run out is renewed before the question', async () => {
  const giga = await fakeGigachat({ life: 30_000 });
  const ai = await aiServer(gigaEnv(giga));
  try {
    await ai.ask('раз');
    await ai.ask('два');
    assert.equal(giga.seen.tokens, 2);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('one at a time: past three waiting, a question goes straight to the paid API', async () => {
  const giga = await fakeGigachat({ delay: 300 });
  const paid = await fakePaid();
  const ai = await aiServer({ ...gigaEnv(giga), AI_BASE_URL: paid.url, AI_API_KEY: 'paid-key' });
  try {
    const answers = await Promise.all(Array.from({ length: 6 }, (_, i) => ai.ask(`вопрос ${i}`, { device: `device-000${i}` })));
    const from = answers.map((a) => JSON.parse(a.body.text).from);
    assert.equal(from.filter((f) => f === 'gigachat').length, 3);
    assert.equal(from.filter((f) => f === 'paid').length, 3);
    assert.deepEqual((await ai.status()).answered.why, { queue: 3 });
  } finally {
    ai.stop();
    giga.server.close();
    paid.server.close();
  }
});

test('with GigaChat only, a declined question is told as the AI not answering', async () => {
  const giga = await fakeGigachat();
  const ai = await aiServer({ ...gigaEnv(giga), AI_API_KEY: '' });
  try {
    assert.equal((await ai.ask('украл')).status, 200);
    const refused = await ai.ask('травка');
    assert.equal(refused.status, 502);
    assert.match(refused.body.error, /не отвечает/);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('keeps a mark of an answer with no id, only its own fields cut to length; a few a day per computer', async () => {
  const giga = await fakeGigachat();
  const ai = await aiServer({ ...gigaEnv(giga), FEEDBACK_PER_DEVICE: '2' });
  try {
    const down = { vote: 'down', question: 'украли   телефон', server: 'tverskoi', app: '2.10.0', scope: 'law', status: 'confirmed', norms: ['УК ст. 65'], correction: 'это ст. 66', device: 'device-0001', nick: 'skyze' };
    assert.equal((await ai.mark(down)).status, 200);
    assert.equal((await ai.mark({ vote: 'up', question: 'обматерил полицейского', correction: 'не нужен' })).status, 200);
    const [first, second] = ai.marks();
    assert.deepEqual(Object.keys(first).sort(), ['app', 'at', 'correction', 'id', 'norms', 'question', 'scope', 'server', 'status', 'type', 'vote']);
    assert.equal(first.question, 'украли телефон');
    assert.equal(first.correction, 'это ст. 66');
    assert.equal(second.correction, undefined);
    // No id of the player or the computer is kept, whatever the request carried.
    assert.doesNotMatch(JSON.stringify(ai.marks()), /device-0001|skyze/);
    assert.equal((await ai.mark({ vote: 'up', question: 'третий' })).status, 429);
    assert.equal((await ai.mark({ vote: 'up', question: 'с другого' }, { device: 'device-0002' })).status, 200);
    assert.equal((await ai.mark({ vote: 'meh', question: 'x' }, { device: 'device-0003' })).status, 400);
    assert.equal((await ai.mark({ vote: 'up', question: '' }, { device: 'device-0003' })).status, 400);
    assert.equal((await ai.status()).marks, 3);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('the admins read the marks with their token only — newest first, the 👎 or the corrections alone', async () => {
  const giga = await fakeGigachat();
  const token = 'a'.repeat(40);
  const ai = await aiServer({ ...gigaEnv(giga), ADMIN_TOKEN: token });
  const read = (query, auth) => fetch(`${ai.base}/v1/feedback${query}`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
  try {
    await ai.mark({ vote: 'up', question: 'первый' });
    await ai.mark({ vote: 'down', question: 'второй' });
    await ai.mark({ vote: 'down', question: 'третий', correction: 'это ст. 66' });
    assert.equal((await read('')).status, 403);
    assert.equal((await read('', 'b'.repeat(40))).status, 403);
    const all = await (await read('', token)).json();
    assert.deepEqual(all.marks.map((m) => m.question), ['третий', 'второй', 'первый']);
    assert.equal(all.today, 3);
    assert.deepEqual((await (await read('?filter=down', token)).json()).marks.map((m) => m.question), ['третий', 'второй']);
    assert.deepEqual((await (await read('?filter=fixed&limit=5', token)).json()).marks.map((m) => m.correction), ['это ст. 66']);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('with no admins\' token set, the marks are not read at all', async () => {
  const giga = await fakeGigachat();
  const ai = await aiServer(gigaEnv(giga));
  try {
    assert.equal((await fetch(`${ai.base}/v1/feedback`, { headers: { Authorization: 'Bearer ' } })).status, 403);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('the admins review a mark: approved with its normal form, it joins the dictionary every app reads', async () => {
  const giga = await fakeGigachat();
  const token = 'c'.repeat(40);
  const ai = await aiServer({ ...gigaEnv(giga), ADMIN_TOKEN: token });
  const admin = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const review = (body, headers = admin) => fetch(`${ai.base}/v1/feedback/review`, { method: 'POST', headers, body: JSON.stringify(body) });
  const get = async (path, headers = {}) => (await fetch(`${ai.base}${path}`, { headers })).json();
  try {
    await ai.mark({ vote: 'down', question: 'чела приняли у отдела, что ему будет', correction: 'это задержание' });
    await ai.mark({ vote: 'up', question: 'обматерил полицейского' }, { device: 'device-0002' });
    // Newest first.
    const [plain, fixed] = (await get('/v1/feedback', admin)).marks;
    assert.equal((await review({ id: fixed.id, status: 'approved' }, { 'Content-Type': 'application/json' })).status, 403);
    assert.equal((await review({ id: fixed.id, status: 'maybe' })).status, 400);

    const ok = await review({ id: fixed.id, status: 'approved', phrase: 'Чела приняли', normalized: 'задержание', scope: 'law', intent: 'detention', expected: ['УПК 94'] });
    assert.equal(ok.status, 200);
    await review({ id: plain.id, status: 'rejected' });

    assert.deepEqual((await get('/v1/aliases')).aliases, [{ phrase: 'чела приняли', normalized: 'задержание', scope: 'law', intent: 'detention' }]);
    assert.deepEqual((await get('/v1/feedback?filter=approved', admin)).marks.map((m) => m.review.status), ['approved']);
    assert.deepEqual((await get('/v1/feedback?filter=raw', admin)).marks, []);
    assert.deepEqual((await get('/v1/examples', admin)).examples.map((e) => [e.question, e.expected]), [['чела приняли у отдела, что ему будет', ['УПК 94']]]);
    assert.equal((await fetch(`${ai.base}/v1/examples`)).status, 403);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('a first question asked again is answered from the cache: no AI call, off anyone’s limit; a 👎 drops it', async () => {
  const giga = await fakeGigachat();
  const ai = await aiServer({ ...gigaEnv(giga), QUESTIONS_PER_DEVICE: '2' });
  try {
    const first = await ai.ask('украл телефон', { cache: 'Украл телефон?' });
    assert.equal(first.body.text, '{"from": "gigachat"}');
    assert.equal(first.body.cached, undefined);
    // Another computer, the same question: the same answer, and the AI is not asked.
    const again = await ai.ask('украл телефон', { cache: 'украл  телефон?', device: 'device-0002' });
    assert.deepEqual(again.body, { text: '{"from": "gigachat"}', cached: true });
    assert.equal(giga.seen.chats, 1);
    // Off no one's limit: the first computer still has its second question.
    assert.equal((await ai.ask('другое')).status, 200);
    assert.equal((await ai.ask('украл телефон', { cache: 'Украл телефон?' })).body.cached, true);
    // Not marked for the cache (a follow-up): asked of the AI, and nothing kept.
    await ai.ask('украл телефон', { device: 'device-0003' });
    assert.equal(giga.seen.chats, 3);
    const { answered, cache } = await ai.status();
    assert.equal(answered.cached, 2);
    assert.equal(cache, 1);
    // A 👎 to it: the next one goes to the AI again.
    assert.equal((await ai.mark({ vote: 'down', question: 'Украл телефон?' })).status, 200);
    assert.equal((await ai.ask('украл телефон', { cache: 'Украл телефон?', device: 'device-0004' })).body.cached, undefined);
    assert.equal(giga.seen.chats, 4);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('a broken JSON answer is not kept', async () => {
  const giga = await fakeGigachat();
  const ai = await aiServer({ ...gigaEnv(giga), AI_BASE_URL: 'http://127.0.0.1:9', AI_API_KEY: '' });
  try {
    await ai.ask('сломай формат', { cache: 'сломай' });
    await ai.ask('сломай формат', { cache: 'сломай' });
    assert.equal((await ai.status()).cache, 0);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('an admin may try one model for a request: that model, off the computer\'s limit, its tokens told', async () => {
  const giga = await fakeGigachat();
  const models = [];
  const paidServer = await listen(async (request, response) => {
    models.push(JSON.parse(await read(request)).model);
    json(response, 200, { choices: [{ message: { content: '{"from": "paid"}' } }], usage: { prompt_tokens: 1200, completion_tokens: 80 } });
  });
  const paidUrl = `http://127.0.0.1:${paidServer.address().port}`;
  const ai = await aiServer({ ...gigaEnv(giga), AI_BASE_URL: paidUrl, AI_API_KEY: 'paid-key', ADMIN_TOKEN: 'admin-token-0123456789', QUESTIONS_PER_DEVICE: '1' });
  const trial = (model, token = 'admin-token-0123456789', content = 'украл') =>
    fetch(`${ai.base}/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device': 'device-0001', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ system: 's', messages: [{ role: 'user', content }], json: true, model }),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const first = await trial('gpt-4.1-mini');
    assert.deepEqual(first.body, { text: '{"from": "paid"}', usage: { input: 1200, output: 80 } });
    assert.deepEqual(models, ['gpt-4.1-mini']);
    // Off the computer's limit of one question a day.
    assert.equal((await trial('gpt-4.1-mini')).status, 200);
    assert.equal((await trial('gigachat')).body.text, '{"from": "gigachat"}');
    assert.equal((await trial('gpt-9-ultra')).status, 400);
    // Without the admins' key the model asked is not taken: GigaChat first, as for everyone.
    assert.equal((await trial('gpt-4.1-mini', 'wrong')).body.text, '{"from": "gigachat"}');
    // An answer with a word around its JSON is the JSON; one with none, the admin sees what the model wrote and why.
    assert.equal((await trial('gigachat', undefined, 'ответ со словами')).body.text, '{"from": "gigachat"}');
    // Closed and gone on after: the object it completed, as GigaChat-3-Ultra wrote on 25.10.2026.
    assert.equal((await trial('gigachat', undefined, 'закрыл рано')).body.text, '{"from": "gigachat", "steps": [1]}');
    const broken = await trial('gigachat:GigaChat-3-Ultra', undefined, 'сломай формат');
    assert.equal(broken.status, 502);
    assert.equal(broken.body.declined, 'format stop 12');
    assert.equal(broken.body.said, '{"phra e": [');
  } finally {
    ai.stop();
    giga.server.close();
    paidServer.close();
  }
});

test('paid analysis preference remains a last reserve after GigaChat; exhausted budget keeps GigaChat', async () => {
  const giga = await fakeGigachat();
  const models = [];
  const paidServer = await listen(async (request, response) => {
    models.push(JSON.parse(await read(request)).model);
    // 100 000 tokens of gpt-4.1-mini in: 10.4 ₽ — past a budget of 10 ₽ at once.
    json(response, 200, { choices: [{ message: { content: '{"from": "paid"}' } }], usage: { prompt_tokens: 100000, completion_tokens: 100 } });
  });
  const ai = await aiServer({
    ...gigaEnv(giga),
    AI_BASE_URL: `http://127.0.0.1:${paidServer.address().port}`,
    AI_API_KEY: 'paid-key',
    ANALYSIS_MODEL: 'gpt-4.1-mini',
    BUDGET_RUB_PER_DAY: '10',
  });
  const step = (text) =>
    fetch(`${ai.base}/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device': 'device-0001' },
      body: JSON.stringify({ system: 's', messages: [{ role: 'user', content: text }], json: true, counts: false }),
    }).then((r) => r.json());
  try {
    assert.equal((await step('украл')).text, '{"from": "gigachat"}');
    assert.equal((await ai.ask('украл телефон')).body.text, '{"from": "gigachat"}');
    assert.deepEqual(models, []);
    assert.equal((await ai.ask('лимит кончился')).body.text, '{"from": "paid"}');
    assert.deepEqual(models, ['gpt-4.1-mini']);
    const after = await ai.status();
    assert.ok(after.spent > 10);
    assert.equal(after.open, true);
    // The budget spent: the next question is GigaChat's, not refused.
    assert.equal((await ai.ask('ещё вопрос')).body.text, '{"from": "gigachat"}');
    assert.deepEqual(models, ['gpt-4.1-mini']);
  } finally {
    ai.stop();
    giga.server.close();
    paidServer.close();
  }
});

test('a chain for the question: a GigaChat model on its free tokens first, the paid one when it is used up', async () => {
  const giga = await fakeGigachat();
  const paid = await fakePaid();
  const ai = await aiServer({ ...gigaEnv(giga), AI_BASE_URL: paid.url, AI_API_KEY: 'paid-key', ANALYSIS_MODEL: 'gigachat:GigaChat-3-Ultra,gpt-4.1-mini' });
  try {
    assert.equal((await ai.ask('украл телефон')).body.text, '{"from": "gigachat"}');
    assert.equal(giga.seen.models.at(-1), 'GigaChat-3-Ultra');
    // Its free tokens used up (402): the paid model answers.
    assert.equal((await ai.ask('лимит кончился')).body.text, '{"from": "paid"}');
    assert.equal(paid.seen.chats, 1);
  } finally {
    ai.stop();
    giga.server.close();
    paid.server.close();
  }
});

/** A Supabase project of our own: its public key in a JWKS, and tokens signed by its private key (ES256). */
async function fakeSupabase(roles = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const seen = { roleReads: 0 };
  const server = await listen((request, response) => {
    // The roles table, as its rules let it be read: the publishable key, and only the token's own player's rows.
    if (request.url.startsWith('/rest/v1/roles')) {
      seen.roleReads += 1;
      if (request.headers.apikey !== 'publishable-test') return json(response, 401, {});
      const token = String(request.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
      const sub = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8') || '{}').sub;
      const asked = new URL(request.url, 'http://local').searchParams.get('user_id')?.replace(/^eq\./, '');
      return json(response, 200, asked === sub ? (roles[sub] ?? []).map((role) => ({ role })) : []);
    }
    if (request.url !== '/auth/v1/.well-known/jwks.json') return json(response, 404, {});
    json(response, 200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'key-1', alg: 'ES256', use: 'sig' }] });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = (sub, { exp = Date.now() / 1000 + 3600, iss = `${url}/auth/v1`, key = privateKey } = {}) => {
    const head = `${part({ alg: 'ES256', kid: 'key-1', typ: 'JWT' })}.${part({ sub, aud: 'authenticated', iss, exp: Math.floor(exp) })}`;
    return `${head}.${sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  };
  return { url, token, server, seen };
}

test('a signed-in player\'s questions are counted on the account, not the computer; a forged or stale token is no account', async () => {
  const giga = await fakeGigachat();
  const supabase = await fakeSupabase();
  const ai = await aiServer({ ...gigaEnv(giga), SUPABASE_URL: supabase.url, QUESTIONS_PER_ACCOUNT: '2', QUESTIONS_PER_DEVICE: '1' });
  const forger = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  try {
    const player = supabase.token('user-aaaa-0001');
    // Two questions on the account, from two computers: the account's limit, not each computer's one.
    assert.equal((await ai.ask('украл', { device: 'device-pc-1', token: player })).status, 200);
    assert.equal((await ai.ask('украл', { device: 'device-pc-2', token: player })).status, 200);
    const third = await ai.ask('украл', { device: 'device-pc-3', token: player });
    assert.equal(third.status, 429);
    assert.match(third.body.error, /2 в день/);
    // Another account has its own.
    assert.equal((await ai.ask('украл', { device: 'device-pc-1', token: supabase.token('user-bbbb-0002') })).status, 200);
    // Signed by another key, expired, or of another project: not the account (its limit is used up) — counted on the
    // computer, as if not signed in: one question there, then the computer's limit.
    const forged = [
      supabase.token('user-aaaa-0001', { key: forger }),
      supabase.token('user-aaaa-0001', { exp: Date.now() / 1000 - 10 }),
      supabase.token('user-aaaa-0001', { iss: 'https://other.supabase.co/auth/v1' }),
    ];
    for (const [i, bad] of forged.entries()) {
      assert.equal((await ai.ask('украл', { device: `device-fresh-${i}`, token: bad })).status, 200);
      assert.equal((await ai.ask('украл', { device: `device-fresh-${i}`, token: bad })).status, 429);
    }
  } finally {
    ai.stop();
    giga.server.close();
    supabase.server.close();
  }
});

test('with sign-in required, a player not signed in is told how to go on; a signed-in one is answered', async () => {
  const giga = await fakeGigachat();
  const supabase = await fakeSupabase();
  const ai = await aiServer({ ...gigaEnv(giga), SUPABASE_URL: supabase.url, REQUIRE_SIGN_IN: '1' });
  try {
    const anonymous = await ai.ask('украл');
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.body.error, /войдите в аккаунт/i);
    assert.equal((await ai.ask('украл', { token: supabase.token('user-aaaa-0001', { exp: Date.now() / 1000 - 10 }) })).status, 401);
    assert.equal((await ai.ask('украл', { token: supabase.token('user-aaaa-0001') })).body.text, '{"from": "gigachat"}');
  } finally {
    ai.stop();
    giga.server.close();
    supabase.server.close();
  }
});

test('the admins\' exam answers past the computer\'s limit and spends nothing of the computer\'s day', async () => {
  const giga = await fakeGigachat();
  const token = 'admin-token-0123456789';
  const ai = await aiServer({ ...gigaEnv(giga), ADMIN_TOKEN: token, QUESTIONS_PER_DEVICE: '1' });
  try {
    // One question a day per computer: the second is told to wait.
    assert.equal((await ai.ask('вопрос')).status, 200);
    assert.equal((await ai.ask('вопрос')).status, 429);
    // The admins' exam goes on past the limit, on the same computer.
    assert.equal((await ai.ask('вопрос', { token })).body.text, '{"from": "gigachat"}');
    assert.equal((await ai.ask('вопрос', { token })).status, 200);
    // A fresh computer the exam ran on keeps its own day untouched.
    assert.equal((await ai.ask('вопрос', { device: 'device-exam', token })).status, 200);
    assert.equal((await ai.ask('вопрос', { device: 'device-exam', token })).status, 200);
    assert.equal((await ai.ask('вопрос', { device: 'device-exam' })).status, 200);
    assert.equal((await ai.ask('вопрос', { device: 'device-exam' })).status, 429);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('a faction\'s leader or deputy asks more a day: their role read with their own token, kept a while', async () => {
  const giga = await fakeGigachat();
  const supabase = await fakeSupabase({ 'user-lead-0001': ['leader'], 'user-dept-0002': ['deputy'] });
  const ai = await aiServer({ ...gigaEnv(giga), SUPABASE_URL: supabase.url, SUPABASE_PUBLISHABLE_KEY: 'publishable-test', QUESTIONS_PER_ACCOUNT: '1', QUESTIONS_PER_LEADER: '3' });
  try {
    const ask = (sub) => ai.ask('украл', { device: `device-${sub}`, token: supabase.token(sub) });
    for (const sub of ['user-lead-0001', 'user-dept-0002']) {
      for (let n = 0; n < 3; n++) assert.equal((await ask(sub)).status, 200, `${sub} #${n + 1}`);
      const over = await ask(sub);
      assert.equal(over.status, 429);
      assert.match(over.body.error, /3 в день/);
    }
    // A player with no role: the ordinary limit.
    assert.equal((await ask('user-none-0003')).status, 200);
    assert.match((await ask('user-none-0003')).body.error, /1 в день/);
    // Read once an account for a while, not on every question.
    assert.ok(supabase.seen.roleReads <= 3, `roles read ${supabase.seen.roleReads} times`);
  } finally {
    ai.stop();
    giga.server.close();
    supabase.server.close();
  }
});

test('keeps poll answers and error reports with no id of the player or the computer; a few a day; the admins read them', async () => {
  const giga = await fakeGigachat();
  const token = 'a'.repeat(40);
  const ai = await aiServer({ ...gigaEnv(giga), ADMIN_TOKEN: token, SURVEY_PER_DEVICE: '2', CRASH_PER_DEVICE: '1' });
  const admin = (path) => fetch(`${ai.base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  try {
    const answer = { survey: 'fps-2026-10', answer: 'Иногда, при открытии', app: '2.20.0', server: 'tverskoi', nick: 'skyze' };
    assert.equal((await ai.post('/v1/survey', answer)).status, 200);
    assert.equal((await ai.post('/v1/survey', { ...answer, answer: 'Да, заметно' })).status, 200);
    assert.equal((await ai.post('/v1/survey', answer)).status, 429);
    assert.equal((await ai.post('/v1/survey', { survey: 'fps-2026-10' }, { device: 'device-0002' })).status, 400);
    assert.deepEqual(Object.keys(ai.lines('survey.jsonl')[0]).sort(), ['answer', 'app', 'at', 'server', 'survey']);

    const crash = { app: '2.20.0', os: 'Windows 10.0.26100', area: 'Калькулятор', message: 'Cannot read properties of undefined', stack: 'at calc (app.js:1:2)', query: 'что будет за кражу' };
    assert.equal((await ai.post('/v1/crash', crash)).status, 200);
    assert.equal((await ai.post('/v1/crash', crash)).status, 429);
    assert.equal((await ai.post('/v1/crash', { app: '2.20.0' }, { device: 'device-0002' })).status, 400);
    const [kept] = ai.lines('crashes.jsonl');
    assert.deepEqual(Object.keys(kept).sort(), ['app', 'area', 'at', 'id', 'message', 'os', 'stack']);
    // Whatever the request carried besides — a nick, what was searched — is not kept.
    assert.doesNotMatch(JSON.stringify([...ai.lines('survey.jsonl'), kept]), /skyze|кражу|device-0001/);

    assert.equal((await fetch(`${ai.base}/v1/survey`)).status, 403);
    assert.deepEqual((await (await admin('/v1/survey')).json()).polls, { 'fps-2026-10': { 'Иногда, при открытии': 1, 'Да, заметно': 1 } });
    assert.equal((await fetch(`${ai.base}/v1/crashes`)).status, 403);
    assert.deepEqual((await (await admin('/v1/crashes?limit=5')).json()).crashes.map((c) => c.area), ['Калькулятор']);
  } finally {
    ai.stop();
    giga.server.close();
  }
});

test('sums up the shifts shared by players: the median a job pays an hour on a server, only once enough, with no id', async () => {
  const giga = await fakeGigachat();
  const ai = await aiServer({ ...gigaEnv(giga), EARNINGS_PER_DEVICE: '3', EARNINGS_MIN: '3' });
  const summary = async (server) => (await (await fetch(`${ai.base}/v1/earnings?server=${server}`)).json()).jobs;
  try {
    const shift = { server: 'tverskoi', job: 'Шахтёр', minutes: 60, earned: 40_000, bonus: true, app: '2.21.0', nick: 'skyze' };
    assert.equal((await ai.post('/v1/earnings', shift)).status, 200);
    assert.equal((await ai.post('/v1/earnings', { ...shift, minutes: 30, earned: 25_000 })).status, 200);
    // Too few: nothing said of the job yet.
    assert.deepEqual(await summary('tverskoi'), {});
    assert.equal((await ai.post('/v1/earnings', { ...shift, earned: 10_000_000 })).status, 200);
    assert.equal((await ai.post('/v1/earnings', shift)).status, 429);
    // The median: one shift of ten million an hour does not move it.
    assert.deepEqual(await summary('tverskoi'), { Шахтёр: { median: 50_000, low: 40_000, high: 10_000_000, shifts: 3 } });
    assert.deepEqual(await summary('arbatskiy'), {});
    assert.deepEqual(await summary('presnenskiy'), {});

    for (const wrong of [{ ...shift, minutes: 5 }, { ...shift, minutes: 800 }, { ...shift, earned: 0 }, { ...shift, server: 'moscow' }, { ...shift, job: '' }]) {
      assert.equal((await ai.post('/v1/earnings', wrong, { device: 'device-0002' })).status, 400);
    }
    assert.equal((await fetch(`${ai.base}/v1/earnings?server=moscow`)).status, 400);
    const [kept] = ai.lines('earnings.jsonl');
    assert.deepEqual(Object.keys(kept).sort(), ['app', 'at', 'bonus', 'job', 'minutes', 'perHour', 'server']);
    assert.doesNotMatch(JSON.stringify(ai.lines('earnings.jsonl')), /skyze|device-0001/);
  } finally {
    ai.stop();
    giga.server.close();
  }
});


test('paid upstream is disabled by default despite configured keys and analysis priority', async () => {
  const giga = await fakeGigachat();
  const paid = await fakePaid();
  const ai = await aiServer({ ...gigaEnv(giga), PAID_API_ENABLED: undefined, BUDGET_RUB_PER_DAY: '20', AI_API_KEY: 'test-key', AI_BASE_URL: paid.url, ANALYSIS_MODEL: 'gpt-4.1-mini' });
  try {
    assert.equal(JSON.parse((await ai.ask('украл')).body.text).from, 'gigachat');
    for (const question of ['травка', 'сломай', 'лимит']) assert.equal((await ai.ask(question)).status, 502);
    assert.equal(paid.seen.chats, 0);
    assert.equal((await ai.status()).spent, 0);
  } finally { ai.stop(); giga.server.close(); paid.server.close(); }
});

test('paid opt-out also blocks admin trials and reports unavailable without GigaChat', async () => {
  const paid = await fakePaid();
  const ai = await aiServer({ PAID_API_ENABLED: '0', GIGACHAT_AUTH_KEY: '', AI_API_KEY: 'test-key', AI_BASE_URL: paid.url, ADMIN_TOKEN: 'admin-token-0123456789', BUDGET_RUB_PER_DAY: '20' });
  try {
    assert.equal((await ai.status()).open, false);
    assert.equal((await ai.ask('украл')).status, 429);
    const response = await fetch(`${ai.base}/v1/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device': 'device-0001', Authorization: 'Bearer admin-token-0123456789' }, body: JSON.stringify({ system: 's', messages: [{ role: 'user', content: 'украл' }], model: 'gpt-5-nano', json: true }) });
    assert.equal(response.status, 502);
    assert.equal(paid.seen.chats, 0);
  } finally { ai.stop(); paid.server.close(); }
});

test('invalid or zero paid budgets cannot reach the paid upstream', async () => {
  const paid = await fakePaid();
  try {
    for (const budget of ['0', '-1', 'NaN', 'Infinity']) {
      const ai = await aiServer({ PAID_API_ENABLED: '1', GIGACHAT_AUTH_KEY: '', AI_API_KEY: 'test-key', AI_BASE_URL: paid.url, BUDGET_RUB_PER_DAY: budget });
      try { assert.notEqual((await ai.ask('украл')).status, 200); assert.equal((await ai.status()).open, false); }
      finally { ai.stop(); }
    }
    assert.equal(paid.seen.chats, 0);
  } finally { paid.server.close(); }
});


test('GigaChat recovers transient chat and OAuth errors without paid fallback', async () => {
  for (const options of [{ statuses: [503] }, { statuses: [429] }, { oauthStatuses: [503] }, { statuses: [401] }]) {
    const giga = await fakeGigachat(options);
    const paid = await fakePaid();
    const ai = await aiServer({ ...gigaEnv(giga), AI_BASE_URL: paid.url, AI_API_KEY: 'test-key' });
    try {
      assert.equal(JSON.parse((await ai.ask('украл')).body.text).from, 'gigachat');
      assert.equal(paid.seen.chats, 0);
      if (options.statuses?.[0] === 401) assert.equal(giga.seen.tokens, 2);
    } finally { ai.stop(); giga.server.close(); paid.server.close(); }
  }
});

test('persistent transient failure is bounded then uses the explicitly enabled last reserve', async () => {
  const giga = await fakeGigachat({ statuses: [503, 503] });
  const paid = await fakePaid();
  const ai = await aiServer({ ...gigaEnv(giga), AI_BASE_URL: paid.url, AI_API_KEY: 'test-key' });
  try {
    assert.equal(JSON.parse((await ai.ask('украл')).body.text).from, 'paid');
    assert.equal(giga.seen.chats, 2);
    assert.equal(paid.seen.chats, 1);
  } finally { ai.stop(); giga.server.close(); paid.server.close(); }
});

test('quota exhaustion is not retried and a truncated valid JSON is never accepted', async () => {
  for (const options of [{ statuses: [402] }, { finish: 'length' }]) {
    const giga = await fakeGigachat(options);
    const paid = await fakePaid();
    const ai = await aiServer({ ...gigaEnv(giga), PAID_API_ENABLED: '0', AI_BASE_URL: paid.url, AI_API_KEY: 'test-key' });
    try {
      assert.equal((await ai.ask('украл')).status, 502);
      assert.equal(giga.seen.chats, 1);
      assert.equal(paid.seen.chats, 0);
    } finally { ai.stop(); giga.server.close(); paid.server.close(); }
  }
});
