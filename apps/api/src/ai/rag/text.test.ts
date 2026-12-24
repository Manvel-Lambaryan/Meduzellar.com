import { cleanText, detectLanguage, normalizeQuestion, searchTerms } from './text.js';

test('cleaned text has Unix line ends, no control characters and no runs of blank lines', () => {
  expect(cleanText('\uFEFFOne \r\n\u0007Two\t\n\n\n\nThree\u0000\uFFFD ')).toBe(
    'One\nTwo\n\nThree',
  );
});

test('a question is reduced to its words, keeping Armenian words whole', () => {
  expect(normalizeQuestion("  What's  the PRICE?! ")).toBe('whats the price');
  expect(normalizeQuestion('Ի՞նչ է Meduzellar-ը։')).toBe('ինչ է meduzellar ը');
});

test('search terms skip stop words in the three languages', () => {
  expect(searchTerms('What are the fees of my shop?')).toEqual(['fees', 'shop']);
  expect(searchTerms('Как мне открыть мой магазин')).toEqual(['открыть', 'магазин']);
  expect(searchTerms('Ինչպես բացել իմ խանութը')).toEqual(['բացել', 'խանութը']);
});

test.each([
  ['Take me to Marketplace.', 'en'],
  ['Բացիր իմ պրոֆիլը։', 'hy'],
  ['Գտիր React Developer-ի աշխատանք։', 'hy'],
  ['Միացրու Midnight Theme-ը։', 'hy'],
  ['Открой настройки Marketplace', 'ru'],
  ['1234 ?', 'en'],
])('%s is written in %s', (text, language) => {
  expect(detectLanguage(text)).toBe(language);
});
