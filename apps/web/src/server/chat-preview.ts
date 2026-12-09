/**
 * `/home` and `/chat` follow the same guard everywhere, Vercel production included
 * (MA-DEC-024): the owner asked for production to behave like local development.
 * They stay behind the server-side session check. Set CHAT_PREVIEW_DISABLED=1 to close
 * both again (404). What the pages can do is still decided by the API: Messenger and
 * Marketplace data are refused by the API in production until their own gates open.
 */
export function chatPreviewEnabled(): boolean {
  return process.env.CHAT_PREVIEW_DISABLED !== '1';
}
