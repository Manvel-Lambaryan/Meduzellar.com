/**
 * Branded one-time-code email (MA-DEC-019). The code leads the subject and the hidden
 * preheader, so mail notifications and inbox previews show it without opening the email.
 * No links, images or tracking: the code is entered on the Meduzellar page that asked for
 * it. Colors follow DESIGN_TOKENS.md (light theme, PROPOSED values).
 *
 * Only fixed strings and a 6-digit code are interpolated; anything else is rejected, so the
 * HTML needs no escaping.
 */
export interface CodeEmailContent {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

const color = {
  canvas: '#FFFFFF',
  surface: '#F5F9FF',
  text: '#102039',
  secondary: '#354B68',
  primary: '#2456A6',
  border: '#CBDCF3',
};

const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function codeEmail(input: {
  code: string;
  /** Short purpose, e.g. "verification code". */
  label: string;
  heading: string;
  minutes: number;
  /** Plain sentence shown under the code. */
  notice: string;
}): CodeEmailContent {
  if (!/^\d{6}$/.test(input.code)) throw new Error('Invalid code');
  const { code, label, heading, minutes, notice } = input;
  const subject = `${code} is your Meduzellar ${label}`;
  const preheader = `Your Meduzellar ${label} is ${code}. It expires in ${minutes} minutes.`;
  const text = [
    preheader,
    '',
    `Enter ${code} on the Meduzellar page where you requested it.`,
    'Do not share this code with anyone. Meduzellar will never ask you for it.',
    notice,
    '',
    'Meduzellar',
  ].join('\n');

  // Keeps Gmail from showing body text after the preheader in the preview.
  const filler = '&#8199;&#65279;&#847; '.repeat(40);
  const digits = code
    .split('')
    .map(
      (digit) =>
        `<td style="width:44px;height:56px;border:1px solid ${color.border};border-radius:10px;background:${color.canvas};font:600 28px/56px ${font};color:${color.primary};text-align:center;">${digit}</td>`,
    )
    .join('<td style="width:8px;"></td>');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:${color.surface};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${color.surface};">${preheader}${filler}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${color.surface};">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background:${color.canvas};border:1px solid ${color.border};border-radius:16px;overflow:hidden;">
<tr><td style="background:${color.primary};padding:22px 32px;font:700 20px/1.2 ${font};letter-spacing:0.5px;color:${color.canvas};">Meduzellar</td></tr>
<tr><td style="padding:32px 32px 8px;font:600 22px/1.3 ${font};color:${color.text};">${heading}</td></tr>
<tr><td style="padding:0 32px 24px;font:400 15px/1.6 ${font};color:${color.secondary};">Enter this code on the Meduzellar page where you requested it. It expires in ${minutes}&nbsp;minutes.</td></tr>
<tr><td align="center" style="padding:0 32px 8px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" aria-label="${code}"><tr>${digits}</tr></table>
</td></tr>
<tr><td align="center" style="padding:8px 32px 28px;font:600 13px/1.4 ${font};letter-spacing:6px;color:${color.secondary};">${code}</td></tr>
<tr><td style="padding:0 32px;"><div style="border-top:1px solid ${color.border};"></div></td></tr>
<tr><td style="padding:20px 32px 32px;font:400 13px/1.6 ${font};color:${color.secondary};">Do not share this code with anyone. Meduzellar will never ask you for it.<br>${notice}</td></tr>
</table>
<p style="margin:20px 0 0;font:400 12px/1.5 ${font};color:${color.secondary};">&copy; Meduzellar</p>
</td></tr>
</table>
</body>
</html>`;
  return { subject, text, html };
}
