import { freeTierModels, geminiApiUrl, readAiConfig } from './ai.config';

const on = { AI_ASSISTANT_ENABLED: '1' };

describe('assistant configuration (MA-DEC-043)', () => {
  test('off unless asked for', () => {
    expect(readAiConfig({}, true)).toBeUndefined();
    expect(readAiConfig({ GEMINI_API_KEY: 'k' }, true)).toBeUndefined();
  });

  test('refused in production and on Vercel, and without Identity', () => {
    expect(() => readAiConfig({ ...on, NODE_ENV: 'production' }, true)).toThrow(/not authorized/);
    expect(() => readAiConfig({ ...on, VERCEL: '1' }, true)).toThrow(/not authorized/);
    expect(() => readAiConfig(on, false)).toThrow(/Identity/);
  });

  test('a missing or blank key is allowed: the assistant says it is not configured', () => {
    expect(readAiConfig(on, true)?.apiKey).toBeUndefined();
    expect(readAiConfig({ ...on, GEMINI_API_KEY: '  ' }, true)?.apiKey).toBeUndefined();
    expect(readAiConfig({ ...on, GEMINI_API_KEY: ' k ' }, true)?.apiKey).toBe('k');
  });

  test('only Free Tier models; the default is Flash-Lite', () => {
    expect(readAiConfig(on, true)?.model).toBe('gemini-3.5-flash-lite');
    for (const model of freeTierModels) {
      expect(readAiConfig({ ...on, GEMINI_MODEL: model }, true)?.model).toBe(model);
    }
    expect(() => readAiConfig({ ...on, GEMINI_MODEL: 'gemini-3.1-pro-preview' }, true)).toThrow(
      /Free Tier/,
    );
  });

  test('errors never repeat a value', () => {
    for (const env of [
      { GEMINI_MODEL: 'secret-value' },
      { AI_MONTHLY_MESSAGES: 'secret-value' },
      { AI_GEMINI_BASE_URL: 'https://secret-value.example' },
    ]) {
      let message = '';
      try {
        readAiConfig({ ...on, ...env }, true);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).not.toBe('');
      expect(message).not.toContain('secret-value');
    }
  });

  test('limits are bounded whole numbers', () => {
    expect(readAiConfig(on, true)).toMatchObject({
      monthlyMessages: 20,
      dailyRequests: 100,
      maxOutputTokens: 2048,
    });
    expect(readAiConfig({ ...on, AI_MONTHLY_MESSAGES: '5' }, true)?.monthlyMessages).toBe(5);
    for (const value of ['0', '1001', '2.5', '-1', '1e3']) {
      expect(() => readAiConfig({ ...on, AI_MONTHLY_MESSAGES: value }, true)).toThrow();
    }
  });

  test('the key only goes to Google, or to a test on this computer', () => {
    expect(readAiConfig(on, true)?.baseUrl).toBe(geminiApiUrl);
    expect(
      readAiConfig({ ...on, AI_GEMINI_BASE_URL: 'http://127.0.0.1:4399' }, true)?.baseUrl,
    ).toBe('http://127.0.0.1:4399');
    for (const url of [
      'http://example.com',
      'https://127.0.0.1:1',
      'http://127.0.0.1.evil.com:80',
    ]) {
      expect(() => readAiConfig({ ...on, AI_GEMINI_BASE_URL: url }, true)).toThrow();
    }
  });
});
