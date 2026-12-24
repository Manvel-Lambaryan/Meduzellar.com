/** Where an action goes and whom it means (MA-DEC-044). Pure, so Jest can test it. */
import { pageRoutes } from './routes';

export type PersonRef = { accountId: string; username: string; displayName: string };

/** An action as the API proposes it (apps/api/src/ai/tools/engine.ts). */
export type ServerAction = {
  id: string;
  tool: string;
  title: string;
  args: Record<string, unknown>;
  /** The person must say yes before it runs. */
  confirm: boolean;
  risk: 'low' | 'consequential';
  mayStartChat: boolean;
  /** The destination shows sample data. */
  sample: boolean;
};

const statuses = [
  'new', // proposed just now; runs when the answer finishes
  'idle', // not run: the assistant page was left first
  'running',
  'confirm', // waiting for the person's yes
  'choose', // waiting for the person to say who
  'done',
  'failed',
  'cancelled',
  'interrupted', // the page closed while it ran
] as const;
export type ActionStatus = (typeof statuses)[number];

export type TurnAction = ServerAction & {
  status: ActionStatus;
  /** What happened, in words. */
  note?: string | undefined;
  person?: PersonRef | undefined;
  /** People to choose from, or found. */
  people?: PersonRef[] | undefined;
  /** Going on also starts a chat, which the other person sees. */
  newChat?: boolean | undefined;
};

export type Source = { id: string; title: string };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPerson = (value: unknown): value is PersonRef =>
  record(value) &&
  typeof value.accountId === 'string' &&
  typeof value.username === 'string' &&
  typeof value.displayName === 'string';

/** An action received or stored; anything malformed is dropped. */
export function readAction(value: unknown): TurnAction | undefined {
  if (!record(value)) return undefined;
  const { id, tool, title, args, status } = value;
  if (typeof id !== 'string' || typeof tool !== 'string' || typeof title !== 'string') {
    return undefined;
  }
  if (!record(args)) return undefined;
  const people = Array.isArray(value.people) ? value.people.filter(isPerson) : undefined;
  return {
    id,
    tool,
    title,
    args,
    confirm: value.confirm === true || value.risk === 'consequential',
    risk: value.risk === 'consequential' ? 'consequential' : 'low',
    mayStartChat: value.mayStartChat === true,
    sample: value.sample === true,
    status: statuses.find((entry) => entry === status) ?? 'new',
    ...(typeof value.note === 'string' ? { note: value.note } : {}),
    ...(isPerson(value.person) ? { person: value.person } : {}),
    ...(people?.length ? { people } : {}),
    ...(value.newChat === true ? { newChat: true } : {}),
  };
}

export function readSources(value: unknown): Source[] {
  return Array.isArray(value)
    ? value
        .filter(
          (entry): entry is Source =>
            record(entry) && typeof entry.id === 'string' && typeof entry.title === 'string',
        )
        .map(({ id, title }) => ({ id, title }))
    : [];
}

/** How an action stands, as the model is told about it with a later question. */
export const outcomeOf = (status: ActionStatus) =>
  status === 'done'
    ? ('succeeded' as const)
    : status === 'failed' || status === 'cancelled'
      ? status
      : ('pending' as const);

/** After a reload nothing runs by itself: what had not finished says so. */
export const restored = (action: TurnAction): TurnAction =>
  action.status === 'new'
    ? { ...action, status: 'idle' }
    : action.status === 'running'
      ? { ...action, status: 'interrupted' }
      : action;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** The address a navigation action opens, or undefined for other actions. */
export function hrefFor(tool: string, args: Record<string, unknown>): string | undefined {
  switch (tool) {
    case 'navigate_to_page': {
      // Only an id of the list: not a name every object has, such as `constructor`.
      const page = text(args.page);
      return Object.hasOwn(pageRoutes, page) ? pageRoutes[page] : undefined;
    }
    case 'open_personal_profile':
      return pageRoutes['settings-profile'];
    case 'open_professional_profile':
      return pageRoutes['professional-profile'];
    case 'open_marketplace':
      return pageRoutes.marketplace;
    case 'search_marketplace':
      return (
        text(args.query) && `${pageRoutes.marketplace}?q=${encodeURIComponent(text(args.query))}`
      );
    case 'open_my_shop':
      return pageRoutes['my-shop'];
    case 'open_my_products':
      return pageRoutes['my-products'];
    case 'search_jobs':
      return (
        text(args.query) &&
        `${pageRoutes.search}?type=Jobs&q=${encodeURIComponent(text(args.query))}`
      );
    case 'open_messenger':
      return pageRoutes.messages;
    case 'open_calls':
      return pageRoutes.calls;
    case 'open_notifications':
      return pageRoutes.notifications;
    default:
      return undefined;
  }
}

/** Tools that act on one person, found through Messenger's own search. */
export const personTools: ReadonlySet<string> = new Set([
  'open_user_profile',
  'open_conversation',
  'prepare_message',
  'send_message',
  'initiate_call',
]);

const fold = (value: string) => value.normalize('NFKC').toLowerCase().trim();

/** Whether a chat partner is who was asked for, by part of the username or name. */
export function nameMatches(person: PersonRef, wanted: string): boolean {
  const needle = fold(wanted.replace(/^@/, ''));
  return Boolean(
    needle && (fold(person.username).includes(needle) || fold(person.displayName).includes(needle)),
  );
}

/**
 * The person meant by a name or username among search results: an exact username, else the
 * only exact name, else the only result. Otherwise the person chooses.
 */
export function matchPerson(
  people: readonly PersonRef[],
  wanted: string,
): { person: PersonRef } | { choose: PersonRef[] } | { none: true } {
  if (!people.length) return { none: true };
  const needle = fold(wanted.replace(/^@/, ''));
  const byUsername = people.find((person) => fold(person.username) === needle);
  if (byUsername) return { person: byUsername };
  const byName = people.filter((person) => fold(person.displayName) === needle);
  if (byName.length === 1) return { person: byName[0]! };
  if (people.length === 1) return { person: people[0]! };
  return { choose: people.slice(0, 5) };
}
