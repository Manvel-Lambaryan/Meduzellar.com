import {
  answerData,
  localizedAnswer,
  rankMatches,
  type AnswerData,
  type Match,
} from './answers.js';

const data: AnswerData = {
  intent: 'open.marketplace',
  category: 'commands',
  tags: [],
  priority: 50,
  mode: 'exact',
  kind: 'action',
  threshold: null,
  effectiveFrom: null,
  effectiveTo: null,
  content: { en: { question: 'Open Marketplace', alternatives: [], answer: 'Opening.' } },
  action: { tool: 'open_marketplace', args: {} },
};

test('an action answer needs an available tool with valid arguments', () => {
  expect(answerData.safeParse(data).success).toBe(true);
  for (const action of [
    { tool: 'create_meeting', args: {} },
    { tool: 'run_shell', args: {} },
    { tool: 'change_theme', args: { theme: 'neon' } },
    null,
  ]) {
    expect(answerData.safeParse({ ...data, action }).success).toBe(false);
  }
  expect(answerData.safeParse({ ...data, kind: 'text' }).success).toBe(false);
  expect(answerData.safeParse({ ...data, content: {} }).success).toBe(false);
  expect(
    answerData.safeParse({ ...data, effectiveFrom: '2027-01-02', effectiveTo: '2027-01-01' })
      .success,
  ).toBe(false);
});

test('priority wins, then closeness, then the newer answer', () => {
  const match = (id: string, priority: number, similarity: number, day: number): Match => ({
    answerId: id,
    intent: id,
    mode: 'semantic',
    priority,
    language: 'en',
    matchedQuestion: id,
    similarity,
    threshold: null,
    data,
    publishedAt: new Date(Date.UTC(2026, 11, day)),
  });
  expect(
    rankMatches([
      match('older', 50, 0.931, 1),
      match('closer', 50, 0.95, 1),
      match('newer', 50, 0.932, 2),
      match('urgent', 60, 0.9, 1),
    ]).map((entry) => entry.answerId),
  ).toEqual(['urgent', 'closer', 'newer', 'older']);
});

test('the answer comes in the person’s language, else the matched one', () => {
  const both: AnswerData = {
    ...data,
    content: {
      ...data.content,
      hy: { question: 'Բացիր', alternatives: [], answer: 'Բացում եմ։' },
    },
  };
  expect(localizedAnswer(both, 'hy', 'en').answer).toBe('Բացում եմ։');
  expect(localizedAnswer(both, 'ru', 'hy').language).toBe('hy');
  expect(localizedAnswer(data, 'ru', 'hy').language).toBe('en');
});
