import { professionalProfileEnabled } from './enabled.js';
import { orphanedSpecializations, profilePatch } from './rules.js';
import { categories, skillGroups, skills, specializations, statuses } from './taxonomy.js';

const codes = (terms: ReadonlyArray<{ code: string }>) => terms.map((term) => term.code);

describe('professional taxonomy', () => {
  it('has unique, machine-readable codes that fit their columns', () => {
    for (const terms of [categories, specializations, skills, skillGroups, statuses]) {
      expect(new Set(codes(terms)).size).toBe(terms.length);
      for (const code of codes(terms)) expect(code).toMatch(/^[a-z0-9-]{1,64}$/);
    }
  });

  it('links every specialization and skill to a known parent', () => {
    for (const item of specializations) expect(codes(categories)).toContain(item.category);
    for (const item of skills) {
      for (const group of item.groups) expect(codes(skillGroups)).toContain(group);
    }
  });

  it('offers Other in every category', () => {
    for (const category of codes(categories)) {
      expect(codes(specializations)).toContain(`${category}-other`);
    }
  });

  it('keeps a specialization inside its category', () => {
    expect(orphanedSpecializations(['software'], [{ code: 'ai-engineer' }])).toEqual([
      'ai-engineer',
    ]);
    expect(orphanedSpecializations(['ai-ml'], [{ code: 'ai-engineer' }])).toEqual([]);
  });

  it('accepts an empty selection and refuses unknown fields', () => {
    expect(profilePatch.safeParse({ categories: [], skills: [] }).success).toBe(true);
    expect(profilePatch.safeParse({ role: 'ADMIN' }).success).toBe(false);
  });
});

describe('B-03a switch', () => {
  it('is off unless asked for and never runs in production', () => {
    expect(professionalProfileEnabled({}, true)).toBe(false);
    expect(professionalProfileEnabled({ PROFESSIONAL_PROFILE_ENABLED: '1' }, true)).toBe(true);
    expect(() =>
      professionalProfileEnabled({ PROFESSIONAL_PROFILE_ENABLED: '1' }, false),
    ).toThrow();
    expect(() =>
      professionalProfileEnabled(
        { PROFESSIONAL_PROFILE_ENABLED: '1', NODE_ENV: 'production' },
        true,
      ),
    ).toThrow();
  });
});
