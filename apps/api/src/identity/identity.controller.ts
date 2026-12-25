import {
  Patch,
  Headers,
  type ArgumentsHost,
  Body,
  Catch,
  Controller,
  Delete,
  type ExceptionFilter,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Logger,
  Param,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { failureName } from '../logger.js';
import { errorBody } from '../safe-exception.filter.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import { IdentityRoute } from '../security.js';
import { clientIp } from '../web-proxy.js';
import { readCookie, setCookie } from './cookies.js';
import { IdentityError, statusOf } from './errors.js';
import type { IdentityAccess } from './access.js';
import type { IdentityConfig } from './identity.config.js';
import type { BindingName, IdentityService, Outcome, RequestContext } from './identity.service.js';
import type { OAuthService } from './oauth.service.js';
import { intentSchema, passwordChange, preferencesPatch, schemas } from './rules.js';
import type { IssuedSession, ResolvedSession, Sessions } from './sessions.js';

export const IDENTITY_CONFIG = Symbol('IDENTITY_CONFIG');
export const IDENTITY_SERVICE = Symbol('IDENTITY_SERVICE');
export const OAUTH_SERVICE = Symbol('OAUTH_SERVICE');
export const SESSIONS = Symbol('SESSIONS');
export const IDENTITY_ACCESS = Symbol('IDENTITY_ACCESS');

const publicMessages: Record<string, string> = {
  VALIDATION_FAILED: 'Request is not valid',
  UNAUTHENTICATED: 'Sign in to continue',
  FORBIDDEN: 'Access denied',
  BOT_CHECK_FAILED: 'Verification failed. Try again.',
  NOT_FOUND: 'Resource not found',
  STATE_CONFLICT: 'Request conflicts with the current state',
  PRECONDITION_REQUIRED: 'A newer version is required',
  RATE_LIMITED: 'Too many requests',
  DEPENDENCY_UNAVAILABLE: 'Service temporarily unavailable',
};

/** Contract envelope for identity errors, with safe details (fields, attempts, retry). */
@Catch()
export class IdentityExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const correlationId = response.getHeader('X-Request-Id');
    response.setHeader('Cache-Control', 'no-store');
    if (exception instanceof IdentityError) {
      const status = statusOf[exception.code];
      const { retryAfter, fields, attemptsLeft } = exception.detail;
      if (retryAfter) response.setHeader('Retry-After', String(retryAfter));
      response.status(status).json({
        error: {
          code: exception.code,
          message: publicMessages[exception.code],
          correlationId: typeof correlationId === 'string' ? correlationId : null,
          ...(fields?.length ? { fields } : {}),
          ...(attemptsLeft !== undefined ? { attemptsLeft } : {}),
          ...(retryAfter ? { retryAfter } : {}),
        },
      });
      return;
    }
    if (exception instanceof OwnerDatabaseError) {
      const status = exception.kind === 'CONFLICT' ? 409 : exception.kind === 'FAILED' ? 500 : 503;
      response.status(status).json(errorBody(status, correlationId));
      return;
    }
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) {
      new Logger('Identity').error(
        `Request failed: ${failureName(exception)} (${String(correlationId)})`,
      );
    }
    response.status(status).json(errorBody(status, correlationId));
  }
}

export class CookieJar {
  constructor(private readonly config: IdentityConfig) {}

  private name(base: string): string {
    // `__Host-` binds the cookie to this exact host over HTTPS (no Domain, Path=/).
    return this.config.cookieSecure ? `__Host-${base}` : base;
  }

  readonly names = {
    session: () => this.name('mz_session'),
    recovery: () => this.name('mz_recovery'),
    oauth: () => this.name('mz_oauth'),
    link: () => this.name('mz_link'),
  };

  read(req: Request, name: 'session' | BindingName): string | undefined {
    return readCookie(req.headers.cookie, this.names[name]());
  }

  private write(res: Response, name: string, value: string, expires: Date): void {
    res.append('Set-Cookie', setCookie(name, value, { expires, secure: this.config.cookieSecure }));
  }

  apply(res: Response, outcome: Pick<Outcome<unknown>, 'session' | 'bindings'>): void {
    if (outcome.session !== undefined) this.setSession(res, outcome.session);
    for (const binding of outcome.bindings ?? []) {
      const life = binding.name === 'recovery' ? 15 * 60 * 1000 : 10 * 60 * 1000;
      this.write(
        res,
        this.names[binding.name](),
        binding.token ?? '',
        binding.token ? new Date(Date.now() + life) : new Date(0),
      );
    }
  }

  setSession(res: Response, session: IssuedSession | null): void {
    this.write(
      res,
      this.names.session(),
      session?.token ?? '',
      session ? session.cookieExpiresAt : new Date(0),
    );
  }
}

export function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new IdentityError('VALIDATION_FAILED', {
      fields: result.error.issues.slice(0, 10).map((issue) => ({
        field: issue.path.join('.') || 'body',
        code: issue.code === 'unrecognized_keys' ? 'UNKNOWN_FIELD' : 'INVALID',
      })),
    });
  }
  return result.data;
}

function context(req: Request, res: Response): RequestContext {
  const id = res.getHeader('X-Request-Id');
  const bot = req.headers['x-turnstile-token'];
  return {
    ip: clientIp(req, res),
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 200),
    correlationId: typeof id === 'string' ? id : '',
    botToken: typeof bot === 'string' ? bot : undefined,
  };
}

/** Identity API (`/api/v1/auth`). Every response is `no-store`. */
@Controller('auth')
@IdentityRoute()
@UseFilters(IdentityExceptionFilter)
export class IdentityController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(OAUTH_SERVICE) private readonly oauth: OAuthService,
    @Inject(SESSIONS) private readonly sessions: Sessions,
    @Inject(IDENTITY_ACCESS) private readonly access: IdentityAccess,
  ) {
    this.cookies = new CookieJar(config);
  }

  private session(req: Request): Promise<ResolvedSession | null> {
    return this.sessions.resolve(this.cookies.read(req, 'session'));
  }

  /**
   * Sets the cookies; when the outcome carries a FULL session (committed by now), tells other
   * modules the account is active, e.g. so Messenger gives it a public profile (MA-DEC-027).
   */
  private apply(res: Response, outcome: Pick<Outcome<unknown>, 'session' | 'bindings'>): void {
    this.cookies.apply(res, outcome);
    const session = outcome.session;
    if (session?.kind === 'FULL' && session.accountId) this.access.accountActive(session.accountId);
  }

  private send<T>(res: Response, outcome: Outcome<T>, status: number): T | undefined {
    res.setHeader('Cache-Control', 'no-store');
    this.apply(res, outcome);
    res.status(status);
    return outcome.body ?? undefined;
  }

  /**
   * What the sign-in and registration forms need from the server: the Terms version to
   * accept (so a version change never needs a web release) and the enabled providers.
   */
  @Get('config')
  publicConfig(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return {
      consentVersion: this.config.consentVersion,
      providers: this.oauth.enabledProviders(),
      turnstileSiteKey: this.config.turnstileSiteKey ?? null,
      // True when numbers are confirmed by an SMS code.
      phoneVerification: this.config.phoneVerification,
      // Whether the registration form asks for a phone: required, optional (SMS on), or off.
      phoneField: this.config.phoneRequired
        ? 'required'
        : this.config.phoneVerification
          ? 'optional'
          : 'off',
    };
  }

  @Post('register')
  async register(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const input = parse(schemas.register, body);
    return this.send(res, await this.identity.register(input, context(req, res)), 201);
  }

  @Get('account')
  async account(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.identity.status(await this.session(req));
  }

  /** The caller's own name and account type for the account menu (MA-DEC-028). */
  @Get('account/profile')
  async ownProfile(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.identity.ownProfile(await this.session(req));
  }

  /** The caller's own preferences (MA-DEC-039); `version` 0 means never saved. */
  @Get('account/preferences')
  async preferences(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.identity.preferences(await this.session(req));
  }

  /** Partial update; `If-Match` carries the version read (0 before the first save). */
  @Patch('account/preferences')
  async savePreferences(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const version = /^"?(\d{1,9})"?$/.exec(ifMatch ?? '')?.[1];
    if (version === undefined) throw new IdentityError('PRECONDITION_REQUIRED');
    return this.identity.savePreferences(
      await this.session(req),
      Number(version),
      parse(preferencesPatch, body),
    );
  }

  /** Proves the current password, sets a new one and signs every other device out. */
  @Post('account/password')
  async changePassword(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const input = parse(passwordChange, body);
    const { revoked } = await this.identity.changePassword(
      await this.session(req),
      input,
      context(req, res),
    );
    for (const id of revoked) this.access.sessionEnded(id);
    return { revokedSessions: revoked.length };
  }

  @Post('account/completion')
  async complete(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const input = parse(schemas.complete, body);
    return this.send(
      res,
      await this.identity.completeAccount(await this.session(req), input, context(req, res)),
      200,
    );
  }

  @Post('account/intent')
  @HttpCode(204)
  async chooseIntent(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const { intent } = parse(intentSchema, body);
    this.send(res, await this.identity.chooseIntent(await this.session(req), intent), 204);
  }

  @Post('email-verifications')
  @HttpCode(204)
  async verifyEmail(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const { code } = parse(schemas.code, body);
    this.send(
      res,
      await this.identity.verifyEmail(await this.session(req), code, context(req, res)),
      204,
    );
  }

  @Post('email-verifications/resend')
  async resendEmail(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    parse(schemas.empty, body);
    res.setHeader('Cache-Control', 'no-store');
    return this.identity.resendEmailVerification(await this.session(req), context(req, res));
  }

  @Post('phone-verifications')
  async startPhone(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    parse(schemas.empty, body);
    res.setHeader('Cache-Control', 'no-store');
    return this.identity.startPhoneVerification(await this.session(req), context(req, res));
  }

  @Post('phone-verifications/confirm')
  @HttpCode(204)
  async verifyPhone(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const { code } = parse(schemas.code, body);
    this.send(
      res,
      await this.identity.verifyPhone(await this.session(req), code, context(req, res)),
      204,
    );
  }

  @Post('sessions')
  async signIn(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const input = parse(schemas.signIn, body);
    return this.send(
      res,
      await this.identity.signIn(input, await this.session(req), context(req, res)),
      201,
    );
  }

  @Get('sessions')
  async listSessions(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.identity.listSessions(await this.session(req));
  }

  /** Signs out the current session (no body). */
  @Delete('sessions/current')
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.cookies.read(req, 'session');
    const session = await this.sessions.resolve(token);
    await this.sessions.forgetDecoy(token);
    if (session && !session.decoy) {
      const outcome = await this.identity.revokeSession(session, session.id, context(req, res));
      this.send(res, outcome, 204);
      // Other modules (Messenger's sockets) end their use of this session at once.
      if (outcome.revoked) this.access.sessionEnded(session.id);
    } else {
      this.send(res, { body: null, session: null }, 204);
    }
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new IdentityError('NOT_FOUND');
    const outcome = await this.identity.revokeSession(
      await this.session(req),
      id,
      context(req, res),
    );
    this.send(res, outcome, 204);
    // Only a session this caller owned and just revoked; a foreign or unknown id ends nothing.
    if (outcome.revoked) this.access.sessionEnded(id);
  }

  @Post('recovery')
  @HttpCode(202)
  async startRecovery(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const input = parse(schemas.recovery, body);
    this.send(res, await this.identity.startRecovery(input, context(req, res)), 202);
  }

  /** Sets the new password and signs this browser in (`signedIn`); other devices are signed out. */
  @Post('recovery/complete')
  @HttpCode(200)
  async completeRecovery(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const input = parse(schemas.recoveryComplete, body);
    const outcome = await this.identity.completeRecovery(
      input,
      this.cookies.read(req, 'recovery'),
      context(req, res),
    );
    return this.send(res, outcome, 200);
  }

  @Post('oauth/:provider/start')
  async startOAuth(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('provider') provider: string,
    @Body() body: unknown,
  ) {
    const input = parse(schemas.oauthStart, body);
    return this.send(res, await this.oauth.start(provider, input, context(req, res)), 200);
  }

  /** Provider redirect target: 303 to the web app with the outcome. */
  @Get('oauth/:provider/callback')
  async oauthCallback(
    @Req() req: Request,
    @Res() res: Response,
    @Param('provider') provider: string,
  ) {
    const query = new URL(req.originalUrl, 'http://callback.invalid').searchParams;
    const result = await this.oauth.callback(
      provider,
      query,
      this.cookies.read(req, 'oauth'),
      await this.session(req),
      context(req, res),
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    this.apply(res, result);
    res.redirect(303, result.redirect);
  }

  @Post('links/pending/proof')
  @HttpCode(202)
  async linkProof(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    parse(schemas.empty, body);
    this.send(
      res,
      await this.oauth.startPendingLinkProof(this.cookies.read(req, 'link'), context(req, res)),
      202,
    );
  }

  @Post('links/pending/confirm')
  async confirmLink(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const { code } = parse(schemas.optionalCode, body);
    const outcome = await this.oauth.confirmPendingLink(
      this.cookies.read(req, 'link'),
      code,
      await this.session(req),
      context(req, res),
    );
    return this.send(res, outcome, 200);
  }
}
