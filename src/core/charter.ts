import type { Article, LawDocument, ServerPack } from './model';

/**
 * «Устав отдела»: a short digest of an organisation's charter — its ranks, who is above, how to address a senior,
 * the hours and the penalties. Written once from the charter text, every line names the points it is taken from,
 * so the player opens the charter itself; a charter edited since the digest is flagged instead of trusted.
 */
export type CharterKind = 'ranks' | 'chain' | 'address' | 'hours' | 'penalties';

export interface CharterSection {
  kind: CharterKind;
  /** The charter the section is taken from, by its id in the server's pack. */
  document: string;
  /** Its points: «15.1», «II/1», or an exact article id when the forum repeats a number within a chapter. */
  points: string[];
  /** A rank table may precede the chapter's first numbered point. */
  chapterTable?: string;
  /** A list: the ranks from the lowest, the penalties from the mildest. */
  items?: string[];
  text?: string;
}

export interface CharterDigest {
  /** Source text reviewed for each digest; catches undated forum edits. */
  sources?: Record<string, string>;
  /** When each charter was last edited on the forum when the digest was written. */
  edited: Record<string, string>;
  organizations: Record<string, CharterSection[]>;
}

export const CHARTER_TITLES: Record<CharterKind, string> = {
  ranks: 'Звания снизу вверх',
  chain: 'Кто над вами',
  address: 'Обращение к старшему',
  hours: 'Рабочее время',
  penalties: 'Взыскания',
};

/** The article of a point: «15.1», or «II/1» — point 1 of chapter II. */
export function pointArticle(document: LawDocument, point: string): Article | undefined {
  const exact = document.articles.find((article) => article.id === point);
  if (exact) return exact;
  const [chapter, number] = point.includes('/') ? point.split('/') : [undefined, point];
  const found = document.articles.filter((a) => a.number === number && (chapter === undefined || a.chapter === chapter));
  return found.length === 1 ? found[0] : undefined;
}

export interface CharterCard extends CharterSection {
  source: LawDocument;
  articles: Article[];
  table?: string[];
  /** The charter was edited after the digest was written: the card may be out of date. */
  stale: boolean;
}

/** The digest of an organisation's charter on this server, each section with the charter and points it rests on. */
export function charterCards(pack: ServerPack, digest: CharterDigest | undefined, organization: string | undefined): CharterCard[] {
  if (!digest || !organization) return [];
  const cards: CharterCard[] = [];
  for (const section of digest.organizations[organization] ?? []) {
    const source = pack.documents.find((d) => d.id === section.document);
    if (!source) continue;
    const articles = section.points.map((point) => pointArticle(source, point)).filter((a): a is Article => !!a);
    const reviewedHash = digest.sources?.[source.id];
    const table = section.chapterTable ? source.chapters.find(c => c.number === section.chapterTable)?.preface : undefined;
    const stale = (!!section.chapterTable && !table?.length) || source.source.availability === 'unavailable' || source.source.lastEdited !== digest.edited[source.id] ||
      !!(reviewedHash && source.source.contentHash && reviewedHash !== source.source.contentHash);
    cards.push({ ...section, source, articles, table, stale });
  }
  return cards;
}
