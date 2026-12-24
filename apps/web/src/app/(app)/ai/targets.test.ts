import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageRoutes } from './routes';
import {
  hrefFor,
  matchPerson,
  nameMatches,
  outcomeOf,
  personTools,
  readAction,
  readSources,
  restored,
  type PersonRef,
} from './targets';

// The API's registry is read as text: the web app must not import server code.
const registry = readFileSync(
  join(__dirname, '../../../../../api/src/ai/tools/registry.ts'),
  'utf8',
);
const block = registry.slice(
  registry.indexOf('export const pages = {'),
  registry.indexOf('} as const satisfies'),
);
const pageIds = [...block.matchAll(/^ {2}'?([a-z-]+)'?: \{ title: /gm)].map((match) => match[1]!);
const toolIds = [...registry.matchAll(/^ {2}(low|consequential)\(\n {4}'([a-z_]+)',/gm)].map(
  (match) => match[2]!,
);

const appDirectory = join(__dirname, '../..');

/** Whether the path has a page, looking through route groups such as `(app)`. */
function hasPage(directory: string, segments: string[]): boolean {
  if (!segments.length && existsSync(join(directory, 'page.tsx'))) return true;
  return readdirSync(directory, { withFileTypes: true }).some((entry) => {
    if (!entry.isDirectory()) return false;
    if (/^\(.+\)$/.test(entry.name)) return hasPage(join(directory, entry.name), segments);
    return entry.name === segments[0] && hasPage(join(directory, entry.name), segments.slice(1));
  });
}

test('knows the same pages as the API, and each one exists', () => {
  expect(pageIds.length).toBeGreaterThan(30);
  expect(Object.keys(pageRoutes).sort()).toEqual([...pageIds].sort());
  const missing = Object.values(pageRoutes).filter(
    (route) => !hasPage(appDirectory, route.split(/[?#]/)[0]!.split('/').filter(Boolean)),
  );
  expect(missing).toEqual([]);
});

test('can perform every action the API offers', () => {
  expect(toolIds).toContain('send_message');
  const elsewhere = new Set(['change_theme', 'search_people', 'create_meeting']);
  const unhandled = toolIds.filter(
    (tool) =>
      !elsewhere.has(tool) &&
      !personTools.has(tool) &&
      !hrefFor(tool, { page: 'home', query: 'react' }),
  );
  expect(unhandled).toEqual([]);
});

test('builds addresses only from known pages and encodes searches', () => {
  expect(hrefFor('navigate_to_page', { page: 'marketplace' })).toBe('/marketplace');
  expect(hrefFor('navigate_to_page', { page: '/admin' })).toBeUndefined();
  expect(hrefFor('navigate_to_page', { page: 'constructor' })).toBeUndefined();
  expect(hrefFor('search_jobs', { query: 'React & Node #1' })).toBe(
    '/search?type=Jobs&q=React%20%26%20Node%20%231',
  );
  expect(hrefFor('search_marketplace', { query: '  ' })).toBeFalsy();
  expect(hrefFor('send_message', {})).toBeUndefined();
});

const person = (username: string, displayName: string): PersonRef => ({
  accountId: username,
  username,
  displayName,
});

test('chooses a person only when there is no doubt', () => {
  const aram = person('aram', 'Aram Petrosyan');
  const other = person('aram_g', 'Aram Grigoryan');
  expect(matchPerson([], 'aram')).toEqual({ none: true });
  expect(matchPerson([other, aram], '@Aram')).toEqual({ person: aram });
  expect(matchPerson([aram, other], 'aram grigoryan')).toEqual({ person: other });
  expect(matchPerson([aram], 'Ara')).toEqual({ person: aram });
  expect(matchPerson([aram, other], 'Ara')).toEqual({ choose: [aram, other] });
  const twins = [person('a1', 'Anna'), person('a2', 'Anna')];
  expect(matchPerson(twins, 'anna')).toEqual({ choose: twins });
  expect(nameMatches(person('anahit', 'Անահիտ'), 'անահ')).toBe(true);
  expect(nameMatches(aram, '')).toBe(false);
});

const proposed = {
  id: 'a1',
  tool: 'send_message',
  title: 'Send a message',
  args: { person: 'aram', text: 'hello' },
  confirm: false,
  risk: 'consequential',
  mayStartChat: false,
  sample: false,
};

test('reads actions strictly; a consequential one always asks', () => {
  expect(readAction(proposed)).toMatchObject({ confirm: true, status: 'new' });
  expect(readAction({ ...proposed, args: 'x' })).toBeUndefined();
  expect(readAction({ ...proposed, id: 1 })).toBeUndefined();
  expect(readAction(null)).toBeUndefined();
  expect(readAction({ ...proposed, status: 'nonsense', people: [{}] })?.people).toBeUndefined();
  expect(readSources([{ id: 'd', title: 'Doc', content: 'secret' }, 5])).toEqual([
    { id: 'd', title: 'Doc' },
  ]);
  expect(readSources('no')).toEqual([]);
});

test('runs nothing by itself after a reload', () => {
  const action = readAction(proposed)!;
  expect(restored(action).status).toBe('idle');
  expect(restored({ ...action, status: 'running' }).status).toBe('interrupted');
  expect(restored({ ...action, status: 'confirm' }).status).toBe('confirm');
  expect(outcomeOf('done')).toBe('succeeded');
  expect(outcomeOf('cancelled')).toBe('cancelled');
  expect(outcomeOf('confirm')).toBe('pending');
});
