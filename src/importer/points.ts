import type { Article, Chapter, Note, Point } from '../core/model';
import { cleanLines, type ParsedLaw, type ParseIssue } from './lawText';

/**
 * Charters, regulations and project rules written as numbered points instead of articles:
 * «Глава I. Общие положения» / «1.1. Текст» (уставы), «1. Текст» (положения СК), or no chapters at all
 * and «1.1 Текст | Demorgan 60 минут» under unnumbered section titles (правила проекта).
 * Every point, at any depth, is an article of its own — or, with `subpoints: 'list'`, a point at the third level
 * (5.1.1) is an item of its point's list (5.1), its lines joined into one.
 */

export interface PointsOptions {
  subpoints?: 'list';
  /** Restore point boundaries lost between adjacent sentences in a copied forum post. */
  joinedPoints?: boolean;
  /** «titles»: within a chapter, a capitalised title right after a finished sentence is a sub-heading too. */
  subheadings?: 'titles';
  /**
   * «numbered»: a «1. …» line is a point even where the charter also has «5.1» ones — its chapters, numbered on
   * their own, are what groups them (ФСБ Арбатского since 7 October: «1.», «2.», «5.1», «5.1.1» in each chapter).
   */
  points?: 'numbered';
  /**
   * A pattern for chapter title lines the usual marks miss: «^[IVX]+\. » takes «I. Общие положения» (mixed case,
   * no «Глава») for chapter I, so the bare «1.» points under it stay its points (Правила воздушного пространства).
   */
  headings?: string;
}

/** Joins a line to the text before it: a heading without a full stop («Замечание (устное)») gets one. */
const joinLine = (text: string, line: string) => (/[.:;,!?—–-]$/.test(text) ? `${text} ${line}` : `${text}. ${line}`);

/** «Глава I. …», «ГЛАВА 2. …», «Глава I | …», «Раздел II. …». */
const CHAPTER = /^(?:Глава|Раздел)\s+([IVXLC]+|\d+)\s*(?:[.|•]\s*(.*))?$/i;
/** «1. ОБЩИЕ ПОЛОЖЕНИЯ БОЛЬНИЦЫ», «I. ОБЩИЕ ПОЛОЖЕНИЯ» (СК Кутузовского): a numbered heading in capitals. */
const CAPS_CHAPTER = /^(\d+|[IVXLC]+)\.\s+([^a-zа-яё]{3,80})$/;
/**
 * «1.1. …», «1.1 …», «1.1 | …», «1. …», «Статья 1.1. …» (МВД Тверского), «- 3.1. …» (ФСБ Арбатского) — a bare
 * «15 – …» is no point.
 */
const POINT = /^(?:-\s+)?(?:Статья\s+)?(\d{1,3}\.\d{1,3}(?:\.\d{1,3})*\.?|\d{1,3}\.)(?:\s+\|?\s*|\s*\|\s*)(\S.*)$/;
const ITEM = /^([а-яё]|\d+)\)\s+(.*)$/;
/** «2. Обязанности лидера»: in project rules written in «1.1» points, the title of the section numbered 2.
 *  Also «1.Общее положение.» — no space after the number and a full stop at the end (ch-news Тверского);
 *  a digit after the dot («2.14 …») is a point, not a title. */
const NUMBERED_SECTION = /^(\d{1,2})\.(?:\s+|(?=[^\s\d]))([^.;!?]{2,80}?)\s*\.?:?$/;
/**
 * «Примечание: …», «➤ Исключение к п.5.42.: …», «Пояснение: …» — and «Наказание: Строгий выговор» on the line under
 * a point, where the charters of Арбатский and Кутузовский write what Тверской puts after «|».
 */
const NOTE = /^➤?\s*(Примечани[ея]|Пояснени[ея]|Исключени[ея]|Дополнени[ея]|Наказани[ея]|Пример)[^:]{0,40}:\s*(.*)$/i;
const TOC = /^(?:Оглавление|Содержание)$/i;
const JUNK = /^(?:Нажмите, чтобы раскрыть\.\.\.|Спойлер:.*|\.)$/;
/** The signature of the head of the СК at the end of its regulations. */
const SIGNATURE = /^Председатель$/;
/** «Часть 1. Отдел собственной безопасности (ОСБ)»: a sub-heading inside a chapter (МВД Тверского). */
const PART = /^Часть\s+\d+\.\s+[^.;]{2,80}$/;
/** «| Генерал | Начальник МВД |»: a row of a table, which the app shows as «Генерал — Начальник МВД». */
const TABLE_ROW = /^\|(.+\|.+)\|$/;
const tableRow = (line: string) => line.replace(TABLE_ROW, (_, cells: string) => cells.split('|').map((cell) => cell.trim()).join(' — '));
/** A short line that reads as a title: no sentence end, not a list item. */
const TITLE_LIKE = /^[^•\-—・\d][^.;,]{2,69}$/;

const ROMAN: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const romanValue: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };

/** «XIV» → 14, «3» → 3. */
function ordinal(number: string): number {
  if (/^\d+$/.test(number)) return Number(number);
  const digits = [...number.toUpperCase()].map((ch) => romanValue[ch] ?? 0);
  return digits.reduce((sum, value, i) => sum + (value < (digits[i + 1] ?? 0) ? -value : value), 0);
}

function toRoman(n: number): string {
  let out = '';
  for (const [value, letters] of ROMAN) while (n >= value) (out += letters), (n -= value);
  return out;
}

/**
 * Ids stay unique: where numbers repeat, they carry the chapter (8-ФЗ numbers articles again in each chapter);
 * a number written twice in one chapter (ГИБДД 4.2.1) takes its place in the order: `…-4.2.1~2`.
 */
export function uniqueIds(articles: Article[], documentId: string, issues: ParseIssue[] = []): void {
  const numbers = articles.map((a) => a.number);
  if (new Set(numbers).size === numbers.length) return;
  const seen = new Map<string, number>();
  // The issues found while parsing name the article by its old id; they must follow it, or a manual
  // fix keyed by the final id would never resolve them.
  const renamed = new Map<string, string>();
  for (const a of articles) {
    const id = `${documentId}-${a.chapter ?? '0'}-${a.number}`;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    const next = n > 1 ? `${id}~${n}` : id;
    renamed.set(a.id, next);
    a.id = next;
  }
  for (const issue of issues) {
    const next = issue.article && renamed.get(issue.article);
    if (next) issue.article = next;
  }
}

/** «Примечания» → «Примечание». */
const noteLabel = (word: string) => {
  const w = word.toLowerCase();
  return w.startsWith('пример') ? 'Пример' : w.charAt(0).toUpperCase() + w.slice(1, -1) + 'е';
};

export function parsePointsText(text: string, documentId: string, options: PointsOptions = {}): ParsedLaw {
  const lines = cleanLines(options.joinedPoints ? text.replace(/([.!?;])(?=\d+\.\d+\.\s+[А-ЯЁ])/g, '$1\n') : text);
  const chapters: Chapter[] = [];
  const articles: Article[] = [];
  const header: string[] = [];
  const footer: string[] = [];
  const issues: ParseIssue[] = [];
  const headings = options.headings ? new RegExp(options.headings) : undefined;
  const namedChapter = (line: string) => (headings?.test(line) ? line.match(/^([IVXLC]+|\d+)\.\s+(.*)$/) : null);
  const explicitChapters = lines.some((line) => CHAPTER.test(line) || CAPS_CHAPTER.test(line) || !!namedChapter(line));
  // «РАЗДЕЛ I» over «ГЛАВА I…» (Положение о структуре ВС Тверского): the sections hold the chapters, not stand for them.
  // Only where chapters outnumber sections: one «ГЛАВА 3» among seven «Раздел» (Армия Кутузовского) is a slip.
  const count = (pattern: RegExp) => lines.filter((line) => pattern.test(line)).length;
  const sections = count(/^раздел\s/i);
  const sectionsOverChapters = sections > 0 && count(/^глава\s/i) > sections;
  let section: string | undefined;
  // Where points are «1.1», a bare «1.» is an item of a list inside a point (МВД: «1. Генерал»).
  const dotted = lines.some((line) => /^\d+\.\d+/.test(line));
  let chapter: Chapter | undefined;
  let group: string | undefined;
  let article: Article | undefined;
  let note: Note | undefined;
  /** With sub-points as a list: the item being written, to which its following lines are joined. */
  let item: Point | undefined;
  let ended = false;
  const filled = new Set<Chapter>();
  /** Project rules: section titles written as «2. Название», by the section's number. */
  const sectionTitles = new Map<string, string>();
  const chapterOf = new Map<Article, Chapter>();

  /**
   * Title-like lines at the end of the last point, which belong to what follows it; within a chapter, only
   * «…:» and «Часть 1. …» sub-headings; with `subheadings: 'titles'`, also one capitalised title right after a finished
   * sentence or a numbered line («Отделы МВД» under «- Подполковник полиции МВД;», «Субординация» under «18. Генерал»).
   * Elsewhere such a line is the point's own («Строгий выговор 2/3»).
   */
  const popTitles = (colonOnly: boolean): string[] => {
    const popped: string[] = [];
    const parts = article?.parts ?? [];
    while (parts.length > 1) {
      const last = parts[parts.length - 1];
      const part = PART.test(last.text);
      const afterSentence = options.subheadings === 'titles' && !popped.length && /^[А-ЯЁ]/.test(last.text) && /[.;!?]$|^\d+\.\s/.test(parts[parts.length - 2].text);
      if (last.number || last.points.length || !(part || TITLE_LIKE.test(last.text))) break;
      if (colonOnly && !part && !afterSentence && !last.text.endsWith(':')) break;
      popped.unshift(parts.pop()!.text);
    }
    return popped;
  };

  /**
   * Project rules: the title of the section a point opens, among the last lines of the point before it —
   * «Игровые чаты» / «Запрещено нарушение общих положений игрового чата:» (a sub-heading) /
   * «Методы расправы» / «Захват территории — способ …» (the section's introduction).
   */
  const popSectionTitle = (): { title: string; subheading?: string; preface: string[] } => {
    const parts = article?.parts ?? [];
    let start = parts.length;
    while (start > 1 && parts.length - start < 3 && !parts[start - 1].number && !parts[start - 1].points.length) start--;
    const at = parts.slice(start).findIndex((p) => TITLE_LIKE.test(p.text));
    if (at === -1) return { title: '', preface: [] };
    const [title, ...rest] = parts.splice(start + at).map((p) => p.text);
    const subheading = rest[0]?.endsWith(':') && TITLE_LIKE.test(rest[0]) ? rest.shift()!.replace(/:$/, '') : undefined;
    return { title: title.replace(/:$/, ''), subheading, preface: rest };
  };

  for (const raw of lines) {
    const line = tableRow(raw);
    let m: RegExpMatchArray | null;
    if (ended) {
      footer.push(line);
      continue;
    }
    if (JUNK.test(line) || TOC.test(line) || /^[━─═✚⚕\s]+$/.test(line)) continue;
    if (SIGNATURE.test(line) && article) {
      ended = true;
      footer.push(line);
      continue;
    }
    if (sectionsOverChapters && /^раздел\s/i.test(line) && (m = line.match(CHAPTER))) {
      section = `Раздел ${m[1]}. ${(m[2] ?? '').replace(/\.$/, '')}`.trim();
      continue;
    }
    // «ГЛАВА» with its number and title lost on the forum (ФСБ Арбатского, IX): the chapter after the last one.
    const last = /^глава$/i.test(line) ? chapters.at(-1)?.number : undefined;
    const bare = last && (/^\d+$/.test(last) ? String(ordinal(last) + 1) : toRoman(ordinal(last) + 1));
    if (bare || (m = line.match(CHAPTER)) || (m = line.match(CAPS_CHAPTER)) || (m = namedChapter(line))) {
      chapter = {
        number: bare || (/^\d+$/.test(m![1]) ? String(Number(m![1])) : m![1]),
        title: bare ? '' : (m![2] ?? '').replace(/\.$/, ''),
        ...(/^раздел/i.test(line) ? { kind: 'section' as const } : {}),
        ...(section ? { section } : {}),
        preface: [],
      };
      chapters.push(chapter);
      group = undefined;
      article = undefined;
      note = undefined;
      item = undefined;
      continue;
    }
    if (!explicitChapters && dotted && (m = line.match(NUMBERED_SECTION))) {
      sectionTitles.set(m[1], m[2]);
      continue;
    }
    if ((m = line.match(POINT)) && (!dotted || options.points === 'numbered' || m[1].includes('.', m[1].indexOf('.') + 1) || /^\d+\.\d/.test(m[1]))) {
      const number = m[1].replace(/\.$/, '');
      if (options.subpoints === 'list' && article && number.startsWith(`${article.number}.`)) {
        item = { marker: number, text: m[2] };
        article.parts[article.parts.length - 1].points.push(item);
        note = undefined;
        continue;
      }
      item = undefined;
      if (!explicitChapters) {
        // Project rules: the chapter is the point's first number, titled by the line before its first point.
        const first = number.split('.')[0];
        if (chapter?.number !== first && sectionTitles.has(first)) {
          // Titled by its own «2. Название» line: the lines before the point stay with the point before it.
          chapter = { number: first, title: sectionTitles.get(first)!, kind: 'section', preface: [] };
          chapters.push(chapter);
          group = undefined;
        } else if (chapter?.number !== first) {
          const { title, subheading, preface } = popSectionTitle();
          // The rules call them sections: «р. 11, п. 4».
          chapter = { number: first, title, kind: 'section', preface };
          chapters.push(chapter);
          group = subheading;
        }
      }
      const subheading = popTitles(true).at(-1);
      if (subheading) group = subheading.replace(/:$/, '');
      // «ГЛАВА II …» / «Обязанности сотрудника» / «Статья 2.1»: the title under the chapter's heading is its first group's.
      if (options.subheadings === 'titles' && !article && chapter?.preface.length === 1 && TITLE_LIKE.test(chapter.preface[0])) group = chapter.preface.pop();
      // A charter's point 4.1 opens chapter IV even where only the table of contents names it (ГИБДД);
      // only the next chapter, so a point numbered out of place (8.2 inside IV) stays where it stands.
      const first = Number(number.split('.')[0]);
      if (explicitChapters && number.includes('.') && chapter && first === ordinal(chapter.number) + 1) {
        const own = [...chapters].reverse().find((c) => ordinal(c.number) === first);
        if (own) {
          chapter = own;
          group = undefined;
        }
      }
      const [body, ...punishment] = m[2].split(/\s+\|\s+/);
      article = { id: `${documentId}-${number}`, number, title: '', chapter: chapter?.number, parts: [{ text: body, points: [] }], notes: [] };
      if (group) article.group = group;
      if (punishment.length) article.notes.push({ label: 'Наказание', text: punishment.join(' | ') });
      articles.push(article);
      if (chapter) {
        filled.add(chapter);
        chapterOf.set(article, chapter);
      }
      note = undefined;
      continue;
    }
    if (!article) {
      if (chapter) chapter.preface.push(line);
      else header.push(line);
      continue;
    }
    if ((m = line.match(NOTE))) {
      note = { label: noteLabel(m[1]), text: m[2] };
      article.notes.push(note);
      item = undefined;
      continue;
    }
    if (item) {
      item.text = joinLine(item.text, line);
      continue;
    }
    if ((m = line.match(ITEM))) {
      article.parts[article.parts.length - 1].points.push({ marker: m[1], text: m[2] });
      note = undefined;
      continue;
    }
    // A plain line: continues an open note, unless it reads as a title (the next section's), otherwise a paragraph.
    if (note && !TITLE_LIKE.test(line)) note.text = `${note.text} ${line}`.trim();
    else {
      note = undefined;
      article.parts.push({ text: line, points: [] });
    }
  }

  // Project rules: the first section's title is the last line before the first point.
  if (!explicitChapters && chapters[0] && !chapters[0].title && header.length && TITLE_LIKE.test(header.at(-1)!)) {
    chapters[0].title = header.pop()!.replace(/:$/, '');
  }

  // A table of contents lists the chapters before they come: those empty copies go. What is left
  // follows its points, so a chapter known only from the contents (ГИБДД IV–X) stands in its place;
  // a chapter of text alone, with no points (ВС Тверского: «ГЛАВА I. ОБЩИЕ ПОЛОЖЕНИЯ»), comes before the next one that has.
  const firstPoint = (c: Chapter) => articles.findIndex((a) => chapterOf.get(a) === c);
  // The last line of the contents runs into the charter's own title («Глава 14. Премирование», «УСТАВ БОЛЬНИЦЫ»):
  // that title is the header's, not the copy's.
  const withText = chapters.filter((c, i) => {
    if (filled.has(c) || !chapters.slice(i + 1).some((later) => later.number === c.number)) return true;
    header.push(...c.preface);
    return false;
  });
  const order = (c: Chapter, i: number) => {
    if (filled.has(c)) return firstPoint(c);
    const next = c.preface.length ? withText.slice(i + 1).find((later) => filled.has(later)) : undefined;
    return next ? firstPoint(next) : Number.MAX_SAFE_INTEGER;
  };
  const kept = withText
    .map((c, i) => ({ c, order: order(c, i), i }))
    .sort((a, b) => a.order - b.order || a.i - b.i)
    .map(({ c }) => c);

  // Two filled chapters with one number (a typo: «Раздел II» twice) are told apart by their points.
  const seen = new Set<string>();
  for (const c of kept) {
    if (seen.has(c.number) && filled.has(c)) {
      const own = articles.filter((a) => chapterOf.get(a) === c);
      const first = Number(own[0]?.number.split('.')[0]);
      const number = /^[IVXLC]+$/i.test(c.number) && first ? toRoman(first) : String(first || c.number);
      if (!seen.has(number)) {
        c.number = number;
        for (const a of own) a.chapter = number;
      }
    }
    seen.add(c.number);
  }

  // A title-like point immediately followed by a point of the same number is that point's sub-heading, not a
  // point of its own (МВД Кутузовского: «9.8. Понятие и цели служебной проверки» over «9.8. Служебная проверка — …»,
  // backlog 08). Two full-text points with one number — a forum typo — stay side by side, told apart by uniqueIds.
  // Unlike TITLE_LIKE, a comma is fine: «Права сотрудника, в отношении которого проводится проверка».
  const looksLikeHeading = (text: string) => /^[^•\-—・\d]/.test(text) && text.length <= 70 && !/[.;!?]/.test(text.replace(/:$/, ''));
  for (let i = 0; i < articles.length - 1; i++) {
    const [heading, point] = [articles[i], articles[i + 1]];
    if (heading.number !== point.number || heading.chapter !== point.chapter) continue;
    if (heading.notes.length || heading.parts.length !== 1) continue;
    const only = heading.parts[0];
    if (only.number || only.points.length || !looksLikeHeading(only.text)) continue;
    point.group = only.text.replace(/:$/, '');
    articles.splice(i, 1);
    i--;
  }

  uniqueIds(articles, documentId, issues);
  return { chapters: kept, articles, header, footer, issues };
}
