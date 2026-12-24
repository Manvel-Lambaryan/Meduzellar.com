import { z } from 'zod';

/** IANA zones this runtime knows, and UTC. */
const timeZones = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);

/** A workspace role. Only the owner assigns ADMIN; the owner role never moves (MA-DEC-040). */
export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export const workspaceLimits = {
  members: 500,
  pendingInvitations: 50,
  invitationDays: 7,
  auditPage: 50,
} as const;

const name = z
  .string()
  .transform((value) => value.normalize('NFC').trim())
  .pipe(z.string().min(2).max(80));

export const uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

export const createWorkspace = z.object({ name }).strict();

/** Only the fields sent change. Security and privacy policies are the owner's alone. */
export const workspacePatch = z
  .object({
    name: name.optional(),
    description: z
      .string()
      .transform((value) => value.normalize('NFC').trim())
      .pipe(z.string().max(500))
      .optional(),
    language: z.enum(['en']).optional(),
    region: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .optional(),
    timeZone: z
      .string()
      .max(64)
      .refine((zone) => timeZones.has(zone))
      .nullable()
      .optional(),
    invitePolicy: z.enum(['OWNER', 'ADMINS']).optional(),
    memberDirectory: z.enum(['MEMBERS', 'ADMINS']).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined));

export const invite = z
  .object({ email: z.string().min(3).max(320), role: z.enum(['ADMIN', 'MEMBER']) })
  .strict();

export const roleChange = z.object({ role: z.enum(['ADMIN', 'MEMBER']) }).strict();
