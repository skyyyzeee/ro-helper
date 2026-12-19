import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TVERSKOI_PACK } from '../data/bundled';
import { renderApp } from '../test/renderApp';

type User = Awaited<ReturnType<typeof renderApp>>['user'];

const search = () => screen.getByRole('searchbox', { name: 'Поиск по законам' });
const menu = () => screen.getByRole('dialog', { name: 'Все документы' });
const queryMenu = () => screen.queryByRole('dialog', { name: 'Все документы' });
const filter = () => within(menu()).getByRole('textbox', { name: 'Фильтр документов' });
const groups = () => within(menu()).getAllByRole('group').filter((g) => g.getAttribute('aria-label') !== 'Виды документов');
const documentRows = () => within(menu()).getAllByRole('button').filter((b) => b.classList.contains('doc-row'));
const results = () => within(screen.getByRole('list', { name: 'Результаты поиска' })).getAllByRole('listitem');

async function openMenu(user: User) {
  await user.click(screen.getByRole('button', { name: 'Все документы' }));
}

async function pick(user: User, name: RegExp) {
  await openMenu(user);
  await user.click(within(menu()).getAllByRole('button', { name })[0]);
}

describe('documents menu', () => {
  it('lists the server’s documents by kind with their article counts, the filter taking the cursor', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    expect(filter()).toHaveFocus();
    expect(groups().map((g) => g.getAttribute('aria-label'))).toEqual([
      'Кодексы и Конституция',
      'Федеральные конституционные законы',
      'Федеральные законы',
      'Законы Москвы',
      'Уставы организаций',
      'Правила проекта',
    ]);
    expect(documentRows()).toHaveLength(TVERSKOI_PACK.documents.length);
    expect(documentRows().slice(0, 3).map((row) => row.textContent)).toEqual([
      'КонституцияКонституция РО117',
      'УКУголовный кодекс170',
      'КоАПКодекс об административных правонарушениях152',
    ]);
    const tags = within(menu()).getByRole('group', { name: 'Виды документов' });
    expect(within(tags).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Все', 'Кодексы', 'ФКЗ', 'ФЗ', 'Москва', 'Уставы', 'Правила']);
  });

  it('lists the project rules under their tag', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    await user.click(within(menu()).getByRole('button', { name: 'Правила' }));
    expect(documentRows().map((row) => row.textContent)).toEqual([
      'ПравилаОсновные правила проекта99',
      'ПравилаПравила государственных организаций114',
      'ПравилаПравила криминальных организаций53',
      'ПравилаПравила для лидеров фракций41',
      'ПравилаПравила военного положения20',
      'ПравилаПравила перехвата поставок63',
      'ПравилаПравила ограблений и похищений53',
      'ПравилаПравила ограбления бизнесов14',
      'ПравилаПравила ограбления банков19',
      'ПравилаПравила захвата цехов и дилеров15',
      'ПравилаПравила войны за территорию31',
      'ПравилаПравила нападения и обороны Форта35',
      'ПравилаСерверные правила: Форт, AirDrop3',
      'ПравилаПравила предвыборной гонки28',
      'ПравилаПравила проверки на стороннее ПО14',
      'ПравилаФорумные правила42',
    ]);
  });

  it('shows one kind with its tag', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    await user.click(within(menu()).getByRole('button', { name: 'ФКЗ' }));
    expect(groups().map((g) => g.getAttribute('aria-label'))).toEqual(['Федеральные конституционные законы']);
    expect(documentRows().map((row) => row.textContent)).toEqual([
      '1-ФКЗО Правительстве21',
      '2-ФКЗО Государственной Думе35',
      '3-ФКЗО вводимых правовых режимах14',
      '4-ФКЗО судебной системе и судопроизводстве132',
      '5-ФКЗО Совете Безопасности13',
      'ФКЗО Конституционном Собрании9',
    ]);
  });

  it('puts the organisation’s documents first, in its order', async () => {
    const { user } = await renderApp({ profile: { organization: 'gibdd' } });
    await openMenu(user);
    const [own] = groups();
    expect(own).toHaveAccessibleName('ГИБДД · ваша организация');
    expect(within(own).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'ПДДПравила дорожного движения123',
      'КоАПКодекс об административных правонарушениях152',
      '15-ФЗОб организации дорожного движения7',
      'УставУстав ГИБДД118',
      '6-ФЗО полиции32',
      'ПоложениеО порядке учреждения и упразднения отделов в органах внутренних дел20',
    ]);

    // With a filter or a tag the list is by kind only.
    await user.type(filter(), 'кодекс');
    expect(groups().map((g) => g.getAttribute('aria-label'))).toEqual(['Кодексы и Конституция']);
  });

  it('has no organisation group without an organisation', async () => {
    const { user } = await renderApp({ profile: { organization: 'none' } });
    await openMenu(user);
    expect(groups()[0]).toHaveAccessibleName('Кодексы и Конституция');
  });

  it('gives the Следственный комитет its laws and all six regulations', async () => {
    const { user } = await renderApp({ profile: { organization: 'sk' } });
    await openMenu(user);
    const [own] = groups();
    expect(own).toHaveAccessibleName('Следственный комитет · ваша организация');
    expect(within(own).getAllByRole('button')).toHaveLength(8);
  });

  it('filters by name or badge', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    await user.type(filter(), 'коап');
    expect(documentRows()).toHaveLength(1);
    await user.clear(filter());
    await user.type(filter(), '6-фз');
    expect(documentRows().map((row) => row.textContent)).toEqual([
      '6-ФЗО полиции32',
      '16-ФЗО собраниях, митингах и шествиях13',
      '16-ФЗО Федеральной службе войск национальной гвардии36',
    ]);
    await user.clear(filter());
    await user.type(filter(), 'устав города');
    expect(documentRows().map((row) => row.textContent)).toEqual(['МоскваУстав города Москвы21']);
    await user.clear(filter());
    await user.type(filter(), 'регламент');
    expect(documentRows().map((row) => row.textContent)).toEqual(['РегламентВнутренний регламент сотрудников ФСО67', 'РегламентРегламент Государственной Думы54']);
    await user.clear(filter());
    await user.type(filter(), 'кулинария');
    expect(within(menu()).getByRole('status', { name: 'Ничего не найдено' })).toHaveTextContent('Нет документа «кулинария»');
  });

  it('offers every kind when none of the kind picked has that name (roadmap 1В)', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    await user.click(within(within(menu()).getByRole('group', { name: 'Виды документов' })).getByRole('button', { name: 'Уставы' }));
    await user.type(filter(), '6-фз');
    const why = within(menu()).getByRole('status', { name: 'Ничего не найдено' });
    expect(why).toHaveTextContent('Нет документа «6-фз» среди «Уставы»');
    await user.click(within(why).getByRole('button', { name: 'во всех видах · 3' }));
    expect(documentRows()).toHaveLength(3);
  });

  it('closes with Esc, the cross or the documents navigation button, handing the cursor back to the search', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    await user.keyboard('{Escape}');
    expect(queryMenu()).not.toBeInTheDocument();
    expect(search()).toHaveFocus();

    await openMenu(user);
    await user.click(within(menu()).getByRole('button', { name: 'Закрыть меню' }));
    expect(queryMenu()).not.toBeInTheDocument();

    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Все документы' }));
    expect(queryMenu()).not.toBeInTheDocument();
  });

  it('reopens on the current document: one row filled and outlined, the mouse moving the fill', async () => {
    const { user } = await renderApp({ profile: { organization: 'gibdd' } });
    await pick(user, /^КоАП/);
    await openMenu(user);
    const selected = () => documentRows().filter((row) => row.classList.contains('doc-row--selected'));
    const current = () => documentRows().filter((row) => row.getAttribute('aria-current') === 'true');
    expect(selected()).toHaveLength(1);
    expect(current()).toEqual(selected());
    expect(selected()[0]).toHaveTextContent('КоАП');

    // Rows: ПДД, КоАП, 15-ФЗ, Устав ГИБДД, 6-ФЗ, Положение об отделах of ГИБДД, then Конституция, УК, КоАП… of the codes.
    await user.hover(documentRows()[7]);
    expect(selected()).toEqual([documentRows()[7]]);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByRole('button', { name: /только в КоАП/ })).toBeInTheDocument();
  });

  it('picks a document with ↓ and Enter', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(queryMenu()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /только в УК/ })).toBeInTheDocument();
    expect(search()).toHaveFocus();
  });
});

describe('searching one document', () => {
  it('shows its table of contents by chapter, and ↑↓ and → go through it', async () => {
    const { user } = await renderApp();
    await pick(user, /^УКУголовный кодекс/);

    expect(search()).toHaveAttribute('placeholder', 'Поиск: Уголовный кодекс');
    expect(screen.getByText('170 статей')).toBeInTheDocument();
    const toc = screen.getByLabelText('Оглавление: Уголовный кодекс');
    const [first] = within(toc).getAllByRole('region');
    expect(within(first).getByRole('heading')).toHaveTextContent('Глава 1. Задачи и принципы Уголовного кодекса России Онлайн');
    expect(within(toc).getAllByRole('region', { name: /^Глава / }).length).toBeGreaterThan(10);

    await user.keyboard('{ArrowDown}{ArrowRight}');
    expect(screen.getByRole('article')).toHaveAccessibleName(/^Статья 2\. /);
    await user.click(screen.getByRole('button', { name: 'Оглавление' }));
    expect(screen.getByLabelText('Оглавление: Уголовный кодекс')).toBeInTheDocument();
  });

  it('searches only in it, unless the query names another code', async () => {
    const { user } = await renderApp();
    await pick(user, /^КоАП/);
    await user.type(search(), '8');
    expect(new Set(results().map((row) => row.textContent?.slice(0, 4)))).toEqual(new Set(['КоАП']));
    expect(screen.getByText('Кодекс об административных правонарушениях')).toBeInTheDocument();

    await user.clear(search());
    await user.type(search(), 'ук 87');
    expect(results()[0]).toHaveTextContent('УКст. 87 ч. 1');
  });

  it('steps back with Esc: the query, then the document', async () => {
    const { user } = await renderApp();
    await pick(user, /^КоАП/);
    await user.type(search(), '8.6');
    await user.keyboard('{Escape}');
    expect(search()).toHaveValue('');
    expect(screen.getByLabelText('Оглавление: Кодекс об административных правонарушениях')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: /только в КоАП/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Избранное' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Недавние' })).toBeInTheDocument();
  });

  it('takes the document off with Backspace in an empty field or with its cross', async () => {
    const { user } = await renderApp();
    await pick(user, /^ПДД/);
    await user.keyboard('{Backspace}');
    expect(screen.queryByRole('button', { name: /только в ПДД/ })).not.toBeInTheDocument();

    await pick(user, /^ПДД/);
    await user.click(screen.getByRole('button', { name: /только в ПДД/ }));
    expect(search()).toHaveAttribute('placeholder', 'Номер или слова: 65, коап 9.8, кража');
  });
});

describe('document catalogue search', () => {
  it('counts distinct documents and restores the full catalogue when clearing the filter', async () => {
    const { user } = await renderApp({ profile: { organization: 'gibdd' } });
    await openMenu(user);
    const count = () => within(menu()).getByRole('status', { name: 'Результат фильтра документов' });
    expect(documentRows().length).toBeGreaterThan(65);
    expect(count()).toHaveTextContent('Документов: ' + TVERSKOI_PACK.documents.length);
    await user.type(filter(), 'коап');
    expect(count()).toHaveTextContent('Документов: 1');
    await user.click(within(menu()).getByRole('button', { name: 'Очистить фильтр документов' }));
    expect(filter()).toHaveValue('');
    expect(filter()).toHaveFocus();
    expect(count()).toHaveTextContent('Документов: ' + TVERSKOI_PACK.documents.length);
  });

  it('finds words in any order and a law number without a hyphen, then opens it with Enter', async () => {
    const { user } = await renderApp();
    await openMenu(user);
    await user.type(filter(), 'полиции 6ФЗ');
    expect(documentRows()).toHaveLength(1);
    expect(documentRows()[0]).toHaveTextContent('6-ФЗО полиции');
    await user.keyboard('{Enter}');
    expect(queryMenu()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /только в 6-ФЗ/ })).toBeInTheDocument();
  });
});
