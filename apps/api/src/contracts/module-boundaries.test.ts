import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Relative import targets of a module's production sources. */
function imports(module: string): string[] {
  const directory = join(__dirname, '..', module);
  return readdirSync(directory)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .flatMap((name) =>
      [...readFileSync(join(directory, name), 'utf8').matchAll(/from '(\.[^']*)'/g)].map(
        (match) => match[1]!,
      ),
    );
}

describe('Network and Messenger module boundaries', () => {
  it('Feed does not import Messenger internals', () => {
    expect(imports('feed').filter((path) => /messenger\/(?!public\.js)/.test(path))).toEqual([]);
  });

  it('Messenger does not import Feed', () => {
    expect(imports('messenger').filter((path) => path.includes('/feed/'))).toEqual([]);
  });

  it('the contracts depend only on Identity', () => {
    expect(imports('contracts').filter((path) => !/^(\.\/|\.\.\/identity\/)/.test(path))).toEqual(
      [],
    );
  });
});
