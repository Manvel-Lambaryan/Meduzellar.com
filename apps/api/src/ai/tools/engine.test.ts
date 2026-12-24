import { ToolEngine, type Caller } from './engine.js';
import { pages, parametersOf, tools } from './registry.js';

const engine = new ToolEngine(undefined);
const person: Caller = { accountId: 'a', intent: 'USER', role: null };
const propose = (name: string, args: Record<string, unknown>, caller: Caller = person) =>
  engine.propose(caller, { name, args }, 'model', false);
const reason = async (...input: Parameters<typeof propose>) => {
  const proposal = await propose(...input);
  return proposal.ok ? 'OK' : proposal.reason;
};

test('consequential actions are always confirmed and missing features are never offered', async () => {
  for (const id of ['send_message', 'initiate_call']) {
    expect((await engine.policies()).get(id)).toMatchObject({ enabled: true, confirm: true });
  }
  expect((await engine.policies()).get('create_meeting')!.enabled).toBe(false);
  const declared = (await engine.declarations(person)).map((tool) => tool.name);
  expect(declared).not.toContain('create_meeting');
  expect(declared).toContain('navigate_to_page');
});

test('every declared tool takes a plain object of named values', () => {
  for (const tool of tools.values()) {
    const schema = parametersOf(tool) as { type: string; properties?: Record<string, unknown> };
    expect(schema.type).toBe('object');
    for (const name of Object.keys(schema.properties ?? {})) {
      expect(name).not.toMatch(/url|href|script|sql|command|code|path/i);
    }
  }
});

test('unknown, unavailable, invalid and forbidden calls are refused', async () => {
  expect(await reason('run_shell', { command: 'ls' })).toBe('UNKNOWN');
  expect(await reason('create_meeting', {})).toBe('UNAVAILABLE');
  expect(await reason('change_theme', { theme: 'neon' })).toBe('INVALID');
  expect(await reason('open_marketplace', { url: 'https://evil.example' })).toBe('INVALID');
  expect(await reason('navigate_to_page', { page: '/admin' })).toBe('INVALID');
  expect(await reason('navigate_to_page', { page: 'ai-studio' })).toBe('FORBIDDEN');
  expect(await reason('navigate_to_page', { page: 'office-members' })).toBe('FORBIDDEN');
  expect(
    await reason('navigate_to_page', { page: 'ai-studio' }, { ...person, role: 'viewer' }),
  ).toBe('OK');
  expect(
    await reason('navigate_to_page', { page: 'office-members' }, { ...person, intent: 'OFFICE' }),
  ).toBe('OK');
});

test('sample pages say so', async () => {
  const jobs = await propose('navigate_to_page', { page: 'jobs' });
  const market = await propose('navigate_to_page', { page: 'marketplace' });
  expect(jobs.ok && jobs.action.sample).toBe(true);
  expect(market.ok && market.action.sample).toBe(false);
  expect('sample' in pages.marketplace).toBe(false);
});
