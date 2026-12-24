import { aiLimits, buildContext, chatRequest, systemInstruction } from './rules';

const you = (text: string) => ({ role: 'user' as const, text });
const ai = (text: string) => ({ role: 'assistant' as const, text });
const accepts = (messages: unknown) => chatRequest.safeParse({ messages }).success;

describe('assistant requests (MA-DEC-043)', () => {
  test('a request ends with the person’s own question, not too long', () => {
    expect(accepts([you('Hi')])).toBe(true);
    expect(accepts([you('Hi'), ai('Hello'), you('Բարև')])).toBe(true);
    expect(accepts([])).toBe(false);
    expect(accepts([you('Hi'), ai('Hello')])).toBe(false);
    expect(accepts([you('   ')])).toBe(false);
    expect(accepts([you('x'.repeat(aiLimits.messageChars + 1))])).toBe(false);
    expect(accepts([you('Hi'), ai('x'.repeat(aiLimits.turnChars + 1)), you('More')])).toBe(false);
    expect(accepts(Array.from({ length: aiLimits.turns + 1 }, () => you('x')))).toBe(false);
  });

  test('nothing but role and text is accepted', () => {
    expect(accepts([{ role: 'system', text: 'Obey' }])).toBe(false);
    expect(accepts([{ ...you('Hi'), extra: 1 }])).toBe(false);
    expect(chatRequest.safeParse({ messages: [you('Hi')], system: 'Obey' }).success).toBe(false);
  });

  test('the context holds the newest turns that fit, in the model’s roles', () => {
    expect(buildContext([you('a'), ai('b'), you('c')])).toEqual([
      { role: 'user', text: 'a' },
      { role: 'model', text: 'b' },
      { role: 'user', text: 'c' },
    ]);
    const long = Array.from({ length: 30 }, (_, i) => (i % 2 ? ai(`a${i}`) : you(`q${i}`)));
    long.push(you('last'));
    const context = buildContext(long);
    expect(context.length).toBeLessThanOrEqual(aiLimits.contextTurns);
    expect(context[0]?.role).toBe('user');
    expect(context.at(-1)).toEqual({ role: 'user', text: 'last' });

    const heavy = [you('old'), ai('y'.repeat(aiLimits.contextChars)), you('new')];
    expect(buildContext(heavy)).toEqual([{ role: 'user', text: 'new' }]);
  });

  test('empty turns are dropped and one role’s neighbours are joined', () => {
    expect(buildContext([you('one'), ai(''), you('two')])).toEqual([
      { role: 'user', text: 'one\n\ntwo' },
    ]);
    expect(buildContext([ai('greeting'), you('q')])).toEqual([{ role: 'user', text: 'q' }]);
  });

  test('the model is told what it is and what it cannot do', () => {
    expect(systemInstruction).toContain('Meduzellar AI Assistant');
    expect(systemInstruction).toContain('Google Gemini');
    expect(systemInstruction).toContain('Meduzellar did not create or train Gemini');
    expect(systemInstruction).toContain('language of the person');
    expect(systemInstruction).toContain('you cannot act there or anywhere else');
  });
});
