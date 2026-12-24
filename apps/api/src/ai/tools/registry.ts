/**
 * The only actions the assistant may propose (MA-DEC-044). A tool is a name, a strict input
 * schema and fixed rules; the web app performs it through the same services a person uses.
 * There is no tool that takes a URL, code, a query language or an address.
 */
import { z } from 'zod';

export type Audience = 'everyone' | 'office' | 'studio';
export type Risk = 'low' | 'consequential';

/**
 * Pages the assistant can open, by id. The web app has its own route for each id
 * (apps/web/src/app/(app)/ai/routes.ts); a test keeps the two lists the same.
 */
export const pages = {
  home: { title: 'Home' },
  assistant: { title: 'AI Assistant' },
  messages: { title: 'Messages' },
  calls: { title: 'Calls' },
  meetings: { title: 'Meetings', sample: true },
  marketplace: { title: 'Marketplace' },
  'my-shop': { title: 'My shop' },
  'my-products': { title: 'My products' },
  'seller-dashboard': { title: 'Seller dashboard', sample: true },
  'seller-orders': { title: 'Seller orders', sample: true },
  'seller-earnings': { title: 'Seller earnings', sample: true },
  network: { title: 'Network', sample: true },
  'network-discover': { title: 'Discover people', sample: true },
  'network-connections': { title: 'Connections', sample: true },
  'network-saved': { title: 'Saved in Network', sample: true },
  'professional-profile': { title: 'My profile', sample: true },
  'professional-profile-edit': { title: 'Edit my profile', sample: true },
  jobs: { title: 'Jobs', sample: true },
  'jobs-saved': { title: 'Saved jobs', sample: true },
  'job-applications': { title: 'My job applications', sample: true },
  recruiting: { title: 'Recruiting', sample: true },
  search: { title: 'Search', sample: true },
  notifications: { title: 'Notifications', sample: true },
  'settings-profile': { title: 'Profile settings' },
  'settings-account': { title: 'Account settings' },
  'settings-privacy': { title: 'Privacy settings' },
  'settings-security': { title: 'Security settings' },
  'settings-appearance': { title: 'Appearance settings' },
  'settings-notifications': { title: 'Notification settings' },
  'settings-connected': { title: 'Connected accounts' },
  'settings-language': { title: 'Language and region' },
  'settings-sessions': { title: 'Active sessions' },
  'settings-plan': { title: 'Plan' },
  'settings-help': { title: 'Help and support' },
  'office-workspace': { title: 'Office workspace', audience: 'office' },
  'office-members': { title: 'Workspace members', audience: 'office' },
  'privacy-policy': { title: 'Privacy policy' },
  terms: { title: 'Terms' },
  'ai-studio': { title: 'AI Studio', audience: 'studio' },
} as const satisfies Record<string, { title: string; sample?: true; audience?: Audience }>;

export type PageId = keyof typeof pages;
export const pageIds = Object.keys(pages) as [PageId, ...PageId[]];

const none = z.strictObject({});
const query = (max: number) => z.string().trim().min(1).max(max);
const person = z.string().trim().min(2).max(64);
const messageText = z.string().trim().min(1).max(2000);

export type ToolDefinition = {
  id: string;
  title: string;
  /** What the model is told the tool does. */
  description: string;
  input: z.ZodType;
  /** What the app reports back, in words. */
  output: string;
  risk: Risk;
  /** Consequential tools always ask for confirmation; others can be set to ask. */
  confirm: boolean;
  /** May ask before starting a chat that does not exist yet (the other person sees it). */
  mayStartChat?: boolean;
  audience: Audience;
  /** False when Meduzellar cannot do it yet; such a tool is never offered to the model. */
  available: boolean;
  /** The destination shows sample data. */
  sample?: boolean;
};

const low = (
  id: string,
  title: string,
  description: string,
  input: z.ZodType,
  output: string,
  extra: Partial<ToolDefinition> = {},
): ToolDefinition => ({
  id,
  title,
  description,
  input,
  output,
  risk: 'low',
  confirm: false,
  audience: 'everyone',
  available: true,
  ...extra,
});

const consequential = (
  id: string,
  title: string,
  description: string,
  input: z.ZodType,
  output: string,
  extra: Partial<ToolDefinition> = {},
): ToolDefinition => ({
  ...low(id, title, description, input, output, extra),
  risk: 'consequential',
  confirm: true,
});

const list: ToolDefinition[] = [
  low(
    'navigate_to_page',
    'Open a page',
    `Open a page of Meduzellar. Use a more specific tool when one fits. Pages: ${pageIds
      .map((id) => `${id} (${pages[id].title})`)
      .join(', ')}.`,
    z.strictObject({ page: z.enum(pageIds) }),
    'The page is open, or it could not be opened.',
  ),
  low(
    'open_personal_profile',
    'Open my personal profile',
    "Open the person's own profile and account information in Settings.",
    none,
    'Profile settings are open.',
  ),
  low(
    'open_professional_profile',
    'Open my profile',
    'Open the person\'s own "My profile" page.',
    none,
    'The profile page is open.',
    { sample: true },
  ),
  low(
    'open_marketplace',
    'Open the Marketplace',
    'Open the Marketplace of digital products.',
    none,
    'The Marketplace is open.',
  ),
  low(
    'search_marketplace',
    'Search the Marketplace',
    'Open the Marketplace filtered by words in product names, summaries, technologies or tags.',
    z.strictObject({ query: query(80) }),
    'Matching products are shown.',
  ),
  low(
    'open_my_shop',
    'Open my shop',
    "Open the person's own shop editor.",
    none,
    'The shop editor is open.',
  ),
  low(
    'open_my_products',
    'Open my products',
    "Open the person's own products for sale.",
    none,
    'The product list is open.',
  ),
  low(
    'search_jobs',
    'Search jobs',
    'Search job listings by role or skill. Jobs are sample listings for now; say so.',
    z.strictObject({ query: query(80) }),
    'Matching sample jobs are shown.',
    { sample: true },
  ),
  low(
    'search_people',
    'Find people',
    'Find people on Meduzellar Messenger by name or username.',
    z.strictObject({ query: person }),
    'Matching people are listed.',
  ),
  low(
    'open_user_profile',
    "Open someone's profile",
    "Show another person's public profile card, found by name or username.",
    z.strictObject({ person }),
    'The profile card is shown.',
  ),
  low(
    'open_messenger',
    'Open Messages',
    'Open the list of private chats.',
    none,
    'Messages are open.',
  ),
  low(
    'open_conversation',
    'Open a chat',
    'Open the private chat with a person, found by name or username.',
    z.strictObject({ person }),
    'The chat is open.',
    { mayStartChat: true },
  ),
  low('open_calls', 'Open Calls', 'Open the call history.', none, 'Calls are open.'),
  low(
    'open_notifications',
    'Open notifications',
    'Open the notifications page (sample entries for now).',
    none,
    'Notifications are open.',
    { sample: true },
  ),
  low(
    'change_theme',
    'Change the theme',
    'Switch the appearance: light, dark, midnight, or follow the device.',
    z.strictObject({ theme: z.enum(['light', 'dark', 'midnight', 'device']) }),
    'The theme has changed.',
  ),
  low(
    'prepare_message',
    'Draft a message',
    'Put a message draft in the chat with a person without sending it. The person sends it themselves.',
    z.strictObject({ person, text: messageText }),
    'The draft is in the message box, not sent.',
    { mayStartChat: true },
  ),
  consequential(
    'send_message',
    'Send a message',
    'Send a private message to a person. The app shows the message and asks for confirmation first.',
    z.strictObject({ person, text: messageText }),
    'Sent, cancelled or failed.',
  ),
  consequential(
    'initiate_call',
    'Start a voice call',
    'Start a one-to-one voice call with a person. The app asks for confirmation first.',
    z.strictObject({ person }),
    'The call started, was cancelled or failed.',
  ),
  consequential(
    'create_meeting',
    'Create a meeting',
    'Schedule a meeting.',
    z.strictObject({ title: query(120), startsAt: z.string().max(40).optional() }),
    'Not available.',
    { available: false },
  ),
];

export const tools: ReadonlyMap<string, ToolDefinition> = new Map(
  list.map((tool) => [tool.id, tool]),
);

/** The input schema in the JSON Schema subset function declarations use. */
export function parametersOf(tool: ToolDefinition): Record<string, unknown> {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== '$schema' && key !== 'additionalProperties')
        .map(([key, entry]) => [key, strip(entry)]),
    );
  };
  return strip(z.toJSONSchema(tool.input, { io: 'input' })) as Record<string, unknown>;
}
