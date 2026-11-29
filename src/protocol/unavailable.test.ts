import { expect, it } from 'vitest';
import { ARBATSKIY_PACK as pack } from '../data/bundled';
import { labelSources, packInScope } from './sources';
import { sourcesBlock } from './context';
import { parseAnswer } from './answer';
import { validateAnswer } from './validate';

it('retains an unavailable forum snapshot for reading but never treats it as a current AI authority', () => {
  const document = pack.documents.find((doc) => doc.id === 'ch-fsb-usb')!;
  expect(document.source.availability).toBe('unavailable');
  expect(document.articles.length).toBeGreaterThan(0);
  for (const scope of ['law', 'mixed'] as const) expect(packInScope(pack, scope).documents.some((doc) => doc.id === document.id)).toBe(false);
  const source = labelSources([{ document, article: document.articles[0] }]);
  expect(sourcesBlock(source)).not.toContain('C1');
  const legacyDocument = { ...document, source: { ...document.source, availability: undefined } };
  const legacy = labelSources([{ document: legacyDocument, article: document.articles[0] }]);
  const answer = parseAnswer(JSON.stringify({ situation: 'Проверка сотрудника', norms: [{ source: 'C1', ref: 'Положение', fit: 'direct', why: 'полномочия' }], verdict: { answer: 'yes', text: 'Проверка законна', sources: ['C1'] } }));
  const checked = validateAnswer(pack, legacy, answer, 'law');
  expect(checked.status).not.toBe('confirmed');
  expect(checked.norms[0].hit).toBeUndefined();
  expect(checked.needsReview).toBe(true);
  expect(checked.issues.join(' ')).toContain('актуальность источника не подтверждена');
});
