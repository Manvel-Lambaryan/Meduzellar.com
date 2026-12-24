/** Text handling shared by extraction, chunking, search and approved answers. */
import { createHash } from 'node:crypto';

export const sha256Hex = (value: string | Buffer): string =>
  createHash('sha256').update(value).digest('hex');

/** Readable text: Unix line ends, no control characters, no runs of blank lines. */
export function cleanText(value: string): string {
  return (
    value
      .normalize('NFC')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      // Control characters other than tab and newline, and the replacement character.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\uFFFD]/g, '')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/** A question reduced to its words: no case, punctuation or extra spaces. */
export function normalizeQuestion(value: string): string {
  return (
    value
      .normalize('NFKC')
      .toLowerCase()
      // Apostrophes, and the Armenian marks written inside a word (՚ ՛ ՜ ՞ ՟), join letters.
      .replace(/['’\u055A-\u055C\u055E\u055F]/g, '')
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      .trim()
  );
}

const stopWords = new Set(
  (
    'a an and are as at be but by can do does for from how i in is it its me my of on or so ' +
    'that the this to was we what when where which who why will with you your about ' +
    'а без в вы да для до и из или как к ли мне мой на не но о об он она они от по при с со ' +
    'так то ты у что это я ' +
    'ես դու նա մենք դուք նրանք է եմ ես ենք եք են էի և ու կամ բայց որ ինչ ինչպես ինչու որտեղ ' +
    'մեջ համար այս այդ այն իմ քո նաև կա չէ մի էլ դա սա'
  ).split(' '),
);

/** Up to twelve meaningful words of a question, without duplicates. */
export function searchTerms(question: string): string[] {
  const words = normalizeQuestion(question).split(' ');
  return [...new Set(words.filter((word) => word.length > 1 && !stopWords.has(word)))].slice(0, 12);
}

/** A word's start, so inflected forms (магазинов, shops) still match. */
export const termPrefix = (term: string): string =>
  term.length >= 5 ? term.slice(0, Math.max(4, term.length - 2)) : term;

/** The script most letters are in: the language a question is written in. */
export function detectLanguage(value: string): 'en' | 'hy' | 'ru' {
  const count = (pattern: RegExp) => (value.match(pattern) ?? []).length;
  const hy = count(/\p{Script=Armenian}/gu);
  const ru = count(/\p{Script=Cyrillic}/gu);
  const en = count(/\p{Script=Latin}/gu);
  if (hy > 0 && hy >= ru && hy * 3 >= en) return 'hy';
  if (ru > 0 && ru * 3 >= en) return 'ru';
  return 'en';
}
