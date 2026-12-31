import { z } from 'zod';
import {
  categories,
  employmentTypes,
  levels,
  limits,
  skills,
  specializations,
  statuses,
  workArrangements,
  type Term,
} from './taxonomy.js';

const code = (terms: readonly Term[]) => {
  const known = new Set(terms.filter((term) => term.active).map((term) => term.code));
  return z
    .string()
    .max(64)
    .refine((value) => known.has(value));
};

const unique = (values: readonly string[]) => new Set(values).size === values.length;
const codes = (terms: readonly Term[], max: number) => z.array(code(terms)).max(max).refine(unique);

/** Strict: unknown fields (for example an account id) are refused, never ignored. */
export const profilePatch = z
  .object({
    status: code(statuses).nullable(),
    categories: codes(categories, limits.categories),
    specializations: z
      .array(
        z
          .object({
            code: code(specializations),
            level: code(levels).nullable(),
            primary: z.boolean(),
          })
          .strict(),
      )
      .max(limits.specializations)
      .refine((list) => unique(list.map((item) => item.code)))
      .refine((list) => list.filter((item) => item.primary).length <= 1),
    skills: codes(skills, limits.skills),
    workArrangements: codes(workArrangements, workArrangements.length),
    employmentTypes: codes(employmentTypes, employmentTypes.length),
    openToWork: z.boolean(),
    openToFreelance: z.boolean(),
    openToCollaboration: z.boolean(),
    /** MA-DEC-034: show status, specializations and skills in Messenger. */
    shareInMessenger: z.boolean(),
    /** D10: the same details on Network surfaces; a separate choice. */
    shareInNetwork: z.boolean(),
    step: z.number().int().min(1).max(5),
  })
  .partial()
  .strict();

export const onboardingAction = z.object({ action: z.enum(['complete', 'skip']) }).strict();

export type ProfilePatch = z.infer<typeof profilePatch>;

const categoryOf = new Map(specializations.map((item) => [item.code, item.category]));

/** Every selected specialization must belong to a selected category. */
export function orphanedSpecializations(
  selectedCategories: readonly string[],
  selected: ReadonlyArray<{ code: string }>,
): string[] {
  const chosen = new Set(selectedCategories);
  return selected
    .map((item) => item.code)
    .filter((item) => !chosen.has(categoryOf.get(item) ?? ''));
}
