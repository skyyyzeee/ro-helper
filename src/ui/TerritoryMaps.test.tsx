import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PRESNENSKIY_PACK } from '../data/bundled';
import { createFakePlatform } from '../platform/fake';
import { PlatformProvider } from '../platform/PlatformContext';
import { ArticleView } from './ArticleView';

it('opens both map supplements in the original territory law thread', () => {
  const document = PRESNENSKIY_PACK.documents.find(d => d.id === 'fz-territory')!;
  const platform = createFakePlatform();
  const open = vi.spyOn(platform, 'openExternal');
  render(<PlatformProvider platform={platform}>
    <ArticleView document={document} article={document.articles[0]} backLabel="Назад" onBack={vi.fn()}
      favorite={false} onFavorite={vi.fn()} pinned={false} onPin={vi.fn()} />
  </PlatformProvider>);
  for (const [index, post] of [159958, 159959].entries()) {
    fireEvent.click(screen.getByRole('button', { name: 'Часть ' + (index + 1) }));
    expect(open).toHaveBeenLastCalledWith(document.source.url + '#post-' + post);
  }
});
