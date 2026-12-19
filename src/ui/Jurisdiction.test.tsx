import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PACKS } from '../data/bundled';
import { createFakePlatform } from '../platform/fake';
import { PlatformProvider } from '../platform/PlatformContext';
import { ArticleView } from './ArticleView';
import { ResultRow } from './ResultRow';
import { articlePinCard } from './pinCards';

function find(server: string, number: string) {
  const document = PACKS[server].documents.find(d => d.id === 'uk')!;
  return { document, article: document.articles.find(a => a.number === number)! };
}

describe('criminal jurisdiction', () => {
  it.each([['9.5', 'Ф/Р'], ['9.6', 'Ф/Р/С'], ['9.7', 'Ф/Р/С']])('shows the source order for Кутузовский %s even with an empty part body', (number, tag) => {
    const hit = find('kutuzovskiy', number);
    render(<PlatformProvider platform={createFakePlatform()}>
      <ArticleView {...hit} backLabel="Назад" onBack={vi.fn()} favorite={false} onFavorite={vi.fn()} pinned={false} onPin={vi.fn()} />
      <ResultRow hit={hit} selected={false} onOpen={vi.fn()} />
    </PlatformProvider>);
    expect(within(screen.getByRole('article')).getByText(tag)).toBeVisible();
    expect(screen.getAllByText(tag)).toHaveLength(2);
    expect(articlePinCard(hit).heading).toContain('(' + tag + ')');
  });

  it.each([['tverskoi', '96'], ['arbatskiy', '264'], ['presnenskiy', '96']])('keeps different tags with their own parts on %s', (server, number) => {
    const hit = find(server, number);
    const [first, second] = hit.article.parts;
    const card = articlePinCard({ ...hit, part: second });
    expect(card.heading).toContain('ч. 2 (Р/Ф)');
    expect(card.lines[0]).toContain('1. (Р)');
    expect(card.lines[1]).toContain('2. (Р/Ф)');
    const { rerender } = render(<ResultRow hit={{ ...hit, part: first }} selected={false} onOpen={vi.fn()} />);
    expect(screen.getByText('Р')).toBeVisible();
    rerender(<ResultRow hit={{ ...hit, part: second }} selected={false} onOpen={vi.fn()} />);
    expect(screen.getByText('Р/Ф')).toBeVisible();
    expect(screen.queryByText('Р')).toBeNull();
  });

  it('omits the badge when no tag is supplied', () => {
    const hit = find('kutuzovskiy', '9.5');
    const part = { ...hit.article.parts[0], jurisdiction: undefined };
    const unmarked = { ...hit, article: { ...hit.article, parts: [part] } };
    render(<ResultRow hit={unmarked} selected={false} onOpen={vi.fn()} />);
    expect(screen.queryByTitle(/^Подследственность/)).toBeNull();
    expect(articlePinCard(unmarked).heading).not.toContain('(Ф/Р)');
  });
});
