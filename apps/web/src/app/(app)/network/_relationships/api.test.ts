import { relationships } from './api';

const answer = () =>
  Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{}') } as Response);

test('a repeated press sends one request; a later one sends again', async () => {
  const fetch = jest.fn(answer);
  global.fetch = fetch;
  await Promise.all([relationships.follow('a'), relationships.follow('a')]);
  expect(fetch).toHaveBeenCalledTimes(1);
  await relationships.follow('a');
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('a failure is reported as a failure', async () => {
  global.fetch = jest.fn(() => Promise.reject(new Error('offline')));
  await expect(relationships.block('b')).resolves.toMatchObject({ ok: false });
});

test('actions name the account and use the platform block endpoint', async () => {
  const fetch = jest.fn(answer);
  global.fetch = fetch;
  await relationships.accept('a b');
  await relationships.unblock('c');
  expect(fetch.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
    '/api/v1/network/relationships/a%20b/connection-request/accept',
    '/api/v1/messenger/blocks/c',
  ]);
});
