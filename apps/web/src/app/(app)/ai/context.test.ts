import { contextFor, type Turn } from './context';

const you = (id: string, text: string, extra: Partial<Turn> = {}): Turn => ({
  id,
  from: 'you',
  text,
  ...extra,
});
const ai = (id: string, text: string, extra: Partial<Turn> = {}): Turn => ({
  id,
  from: 'ai',
  text,
  ...extra,
});

test('sends the turns before the answer, in order, with the roles of the API', () => {
  const turns = [
    you('1', 'hello'),
    ai('2', 'hi'),
    you('3', 'and?'),
    ai('4', ''),
    you('5', 'later'),
  ];
  expect(contextFor(turns, '4')).toEqual([
    { role: 'user', text: 'hello' },
    { role: 'assistant', text: 'hi' },
    { role: 'user', text: 'and?' },
  ]);
});

test('never repeats a refused question or a blocked answer', () => {
  const turns = [
    you('1', 'kept'),
    ai('2', 'fine'),
    you('3', 'refused', { refused: true }),
    you('4', 'partly', { refused: true }),
    ai('5', 'half', { end: 'blocked' }),
    you('6', 'next'),
    ai('7', ''),
  ];
  expect(contextFor(turns, '7').map((turn) => turn.text)).toEqual(['kept', 'fine', 'next']);
});

test('still sends a refused question when that question is asked again', () => {
  const turns = [you('1', 'refused', { refused: true }), ai('2', '')];
  expect(contextFor(turns, '2')).toEqual([{ role: 'user', text: 'refused' }]);
});

test('keeps the newest turns within the limits, and always the question', () => {
  const many: Turn[] = Array.from({ length: 30 }, (_, index) => you(String(index), `q${index}`));
  const context = contextFor([...many, ai('a', '')], 'a');
  expect(context).toHaveLength(20);
  expect(context.at(-1)?.text).toBe('q29');

  const long = [ai('1', 'x'.repeat(30_000)), you('2', 'q'), ai('3', '')];
  expect(contextFor(long, '3')).toEqual([{ role: 'user', text: 'q' }]);
});

test('tells what an earlier answer did, also when it only acted', () => {
  const action = {
    id: 'a',
    tool: 'open_marketplace',
    title: 'Open the Marketplace',
    args: {},
    confirm: false,
    risk: 'low',
    mayStartChat: false,
    sample: false,
    status: 'done',
  } as const;
  const turns = [you('1', 'take me to Marketplace'), ai('2', '', { action }), you('3', 'thanks')];
  expect(contextFor([...turns, ai('4', '')], '4')).toEqual([
    { role: 'user', text: 'take me to Marketplace' },
    { role: 'assistant', text: '', action: { tool: 'open_marketplace', outcome: 'succeeded' } },
    { role: 'user', text: 'thanks' },
  ]);
});
