import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../test/renderApp';
import { WIKI_FORMAT, type WikiData } from '../wiki/model';
import { AUTO_KEY } from './updates';
import { WIKI_MANIFEST_URL, WIKI_URL, readWiki } from './wiki';

describe('the wiki of Russia Online', () => {
  it('uses Escape to return through the page, results, catalog and home, restoring focus and position', async () => {
    const { user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    const nav = within(wiki).getByRole('navigation', { name: 'Разделы вики' });
    const vehicles = within(nav).getByRole('button', { name: /^Транспорт/ });
    await user.click(vehicles);
    const search = within(wiki).getByRole('searchbox', { name: 'Поиск по вики' });
    await user.type(search, 'samara');
    const card = await within(wiki).findByRole('button', { name: 'TAZ 2114' });
    const content = wiki.closest('.overlay__content')!;
    content.scrollTop = 210;
    await user.click(card);
    expect(within(wiki).getByRole('heading', { name: 'TAZ 2114' })).toHaveFocus();
    expect(content.scrollTop).toBe(0);
    await user.keyboard('{Escape}');
    expect(content.scrollTop).toBe(210);
    expect(within(wiki).getByRole('button', { name: 'TAZ 2114' })).toHaveFocus();
    expect(search).toHaveValue('samara');
    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(vehicles).toHaveAttribute('aria-current', 'page');
    nav.scrollTop = 200;
    await user.keyboard('{Escape}');
    expect(nav.scrollTop).toBe(0);
    expect(within(nav).getByRole('button', { name: 'Главная' })).toHaveAttribute('aria-current', 'page');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Вики' })).not.toBeInTheDocument();
  });

  it('starts changed filters at the top and lets Escape close a sort menu before navigating away', async () => {
    const { user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    const vehicles = within(within(wiki).getByRole('navigation', { name: 'Разделы вики' })).getByRole('button', { name: /^Транспорт/ });
    await user.click(vehicles);
    const content = wiki.closest('.overlay__content')!;
    const filter = within(wiki).getByRole('searchbox', { name: 'Поиск в разделе' });
    content.scrollTop = 250;
    await user.type(filter, 'samara');
    expect(content.scrollTop).toBe(0);
    await user.click(within(wiki).getByRole('combobox', { name: 'Порядок' }));
    await user.keyboard('{Escape}');
    expect(within(wiki).queryByRole('listbox')).not.toBeInTheDocument();
    expect(vehicles).toHaveAttribute('aria-current', 'page');
    expect(filter).toHaveValue('samara');
    await user.keyboard('{Escape}');
    expect(filter).toHaveValue('');
    expect(vehicles).toHaveAttribute('aria-current', 'page');
  });

  it('loads the official map only while its section is open', async () => {
    const { platform, user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = within(await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 }));
    expect(wiki.queryByTitle('Карта Russia Online')).not.toBeInTheDocument();

    const scroll = wiki.getByRole('navigation', { name: 'Разделы вики' }).closest('.overlay__content')!;
    scroll.scrollTop = 36;
    await user.click(within(wiki.getByRole('navigation', { name: 'Разделы вики' })).getByRole('button', { name: /^Карта$/ }));
    expect(scroll.scrollTop).toBe(0);
    expect(wiki.getByTitle('Карта Russia Online')).toHaveAttribute('src', 'https://wiki.russia.online/ru/map');
    expect(wiki.queryByRole('searchbox', { name: 'Поиск по вики' })).not.toBeInTheDocument();
    await user.click(wiki.getByRole('button', { name: 'Открыть в браузере' }));
    expect(platform.calls.filter((call) => call.method === 'openExternal')).toEqual([{ method: 'openExternal', args: ['https://wiki.russia.online/ru/map'] }]);

    await user.click(wiki.getByRole('button', { name: /^Главная$/ }));
    expect(wiki.queryByTitle('Карта Russia Online')).not.toBeInTheDocument();
  });

  it('opens from the side column: its catalogs, a search of the whole wiki, a thing\'s page with its source', async () => {
    const { platform, user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    expect(within(wiki).getByRole('navigation', { name: 'Разделы вики' })).toHaveTextContent('Транспорт');
    expect(within(wiki).getByRole('heading', { name: /^Транспорт/ })).toBeInTheDocument();

    await user.type(within(wiki).getByRole('searchbox', { name: 'Поиск по вики' }), 'samara');
    await user.click(await within(wiki).findByRole('button', { name: 'TAZ 2114' }));
    const page = within(wiki).getByRole('article', { name: 'TAZ 2114' });
    expect(page).toHaveTextContent('LADA Samara');
    expect(page).toHaveTextContent('Гос. стоимость');
    expect(page).toHaveTextContent('Данные и изображения: вики Russia Online. Все права принадлежат Russia Online.');
    await user.click(within(page).getByRole('button', { name: /Открыть на вики/ }));
    expect(platform.calls.filter((call) => call.method === 'openExternal')).toEqual([{ method: 'openExternal', args: ['https://wiki.russia.online/ru/vehicles/car/samara'] }]);
  });

  it('shows the stock and tuned speeds, and switches from the vehicle photo to its kit', async () => {
    const { user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    await user.type(within(wiki).getByRole('searchbox', { name: 'Поиск по вики' }), 'Adel Rose J GTC');
    const scroll = wiki.closest('.overlay__content')!;
    scroll.scrollTop = 90;
    await user.click(await within(wiki).findByRole('button', { name: 'Adel Rose J GTC' }));
    expect(scroll.scrollTop).toBe(0);
    const page = within(wiki).getByRole('article', { name: 'Adel Rose J GTC' });
    expect(page).toHaveTextContent('Скорость в стоке200 км/ч');
    expect(page).toHaveTextContent('С полным тюнингом212 км/ч');
    const tuning = within(page).getByRole('region', { name: 'Улучшения транспорта' });
    await user.click(within(tuning).getByRole('button', { name: 'Двигатель — уровень 1' }));
    expect(tuning).toHaveTextContent('10 560 ₽');
    expect(tuning).toHaveTextContent('203 км/ч');
    await user.click(within(tuning).getByRole('button', { name: 'Максимум' }));
    expect(tuning).toHaveTextContent('160 800 ₽');
    expect(tuning).toHaveTextContent('212 км/ч');
    await user.click(within(tuning).getByRole('button', { name: 'Сток' }));
    expect(tuning).toHaveTextContent('200 км/ч');
    await user.click(within(page).getByRole('button', { name: 'Увеличить фото' }));
    expect(within(page).getByRole('button', { name: 'Уменьшить фото' })).toHaveAttribute('aria-expanded', 'true');
    await user.click(within(page).getByRole('button', { name: 'Следующее фото' }));
    expect(within(page).getByRole('img', { name: 'Adel Rose J GTC — JDS' })).toBeInTheDocument();
    scroll.scrollTop = 160;
    await user.click(within(within(page).getByRole('region', { name: 'Обвесы этой машины' })).getByRole('button', { name: 'Adel Rose J GTC — JDS' }));
    expect(within(wiki).getByRole('article', { name: 'Adel Rose J GTC — JDS' })).toBeInTheDocument();
    expect(scroll.scrollTop).toBe(0);
    await user.click(within(within(wiki).getByRole('article', { name: 'Adel Rose J GTC — JDS' })).getByRole('button', { name: 'Adel Rose J GTC' }));
    expect(within(wiki).getByRole('article', { name: 'Adel Rose J GTC' })).toBeInTheDocument();
    expect(scroll.scrollTop).toBe(160);
    await user.click(within(wiki).getByRole('button', { name: 'Результаты' }));
    expect(scroll.scrollTop).toBe(90);
  });

  it('narrows the transport catalog by price and full-tuning speed', async () => {
    const { user } = await renderApp();
    await user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    await user.click(within(within(wiki).getByRole('navigation', { name: 'Разделы вики' })).getByRole('button', { name: /^Транспорт/ }));
    await user.type(within(wiki).getByRole('searchbox', { name: 'Поиск в разделе' }), 'Adel Rose J GTC');
    await user.click(within(wiki).getByText('Характеристики транспорта'));
    await user.type(within(wiki).getByRole('spinbutton', { name: 'ФТ от, км/ч' }), '213');
    expect(within(wiki).queryByRole('button', { name: 'Adel Rose J GTC' })).not.toBeInTheDocument();
    await user.click(within(wiki).getByRole('button', { name: 'Сбросить характеристики' }));
    await user.type(within(wiki).getByRole('spinbutton', { name: 'Госцена до, ₽' }), '800000');
    const car = within(wiki).getByRole('button', { name: 'Adel Rose J GTC' });
    await user.click(within(wiki).getByRole('button', { name: 'Список' }));
    expect(car).toHaveTextContent('С полным тюнингом 212 км/ч');
    await user.click(within(wiki).getByRole('button', { name: 'Сетка' }));
    expect(car).not.toHaveTextContent('С полным тюнингом');
  });
});

describe('the wiki’s home, articles and updates', () => {
  const openWiki = async () => {
    const app = await renderApp();
    await app.user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    return { ...app, wiki: await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 }) };
  };

  it('opens on its home: the articles, the latest update, the catalogs in four groups that lead to them', async () => {
    const { user, wiki } = await openWiki();
    for (const group of ['Транспорт', 'Персонаж', 'Имущество', 'Предметы и крафт']) expect(within(wiki).getByRole('region', { name: group })).toBeInTheDocument();
    expect(within(within(wiki).getByRole('group', { name: 'Быстрый переход' })).getByRole('button', { name: /^Статьи/ })).toHaveTextContent(/\d+ стат/);
    expect(within(within(wiki).getByRole('group', { name: 'Быстрый переход' })).getByRole('button', { name: /^Обновления/ })).toHaveTextContent(/Сборка/);
    await user.click(within(within(wiki).getByRole('region', { name: 'Персонаж' })).getByRole('button', { name: 'Причёски' }));
    expect(within(wiki).getByRole('heading', { name: /^Причёски/ })).toBeInTheDocument();
  });

  it('shows the articles by the wiki’s sections, and an article as written, with the pages seen on the home after', async () => {
    const { user, wiki } = await openWiki();
    await user.click(within(within(wiki).getByRole('group', { name: 'Быстрый переход' })).getByRole('button', { name: /^Статьи/ }));
    for (const section of ['Подготовка', 'Начало игры', 'Работы', 'Фракции']) expect(within(wiki).getByRole('region', { name: section })).toBeInTheDocument();
    const sections = within(within(wiki).getByRole('group', { name: 'Разделы статей' }));
    await user.click(sections.getByRole('button', { name: /^Фракции/ }));
    await user.click(within(within(wiki).getByRole('region', { name: 'Фракции' })).getByRole('button', { name: 'МВД' }));
    const page = within(wiki).getByRole('article', { name: 'МВД' });
    expect(page).toHaveTextContent('Министерство внутренних дел');
    expect(page).toHaveTextContent(/мин чтения/);
    expect(within(page).getByRole('navigation', { name: 'Оглавление статьи' })).toBeInTheDocument();
    await user.click(within(page).getByRole('button', { name: /Статьи/ }));
    expect(within(wiki).queryByRole('region', { name: 'Подготовка' })).not.toBeInTheDocument();
    await user.click(within(within(wiki).getByRole('navigation', { name: 'Разделы вики' })).getByRole('button', { name: 'Главная' }));
    expect(within(within(wiki).getByRole('region', { name: 'Вы смотрели' })).getByRole('button', { name: 'МВД' })).toBeInTheDocument();
  });

  it('lists the updates with what each added, changed and fixed', async () => {
    const { user, wiki } = await openWiki();
    await user.click(within(within(wiki).getByRole('group', { name: 'Быстрый переход' })).getByRole('button', { name: /^Обновления/ }));
    const list = within(wiki).getByRole('list', { name: 'Обновления' });
    const bundled = (await import('../data/wiki.json')).default as unknown as WikiData;
    const update = bundled.entries.find((entry) => entry.catalog === 'updates' && entry.counts);
    expect(update).toBeDefined();
    const button = within(list).getAllByRole('button').find((item) => item.textContent?.includes(update!.title));
    expect(button).toBeDefined();
    for (const [kind, label] of [['added', 'добавлено'], ['changed', 'изменено'], ['fixed', 'исправлено']] as const) {
      const count = update!.counts?.[kind];
      if (count) expect(button).toHaveTextContent(`${label} ${count}`);
    }
  });
});

describe('a newer wiki without a new version of the app', () => {
  const newer = async () => {
    const bundled = (await import('../data/wiki.json')).default as unknown as WikiData;
    const entry = { ...bundled.entries.find((e) => e.catalog === 'vehicles')!, id: 'vehicles:fresh-car', title: 'Свежая машина' };
    const data: WikiData = { ...bundled, takenAt: '2099-01-01T00:00:00.000Z', entries: [entry, ...bundled.entries] };
    return { text: JSON.stringify(data), manifest: JSON.stringify({ format: WIKI_FORMAT, takenAt: data.takenAt, count: data.entries.length }) };
  };

  it('is downloaded when the repository has one, kept for the next launch, and shown', async () => {
    const { text, manifest } = await newer();
    const { platform, user } = await renderApp({ platform: { remote: { [WIKI_MANIFEST_URL]: manifest, [WIKI_URL]: text } } });
    await user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    await user.click(within(within(wiki).getByRole('navigation', { name: 'Разделы вики' })).getByRole('button', { name: /^Транспорт/ }));
    expect(await within(wiki).findByRole('button', { name: 'Свежая машина' }, { timeout: 5000 })).toBeInTheDocument();
    expect(platform.state.laws.get('wiki')).toBe(text);
  });

  it('is not downloaded with the app\'s updates off, nor when it is no newer, nor taken broken', async () => {
    const { text, manifest } = await newer();
    const off = await renderApp({ settings: { [AUTO_KEY]: false }, platform: { remote: { [WIKI_MANIFEST_URL]: manifest, [WIKI_URL]: text } } });
    await off.user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    expect(off.platform.calls.some((c) => c.method === 'download' && String(c.args[0]).includes('wiki'))).toBe(false);

    expect(readWiki(text)).toBeDefined();
    expect(readWiki(text.replace('"tags":[', '"tags":null,"x":['))).toBeUndefined();
    expect(readWiki(JSON.stringify({ ...JSON.parse(text), format: 99 }))).toBeUndefined();
    expect(readWiki('not json')).toBeUndefined();
  });
});

describe('earning on the wiki: the jobs and the calculators (data of the wiki)', () => {
  const openWiki = async () => {
    const app = await renderApp();
    await app.user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    return { ...app, wiki: await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 }) };
  };

  it('lists the jobs a level opens, filters them by the law, and keeps the level', async () => {
    const { user, wiki, platform } = await openWiki();
    const jobs = within(wiki).getByRole('region', { name: 'Работы' });
    const open = () => within(within(jobs).getByRole('list', { name: 'Доступно' })).getAllByRole('button').map((b) => b.querySelector('.wiki__jobs-name')?.textContent);
    expect(open()).toEqual(expect.arrayContaining(['Шахтёр', 'Строитель', 'Собиратель']));
    expect(open()).not.toContain('Дальнобойщик');
    await user.click(within(jobs).getByRole('combobox', { name: 'Мой уровень' }));
    await user.click(screen.getByRole('option', { name: '10+' }));
    expect(open()).toContain('Дальнобойщик');
    expect(platform.settings.get('wiki.level')).toBe(10);
    await user.click(within(jobs).getByRole('radio', { name: 'Нелегальные' }));
    expect(open().sort()).toEqual(['Грабитель', 'Закладчик', 'Угонщик']);
  });

  it('counts a recipe for as many as wanted: the batches, every ingredient, the time', async () => {
    const { user, wiki } = await openWiki();
    await user.type(within(wiki).getByRole('searchbox', { name: 'Поиск по вики' }), 'картофель фри');
    // The dish is an item too: the recipe's card is the one under «Рецепты».
    await user.click((await within(wiki).findAllByRole('button', { name: 'Картофель Фри' })).find((card) => card.textContent?.includes('Рецепты'))!);
    const calc = within(wiki).getByRole('region', { name: 'Калькулятор' });
    const wanted = within(calc).getByRole('textbox', { name: 'Сколько нужно' });
    await user.clear(wanted);
    await user.type(wanted, '35');
    expect(calc).toHaveTextContent('4 раза · выйдет 40 шт. · 12 ч');
    expect(within(within(calc).getByRole('list', { name: 'Понадобится' })).getByText('Картошка').parentElement).toHaveTextContent('× 12');
  });
});

describe('the shifts at a job (earning, part two)', () => {
  const openMiner = async (settings: Record<string, unknown> = {}) => {
    const app = await renderApp({ settings });
    await app.user.click(screen.getByRole('button', { name: 'Вики Russia Online' }));
    const wiki = await screen.findByRole('region', { name: 'Вики' }, { timeout: 5000 });
    const jobs = within(wiki).getByRole('region', { name: 'Работы' });
    await app.user.click(within(jobs).getByText('Шахтёр'));
    return { ...app, wiki };
  };
  afterEach(() => vi.restoreAllMocks());

  it('times a shift and says what it paid an hour; kept on this computer, sent nowhere unless sharing is on', async () => {
    const sent = vi.fn(async (_url: string) => new Response('{"jobs":{}}'));
    vi.stubGlobal('fetch', sent);
    const { user, wiki, platform } = await openMiner();
    const start = Date.now();
    await user.click(within(wiki).getByRole('button', { name: 'Начать смену' }));
    vi.spyOn(Date, 'now').mockReturnValue(start + 90 * 60_000);
    await user.click(within(wiki).getByRole('button', { name: 'Закончить смену' }));
    await user.type(within(wiki).getByRole('textbox', { name: 'Заработано за смену, ₽' }), '60000{Enter}');
    expect(within(wiki).getByRole('status')).toHaveTextContent('Смена записана: Шахтёр — 40 000 ₽/ч');
    expect(platform.settings.get('earn.shifts')).toEqual([expect.objectContaining({ job: 'Шахтёр', server: 'tverskoi', earned: 60000 })]);
    expect(within(wiki).getByText(/У меня:/).parentElement).toHaveTextContent('У меня: 40 000 ₽/ч (1 смена)');
    expect(sent.mock.calls.some(([url]) => String(url).endsWith('/v1/earnings'))).toBe(false);
    vi.unstubAllGlobals();
  });

  it('saves the balance difference locally and shows it in the shift history', async () => {
    const sent = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"jobs":{}}'));
    vi.stubGlobal('fetch', sent);
    const { user, wiki, platform } = await openMiner({ 'earn.share': true });
    await user.type(within(wiki).getByRole('textbox', { name: 'Баланс до смены, ₽' }), '500000');
    await user.click(within(wiki).getByRole('button', { name: 'Начать смену' }));
    const endedAt = Date.now() + 80 * 60_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(endedAt);
    await user.click(within(wiki).getByRole('button', { name: 'Закончить смену' }));
    clock.mockReturnValue(endedAt + 10 * 60_000);
    await user.type(within(wiki).getByRole('textbox', { name: 'Баланс после смены, ₽' }), '560000{Enter}');
    expect(within(wiki).getByText(/Смена записана/)).toHaveTextContent('45 000 ₽/ч');
    expect(platform.settings.get('earn.shifts')).toEqual([expect.objectContaining({ endedAt, earned: 60000, fromBalance: true })]);
    expect(JSON.stringify(platform.settings.get('earn.shifts'))).not.toContain('500000');
    expect(sent.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    const toggleWiki = screen.getByRole('button', { name: 'Вики Russia Online' });
    await user.click(toggleWiki);
    expect(wiki).not.toBeInTheDocument();
    await user.click(toggleWiki);
    const reopened = within(await screen.findByRole('region', { name: 'Вики' }));
    await user.click(reopened.getByText('История смен · бета'));
    expect(await reopened.findByText(/по балансу/)).toHaveTextContent('60 000 ₽ · 45 000 ₽/ч');
    vi.unstubAllGlobals();
  });

  it('shares a finished shift when the player turned it on: the server, the job, minutes and sum — no nick', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') bodies.push(JSON.parse(String(init.body)));
      return new Response(String(url).includes('/v1/earnings?') ? '{"jobs":{"Шахтёр":{"median":42000,"low":30000,"high":50000,"shifts":130}}}' : '{"ok":true}');
    }));
    const { user, wiki } = await openMiner({ 'earn.share': true });
    expect(await within(wiki).findByText(/На сервере:/)).toHaveTextContent('На сервере: ≈ 42 000 ₽/ч (по 130 сменам)');
    const start = Date.now();
    await user.click(within(wiki).getByRole('button', { name: 'Начать смену' }));
    vi.spyOn(Date, 'now').mockReturnValue(start + 60 * 60_000);
    await user.click(within(wiki).getByRole('button', { name: 'Закончить смену' }));
    await user.type(within(wiki).getByRole('textbox', { name: 'Заработано за смену, ₽' }), '50000{Enter}');
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(Object.keys(bodies[0] as object).sort()).toEqual(['app', 'bonus', 'earned', 'job', 'minutes', 'server']);
    expect(bodies[0]).toMatchObject({ server: 'tverskoi', job: 'Шахтёр', minutes: 60, earned: 50000 });
    vi.unstubAllGlobals();
  });
});
