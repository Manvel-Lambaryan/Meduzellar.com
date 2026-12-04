import { NextResponse, type NextRequest } from 'next/server';
import { isSameOrigin, maxBodyBytes, parseSignup } from '../../../server/early-access-input';
import { saveSignup } from '../../../server/early-access-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ErrorCode =
  | 'forbidden'
  | 'unsupported_media_type'
  | 'payload_too_large'
  | 'invalid_request'
  | 'invalid_email'
  | 'consent_required'
  | 'unavailable';

const headers = { 'Cache-Control': 'no-store' };

function failure(error: ErrorCode, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

/**
 * POST /api/early-access  `{ "email": string, "consent": true }`
 *
 * 202 `{ "status": "ok" }` for a new or already listed address, so the
 * response never reveals whether an email is on the list.
 */
export async function POST(request: NextRequest) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (!isSameOrigin(request.headers.get('origin'), host)) return failure('forbidden', 403);

  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return failure('unsupported_media_type', 415);
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBodyBytes) return failure('payload_too_large', 413);

  let body: unknown;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > maxBodyBytes) {
      return failure('payload_too_large', 413);
    }
    body = JSON.parse(text);
  } catch {
    return failure('invalid_request', 400);
  }

  const input = parseSignup(body);
  if (input.kind === 'bot') return NextResponse.json({ status: 'ok' }, { status: 202, headers });
  if (input.kind === 'invalid') {
    const code =
      input.reason === 'email'
        ? 'invalid_email'
        : input.reason === 'consent'
          ? 'consent_required'
          : 'invalid_request';
    return failure(code, 400);
  }

  try {
    await saveSignup(input.email);
  } catch {
    return failure('unavailable', 503);
  }
  return NextResponse.json({ status: 'ok' }, { status: 202, headers });
}
