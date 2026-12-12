import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, liveChat, messageExtras, test } from './fixtures';

/**
 * Voice messages (MA-DEC-035) in the live private chat, against the mocked Messenger API.
 * Recording with a real microphone, upload, real-time delivery and persistence are proven
 * with two real accounts against the real API (see the implementation record).
 */

const voiceId = '0193a000-0000-7000-8000-0000000001f1';

/** One second of silent 8 kHz mono WAV: something every browser can play. */
function silentWav(): Buffer {
  const samples = 8000;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24);
  buffer.writeUInt32LE(8000, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples, 40);
  buffer.fill(128, 44);
  return buffer;
}

async function withVoiceMessage(page: Page) {
  const audioRequests: string[] = [];
  await page.route(`**/api/v1/conversations/${liveChat.id}/messages*`, (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: voiceId,
            conversationId: liveChat.id,
            sequence: 4,
            senderAccountId: '0193a000-0000-7000-8000-0000000000a1',
            mine: false,
            clientMessageId: null,
            state: 'VISIBLE',
            kind: 'voice',
            text: null,
            voice: {
              durationMs: 1000,
              waveform: [20, 80, 200, 255, 120, 40],
              mimeType: 'audio/webm',
              size: 8044,
            },
            revision: 1,
            createdAt: '2026-12-08T15:00:00.000Z',
            editedAt: null,
            deletedAt: null,
            ...messageExtras,
          },
        ],
        hasMore: false,
      },
    }),
  );
  await page.route(`**/api/v1/messages/${voiceId}/voice`, (route) => {
    audioRequests.push(route.request().url());
    return route.fulfill({
      status: 200,
      body: silentWav(),
      headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store' },
    });
  });
  await page.goto(`/chat/${liveChat.id}`);
  await expect(page.getByRole('heading', { level: 2, name: liveChat.name })).toBeVisible();
  return audioRequests;
}

test.describe('voice messages (MA-DEC-035)', () => {
  // The same signed-in ACTIVE account the chat specs use (the mock Identity API reads it).
  test.beforeEach(async ({ context }) => {
    await context.addCookies([
      { name: 'mdz_e2e', value: 'active', domain: '127.0.0.1', path: '/', httpOnly: true },
    ]);
  });

  test('a received voice message plays from the member-only endpoint, with speed and seeking', async ({
    page,
  }) => {
    const audioRequests = await withVoiceMessage(page);
    const player = page.getByTestId('voice-player');
    await expect(player).toBeVisible();
    await expect(player.getByTestId('voice-time')).toHaveText('0:01');
    const speed = player.getByTestId('voice-speed');
    for (const label of ['1.5×', '2×', '1×']) {
      await speed.click();
      await expect(speed).toHaveText(label);
    }
    await player.getByRole('button', { name: 'Play voice message' }).click();
    await expect.poll(() => audioRequests.length).toBeGreaterThan(0);
    expect(audioRequests[0]).toContain(`/api/v1/messages/${voiceId}/voice`);
    const slider = player.getByRole('slider', { name: 'Voice message position' });
    await slider.focus();
    await page.keyboard.press('End');
    await expect(slider).toHaveAttribute('aria-valuenow', '1');
    const scan = await new AxeBuilder({ page })
      .include('[data-testid="voice-player"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(scan.violations).toEqual([]);
  });

  test('a voice message has no Edit or Copy', async ({ page }) => {
    await withVoiceMessage(page);
    const message = page.getByTestId('message').filter({ has: page.getByTestId('voice-player') });
    await message.getByRole('button', { name: 'Message options' }).click();
    await expect(message.getByRole('button', { name: 'Delete for me' })).toBeVisible();
    await expect(message.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await expect(message.getByRole('button', { name: 'Copy' })).toHaveCount(0);
  });

  test('a blocked microphone is explained and the composer stays as it was', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('denied', 'NotAllowedError'));
    });
    await withVoiceMessage(page);
    await page.getByRole('button', { name: 'Voice message', exact: true }).click();
    await expect(page.getByText(/Microphone access is blocked/).first()).toBeVisible();
    await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
    await expect(page.getByTestId('voice-recording')).toHaveCount(0);
  });

  test('a browser without recording support says so', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'MediaRecorder', { value: undefined });
    });
    await withVoiceMessage(page);
    await page.getByRole('button', { name: 'Voice message', exact: true }).click();
    await expect(
      page.getByText('Voice messages aren’t supported in this browser.').first(),
    ).toBeVisible();
    await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  });
});
