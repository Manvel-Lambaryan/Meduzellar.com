import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { IdentityError } from '../identity/errors.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';
import { orphanedSpecializations, type ProfilePatch } from './rules.js';
import { levels, skills, specializations, statuses, type Term } from './taxonomy.js';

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
  /** MA-DEC-034: whether Messenger shows the shared summary to other people. */
  shareInMessenger: boolean;
  /** D10: whether Network shows it; independent of Messenger's consent. */
  shareInNetwork: boolean;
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
  shareInMessenger: false,
  shareInNetwork: false,
  version: 0,
};

/** A taxonomy term as other people see it: its code and English label. */
export type SharedTerm = { code: string; label: string };

/**
 * The part of a professional profile its owner chose to show in Messenger (MA-DEC-034):
 * status, specializations with level, and skills. Never work preferences or availability.
 */
export type SharedProfessional = {
  status: SharedTerm | null;
  specializations: Array<SharedTerm & { level: SharedTerm | null; primary: boolean }>;
  skills: SharedTerm[];
};

const labelled = (terms: readonly Term[]) => {
  const byCode = new Map(terms.map((term) => [term.code, term.labels.en]));
  return (code: string | null): SharedTerm | null => {
    const label = code ? byCode.get(code) : undefined;
    return code && label ? { code, label } : null;
  };
};
const statusTerm = labelled(statuses);
const levelTerm = labelled(levels);
const specializationTerm = labelled(specializations);
const skillTerm = labelled(skills);

/** At most this many skills leave the profile in a shared summary. */
const sharedSkills = 12;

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
    shareInMessenger: row.shareInMessenger,
    shareInNetwork: row.shareInNetwork,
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

  /**
   * The shared summaries of the given accounts: only profiles whose owner switched sharing on
   * (MA-DEC-034); everyone else is simply absent. The caller decides who may ask (Messenger
   * asks only for people the viewer may see).
   */
  async sharedSummaries(
    accountIds: readonly string[],
    /** Where it will be shown: each surface has its own consent (D10). */
    surface: 'messenger' | 'network' = 'messenger',
  ): Promise<Map<string, SharedProfessional>> {
    if (!accountIds.length) return new Map();
    const rows = await this.database.withOwner('professional_network', (client) =>
      client.professionalProfile.findMany({
        where: {
          accountId: { in: [...accountIds] },
          ...(surface === 'network' ? { shareInNetwork: true } : { shareInMessenger: true }),
        },
        include,
      }),
    );
    return new Map(
      rows.map((row) => [
        row.accountId,
        {
          status: statusTerm(row.status),
          specializations: row.specializations.flatMap((item) => {
            const term = specializationTerm(item.code);
            return term ? [{ ...term, level: levelTerm(item.level), primary: item.isPrimary }] : [];
          }),
          skills: row.skills.flatMap((item) => skillTerm(item.code) ?? []).slice(0, sharedSkills),
        },
      ]),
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
        shareInMessenger: patch.shareInMessenger ?? current.shareInMessenger,
        shareInNetwork: patch.shareInNetwork ?? current.shareInNetwork,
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
