import { displayNameOf, usernameBase, usernameCandidates } from './profile-seed';
import { schemas, usernamePattern } from './rules';

describe('automatic Messenger profile (MA-DEC-027)', () => {
  test('the display name is the given and family name, cleaned', () => {
    expect(displayNameOf('Ani', 'Hakobyan')).toBe('Ani Hakobyan');
    expect(displayNameOf('  Tiko ', null)).toBe('Tiko');
    expect(displayNameOf(null, 'Петров')).toBe('Петров');
    expect(displayNameOf('A\u0000b\tc', 'd')).toBe('Abc d');
    expect(displayNameOf(null, null)).toBe('');
    expect(displayNameOf('x'.repeat(60), 'y'.repeat(60))).toHaveLength(64);
  });

  test('usernames come from Latin, Armenian and Russian names', () => {
    expect(usernameBase('Ani Hakobyan')).toBe('ani_hakobyan');
    expect(usernameBase('Աննա Հակոբյան')).toBe('anna_hakobyan');
    expect(usernameBase('Արուս')).toBe('arus');
    expect(usernameBase('Тико Петросян')).toBe('tiko_petrosyan');
    expect(usernameBase('José Müller')).toBe('jose_muller');
    expect(usernameBase('42 Tiko')).toBe('tiko');
  });

  test('nothing usable gives no base; candidates are always valid usernames', () => {
    expect(usernameBase('李')).toBeNull();
    expect(usernameBase('Al')).toBeNull();
    for (const name of ['李', 'Al', 'Ani Hakobyan', 'Աննա', 'x'.repeat(64)]) {
      const candidates = usernameCandidates(name);
      expect(candidates).toHaveLength(6);
      for (const candidate of candidates) expect(candidate).toMatch(usernamePattern);
    }
    expect(usernameCandidates('Ani Hakobyan')[0]).toBe('ani_hakobyan');
    expect(usernameCandidates('李')[0]).toMatch(/^user_\d+$/);
  });
});

describe('people search query', () => {
  const q = (value: string) => schemas.search.parse({ q: value }).q;

  test('one character is enough; case, "@" and spacing do not matter', () => {
    expect(q('T')).toBe('t');
    expect(q('tIkO')).toBe('tiko');
    expect(q(' @Tiko ')).toBe('tiko');
    expect(q('ՏԻԿՈ')).toBe('տիկո');
    expect(q('ТИКО')).toBe('тико');
    expect(q('Ani   Hakobyan')).toBe('ani hakobyan');
  });

  test('empty, control characters, long text and malformed cursors are refused', () => {
    for (const value of ['', '   ', '@', 'a\u0000', 'x'.repeat(65)])
      expect(schemas.search.safeParse({ q: value }).success).toBe(false);
    for (const cursor of ['5:abc', 'tiko', '1:Ab', `1:${'a'.repeat(40)}`])
      expect(schemas.search.safeParse({ q: 'tik', cursor }).success).toBe(false);
    expect(schemas.search.safeParse({ q: 'tik', cursor: '3:tiko_1' }).success).toBe(true);
  });
});
