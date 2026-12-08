import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { IdentityError } from '../identity/errors.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';
import { orphanedSpecializations, type ProfilePatch } from './rules.js';

export type OnboardingState = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED';

export type Profile = {
  onboardingState: OnboardingState;
  step: number;
  status: string | null;
  categories: string[];
  specializations: Array<{ code: string; level: string | null; primary: boolean }>;
  skills: string[];
  workArrangements: string[];
  employmentTypes: string[];
  openToWork: boolean;
  openToFreelance: boolean;
  openToCollaboration: boolean;
  /** 0 until the first save. */
  version: number;
};

const emptyProfile: Profile = {
  onboardingState: 'NOT_STARTED',
  step: 1,
  status: null,
  categories: [],
  specializations: [],
  skills: [],
  workArrangements: [],
  employmentTypes: [],
  openToWork: false,
  openToFreelance: false,
  openToCollaboration: false,
  version: 0,
};

const include = {
  specializations: { orderBy: { position: 'asc' } },
  skills: { orderBy: { position: 'asc' } },
} satisfies Prisma.ProfessionalProfileInclude;

type Row = Prisma.ProfessionalProfileGetPayload<{ include: typeof include }>;

function present(row: Row | null): Profile {
  if (!row) return emptyProfile;
  return {
    onboardingState: row.onboardingState as OnboardingState,
    step: row.step,
    status: row.status,
    categories: row.categories,
    specializations: row.specializations.map((item) => ({
      code: item.code,
      level: item.level,
      primary: item.isPrimary,
    })),
    skills: row.skills.map((item) => item.code),
    workArrangements: row.workArrangements,
    employmentTypes: row.employmentTypes,
    openToWork: row.openToWork,
    openToFreelance: row.openToFreelance,
    openToCollaboration: row.openToCollaboration,
    version: row.version,
  };
}

/**
 * A person's own professional profile. Every method takes the account id of the signed-in
 * actor, never one from the request, so there is no way to address another person's profile.
 */
export class ProfileService {
  constructor(private readonly database: Pick<OwnerDatabaseService, 'withOwner'>) {}

  private tx<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.database.withOwner('professional_network', (client: PrismaClient) =>
      client.$transaction(operation, { maxWait: 2500, timeout: 5000 }),
    );
  }

  async read(accountId: string): Promise<Profile> {
    return this.database.withOwner('professional_network', async (client) =>
      present(await client.professionalProfile.findUnique({ where: { accountId }, include })),
    );
  }

  /** Saves part of the profile if nobody changed it since `version`. */
  async save(accountId: string, version: number, patch: ProfilePatch): Promise<Profile> {
    return this.tx(async (tx) => {
      const row = await tx.professionalProfile.findUnique({ where: { accountId }, include });
      const current = present(row);
      if (current.version !== version) throw new IdentityError('STATE_CONFLICT');

      const categories = patch.categories ?? current.categories;
      const specializations = patch.specializations ?? current.specializations;
      if (orphanedSpecializations(categories, specializations).length) {
        throw new IdentityError('VALIDATION_FAILED', {
          fields: [{ field: 'specializations', code: 'CATEGORY_NOT_SELECTED' }],
        });
      }

      // Named one by one: nothing from the request reaches a column it was not meant for.
      const data = {
        onboardingState: current.onboardingState === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS',
        step: patch.step ?? current.step,
        status: patch.status !== undefined ? patch.status : current.status,
        categories,
        workArrangements: patch.workArrangements ?? current.workArrangements,
        employmentTypes: patch.employmentTypes ?? current.employmentTypes,
        openToWork: patch.openToWork ?? current.openToWork,
        openToFreelance: patch.openToFreelance ?? current.openToFreelance,
        openToCollaboration: patch.openToCollaboration ?? current.openToCollaboration,
      };
      if (!row) {
        // A concurrent first save fails on the primary key and answers 409.
        await tx.professionalProfile.create({ data: { accountId, ...data } });
      } else {
        const updated = await tx.professionalProfile.updateMany({
          where: { accountId, version },
          data: { ...data, version: { increment: 1 } },
        });
        if (updated.count !== 1) throw new IdentityError('STATE_CONFLICT');
      }

      if (patch.specializations) {
        await tx.profileSpecialization.deleteMany({ where: { accountId } });
        await tx.profileSpecialization.createMany({
          data: patch.specializations.map((item, position) => ({
            accountId,
            code: item.code,
            level: item.level,
            isPrimary: item.primary,
            position,
          })),
        });
      }
      if (patch.skills) {
        await tx.profileSkill.deleteMany({ where: { accountId } });
        await tx.profileSkill.createMany({
          data: patch.skills.map((code, position) => ({ accountId, code, position })),
        });
      }
      return present(
        await tx.professionalProfile.findUniqueOrThrow({ where: { accountId }, include }),
      );
    });
  }

  /** Finishes or skips onboarding. Skipping never undoes a completed profile. */
  async finish(accountId: string, action: 'complete' | 'skip'): Promise<Profile> {
    const state = action === 'complete' ? 'COMPLETED' : 'SKIPPED';
    return this.tx(async (tx) => {
      await tx.professionalProfile.createMany({
        data: [{ accountId, onboardingState: state }],
        skipDuplicates: true,
      });
      await tx.professionalProfile.updateMany({
        where: { accountId, onboardingState: { notIn: [state, 'COMPLETED'] } },
        data: { onboardingState: state, version: { increment: 1 } },
      });
      return present(
        await tx.professionalProfile.findUniqueOrThrow({ where: { accountId }, include }),
      );
    });
  }
}
