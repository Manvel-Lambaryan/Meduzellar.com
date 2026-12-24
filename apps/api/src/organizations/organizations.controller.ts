import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import { IdentityError } from '../identity/errors.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import type { RateLimits } from '../identity/protection.js';
import { RateLimits as RateLimitsToken } from '../identity/protection.js';
import { OrganizationsRoute } from '../security.js';
import { SupportService, supportRequest } from '../support/support.service.js';
import { createWorkspace, invite, roleChange, uuid, workspacePatch } from './rules.js';
import type { Caller, WorkspaceService } from './workspaces.service.js';

export const WORKSPACE_SERVICE = Symbol('WORKSPACE_SERVICE');
export const SUPPORT_SERVICE = Symbol('SUPPORT_SERVICE');

function id(value: string): string {
  const result = uuid.safeParse(value);
  if (!result.success) throw new IdentityError('NOT_FOUND');
  return value;
}

/**
 * Office workspaces (`/api/v1/organizations`, MA-DEC-040) and support requests
 * (`/api/v1/support`). Every answer is `no-store`; every decision is made by the service from
 * the caller's own membership.
 */
@Controller()
@OrganizationsRoute()
@UseFilters(IdentityExceptionFilter)
export class OrganizationsController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(WORKSPACE_SERVICE) private readonly workspaces: WorkspaceService,
    @Inject(SUPPORT_SERVICE) private readonly support: SupportService,
    @Inject(RateLimitsToken) private readonly limits: RateLimits,
  ) {
    this.cookies = new CookieJar(config);
  }

  private async caller(req: Request, res: Response): Promise<Caller> {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind === 'inactive') throw new IdentityError('FORBIDDEN');
    return { accountId: actor.accountId, intent: actor.intent };
  }

  private async writer(req: Request, res: Response): Promise<Caller> {
    const caller = await this.caller(req, res);
    await this.limits.consume('workspaceWrite', `workspace:${caller.accountId}`);
    return caller;
  }

  @Get('organizations/workspaces')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return { items: await this.workspaces.list(await this.caller(req, res)) };
  }

  @Post('organizations/workspaces')
  async create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const caller = await this.writer(req, res);
    res.status(201);
    return this.workspaces.create(caller, parse(createWorkspace, body));
  }

  @Get('organizations/workspaces/:id')
  async get(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
  ) {
    return this.workspaces.get(await this.caller(req, res), id(workspaceId));
  }

  @Patch('organizations/workspaces/:id')
  async update(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const caller = await this.writer(req, res);
    const version = /^"?(\d{1,9})"?$/.exec(ifMatch ?? '')?.[1];
    if (version === undefined) throw new IdentityError('PRECONDITION_REQUIRED');
    return this.workspaces.update(
      caller,
      id(workspaceId),
      Number(version),
      parse(workspacePatch, body),
    );
  }

  @Get('organizations/workspaces/:id/members')
  async members(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
  ) {
    return { items: await this.workspaces.members(await this.caller(req, res), id(workspaceId)) };
  }

  @Patch('organizations/workspaces/:id/members/:accountId')
  @HttpCode(204)
  async changeRole(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
    @Param('accountId') accountId: string,
    @Body() body: unknown,
  ) {
    const caller = await this.writer(req, res);
    const { role } = parse(roleChange, body);
    await this.workspaces.changeRole(caller, id(workspaceId), id(accountId), role);
  }

  @Delete('organizations/workspaces/:id/members/:accountId')
  @HttpCode(204)
  async removeMember(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
    @Param('accountId') accountId: string,
  ) {
    const caller = await this.writer(req, res);
    await this.workspaces.removeMember(caller, id(workspaceId), id(accountId));
  }

  @Get('organizations/workspaces/:id/invitations')
  async invitations(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
  ) {
    return {
      items: await this.workspaces.invitations(await this.caller(req, res), id(workspaceId)),
    };
  }

  @Post('organizations/workspaces/:id/invitations')
  async invite(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
    @Body() body: unknown,
  ) {
    const caller = await this.writer(req, res);
    res.status(201);
    return this.workspaces.invite(caller, id(workspaceId), parse(invite, body));
  }

  @Delete('organizations/workspaces/:id/invitations/:invitationId')
  @HttpCode(204)
  async cancel(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
    @Param('invitationId') invitationId: string,
  ) {
    const caller = await this.writer(req, res);
    await this.workspaces.cancelInvitation(caller, id(workspaceId), id(invitationId));
  }

  @Get('organizations/workspaces/:id/audit')
  async audit(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') workspaceId: string,
  ) {
    return {
      items: await this.workspaces.auditTrail(await this.caller(req, res), id(workspaceId)),
    };
  }

  @Get('organizations/invitations')
  async mine(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return { items: await this.workspaces.myInvitations(await this.caller(req, res)) };
  }

  @Post('organizations/invitations/:id/accept')
  @HttpCode(200)
  async accept(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') invitationId: string,
  ) {
    return this.workspaces.decide(await this.writer(req, res), id(invitationId), true);
  }

  @Post('organizations/invitations/:id/decline')
  @HttpCode(200)
  async decline(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') invitationId: string,
  ) {
    return this.workspaces.decide(await this.writer(req, res), id(invitationId), false);
  }

  // ─── support requests ──────────────────────────────────────────────────────

  @Get('support/requests')
  async requests(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const caller = await this.caller(req, res);
    return { items: await this.support.mine(caller.accountId) };
  }

  @Post('support/requests')
  async request(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const caller = await this.caller(req, res);
    await this.limits.consume('supportWrite', `support:${caller.accountId}`);
    const input = parse(supportRequest, body);
    res.status(201);
    return this.support.create(caller.accountId, input);
  }
}
