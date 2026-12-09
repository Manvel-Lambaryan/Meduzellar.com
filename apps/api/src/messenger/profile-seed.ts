/**
 * The public Messenger profile an ACTIVE account gets automatically (MA-DEC-027): its display
 * name is the name the person gave at registration, its username is derived from that name.
 * Pure functions; the service stores the result and retries another username on a conflict.
 */
import { randomInt } from 'node:crypto';
import { usernamePattern } from './rules.js';

// prettier-ignore
const armenian: Record<string, string> = {
  ա: 'a', բ: 'b', գ: 'g', դ: 'd', ե: 'e', զ: 'z', է: 'e', ը: 'y', թ: 't', ժ: 'zh',
  ի: 'i', լ: 'l', խ: 'kh', ծ: 'ts', կ: 'k', հ: 'h', ձ: 'dz', ղ: 'gh', ճ: 'ch', մ: 'm',
  յ: 'y', ն: 'n', շ: 'sh', ո: 'o', չ: 'ch', պ: 'p', ջ: 'j', ռ: 'r', ս: 's', վ: 'v',
  տ: 't', ր: 'r', ց: 'ts', ւ: 'v', փ: 'p', ք: 'k', օ: 'o', ֆ: 'f', և: 'ev',
};
// prettier-ignore
const cyrillic: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

/** "Ani", "Hakobyan" → "Ani Hakobyan": NFC, single spaces, no control characters, ≤ 64. */
export function displayNameOf(givenName: string | null, familyName: string | null): string {
  return (
    [givenName, familyName]
      .map((part) => (part ?? '').normalize('NFC'))
      .join(' ')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 64)
      .trim()
  );
}

/** Latin letters for a name in any of the supported scripts; other letters are dropped. */
function latin(text: string): string {
  // Armenian «ու» is one sound, "u"; letter by letter it would read "ov".
  return [...text.toLowerCase().replace(/ու/g, 'u')]
    .map((char) => armenian[char] ?? cyrillic[char] ?? char)
    .join('')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
}

/** "Աննա Հակոբյան" → "anna_hakobyan"; null when nothing usable is left. ≤ 26 characters. */
export function usernameBase(displayName: string): string | null {
  const slug = latin(displayName)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[0-9_]+/, '')
    .slice(0, 26)
    .replace(/_+$/, '');
  return slug.length >= 3 && usernamePattern.test(slug) ? slug : null;
}

/** The usernames to try, in order: the base itself, then the base with a short number. */
export function usernameCandidates(displayName: string, attempts = 6): string[] {
  const base = usernameBase(displayName) ?? 'user';
  const candidates = base === 'user' ? [] : [base];
  while (candidates.length < attempts) candidates.push(`${base}_${randomInt(1000, 100000)}`);
  return candidates;
}
