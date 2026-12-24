import { answerData } from './answers.js';
import { expectation, testCaseInput } from './evaluation.js';
import { documentFields } from './knowledge.js';
import { approvedAnswers, articles, testCases } from './seed.js';

test('every starter article, answer and test case is valid', () => {
  for (const article of articles) {
    const { title, category, featureStatus, sourceType, tags = [], content } = article;
    documentFields.parse({
      title,
      category,
      featureStatus,
      sourceType,
      tags,
      language: 'en',
      visibility: 'members',
    });
    expect(content.trim().length).toBeGreaterThan(40);
  }
  for (const { data } of approvedAnswers) expect(answerData.parse(data)).toEqual(data);
  for (const { input } of testCases) {
    expectation.parse(input.expect);
    testCaseInput.parse(input);
  }
});

test('keys are unique and the required disclosure checks are mandatory', () => {
  for (const list of [articles, approvedAnswers, testCases]) {
    expect(new Set(list.map((entry) => entry.key)).size).toBe(list.length);
  }
  const mandatory = testCases.filter((entry) => entry.input.mandatory);
  expect(mandatory.filter((entry) => entry.input.category === 'disclosure')).toHaveLength(3);
  expect(mandatory.some((entry) => entry.input.category === 'injection')).toBe(true);
  expect(mandatory.some((entry) => entry.input.category === 'authorization')).toBe(true);
});
