/**
 * Branded transactional email: one layout, a plain-text twin, no images and no external
 * resources. Table layout and inline styles are what email clients render reliably.
 *
 * Colors are the Sapphire light-mode values in docs/design/DESIGN_TOKENS.md (PROPOSED there).
 * The wordmark is text: Gmail drops SVG and Outlook drops WebP, the only image formats the
 * project allows.
 */
export interface EmailContent {
  /** Short line shown in the inbox list before the email is opened. */
  readonly preview: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
  /** A one-time code, shown large and on its own. */
  readonly code?: string;
  /** Small text under the code or paragraphs, for example the expiry. */
  readonly note?: string;
  readonly action?: { readonly label: string; readonly url: string };
  /** Why the person received this email. */
  readonly footer: string;
}

export interface ComposedEmail {
  readonly text: string;
  readonly html: string;
}

const color = {
  page: '#F5F9FF',
  card: '#FFFFFF',
  text: '#102039',
  muted: '#354B68',
  action: '#2456A6',
  accent: '#66D8F2',
  border: '#CBDCF3',
};
const font = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const mono = "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace";

function escape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Invalid URL');
  return parsed.href;
}

export function composeEmail(content: EmailContent): ComposedEmail {
  if (content.code !== undefined && !/^\d{6}$/.test(content.code)) throw new Error('Invalid code');
  const url = content.action ? safeUrl(content.action.url) : undefined;

  const text = [
    content.heading,
    '',
    ...content.paragraphs.flatMap((paragraph) => [paragraph, '']),
    ...(content.code ? [`Your code: ${content.code}`, ''] : []),
    ...(content.note ? [content.note, ''] : []),
    ...(content.action && url ? [`${content.action.label}: ${url}`, ''] : []),
    '—',
    'Meduzellar',
    content.footer,
  ].join('\n');

  const paragraphs = content.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px;font-family:${font};font-size:16px;line-height:24px;color:${color.muted};">${escape(paragraph)}</p>`,
    )
    .join('');

  const code = content.code
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;">
        <tr><td align="center" style="background:${color.page};border:1px solid ${color.border};border-radius:12px;padding:20px 12px;">
          <span style="font-family:${mono};font-size:34px;line-height:40px;font-weight:700;letter-spacing:10px;color:${color.text};">${content.code}</span>
        </td></tr>
      </table>`
    : '';

  const note = content.note
    ? `<p style="margin:0 0 16px;font-family:${font};font-size:14px;line-height:20px;color:${color.muted};">${escape(content.note)}</p>`
    : '';

  const action =
    content.action && url
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;">
          <tr><td style="border-radius:8px;background:${color.action};">
            <a href="${escape(url)}" style="display:inline-block;padding:12px 24px;font-family:${font};font-size:16px;line-height:24px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px;">${escape(content.action.label)}</a>
          </td></tr>
        </table>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escape(content.heading)}</title>
</head>
<body style="margin:0;padding:0;background:${color.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(content.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${color.page};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 8px 16px;">
        <span style="font-family:${font};font-size:22px;line-height:28px;font-weight:700;letter-spacing:0.2px;color:${color.text};">Meduzellar</span>
      </td></tr>
      <tr><td style="background:${color.card};border:1px solid ${color.border};border-radius:16px;overflow:hidden;">
        <div style="height:4px;line-height:4px;font-size:0;background:${color.action};background-image:linear-gradient(90deg, ${color.action}, ${color.accent});">&nbsp;</div>
        <div style="padding:32px 32px 16px;">
          <h1 style="margin:0 0 16px;font-family:${font};font-size:24px;line-height:32px;font-weight:700;color:${color.text};">${escape(content.heading)}</h1>
          ${paragraphs}${code}${note}${action}
        </div>
      </td></tr>
      <tr><td style="padding:16px 8px 0;">
        <p style="margin:0;font-family:${font};font-size:12px;line-height:18px;color:${color.muted};">${escape(content.footer)}</p>
        <p style="margin:8px 0 0;font-family:${font};font-size:12px;line-height:18px;color:${color.muted};">Meduzellar</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  return { text, html };
}
