import {
  Body, CanActivate, Controller, ExecutionContext, Get, HttpCode, HttpStatus, Injectable, Param, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AccessDevice } from '@prisma/client';
import {
  BRIDGE_TOKEN_HEADER, BridgeCommandResultSchema, BridgeEntrySchema, BridgeHelloSchema, BridgeTurnSchema,
  type BridgeCommand, type BridgeCommandResult, type BridgeDecision, type BridgeDeviceInfo, type BridgeEntryInput, type BridgeHello,
} from '@shapeiro/contracts';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { TurnstileBridgeService } from './turnstile-bridge.service';
import { TurnstileService, hashToken } from './turnstile.service';

type BridgeRequest = Request & { accessDevice?: AccessDevice };

/** A ponte entra com o segredo da catraca dela. Ele só abre estas rotas, nunca as da equipe. */
@Injectable()
export class BridgeGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<BridgeRequest>();
    const token = req.headers[BRIDGE_TOKEN_HEADER];
    const device = typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)
      ? await this.prisma.accessDevice.findUnique({ where: { tokenHash: hashToken(token) }, include: { organization: { select: { status: true, deletedAt: true } } } })
      : null;
    if (!device || device.deletedAt || device.organization.deletedAt || device.organization.status !== 'ACTIVE') {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Código da catraca inválido. Gere outro em Check-in → Catracas.');
    }
    req.accessDevice = device;
    return true;
  }
}

@ApiExcludeController()
@Controller('turnstile-bridge')
@Public()
@UseGuards(BridgeGuard)
@Throttle({ default: { limit: 900, ttl: 60_000 } })
export class TurnstileBridgeController {
  constructor(private readonly bridge: TurnstileBridgeService, private readonly turnstiles: TurnstileService) {}

  @Post('hello')
  @HttpCode(HttpStatus.OK)
  hello(@Req() req: BridgeRequest, @Body(new ZodValidationPipe(BridgeHelloSchema)) body: BridgeHello): Promise<BridgeDeviceInfo> {
    return this.bridge.hello(req.accessDevice!, body);
  }

  /** Espera até 25 s por uma ordem (liberar, cadastrar rosto, apagar). 204 = nenhuma. */
  @Get('next')
  async next(@Req() req: BridgeRequest, @Res({ passthrough: true }) res: Response, @Query('wait') wait?: string): Promise<BridgeCommand | undefined> {
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const seconds = Math.min(25, Math.max(0, Number(wait) || 0));
    const command = await this.turnstiles.nextCommand(req.accessDevice!.id, seconds * 1000, gone.signal);
    if (!command) { if (!res.headersSent) res.status(HttpStatus.NO_CONTENT); return undefined; }
    return command;
  }

  @Post('commands/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async done(@Req() req: BridgeRequest, @Param('id') id: string, @Body(new ZodValidationPipe(BridgeCommandResultSchema)) body: BridgeCommandResult): Promise<void> {
    await this.turnstiles.finishCommand(req.accessDevice!, id, body);
  }

  @Post('entry')
  @HttpCode(HttpStatus.OK)
  entry(@Req() req: BridgeRequest, @Body(new ZodValidationPipe(BridgeEntrySchema)) body: BridgeEntryInput): Promise<BridgeDecision> {
    return this.bridge.entry(req.accessDevice!, body);
  }

  @Post('turn')
  @HttpCode(HttpStatus.NO_CONTENT)
  async turn(@Req() req: BridgeRequest, @Body(new ZodValidationPipe(BridgeTurnSchema)) body: { externalId: string; passed: boolean }): Promise<void> {
    await this.bridge.turn(req.accessDevice!, body.externalId, body.passed);
  }

  @Get('people')
  people(@Req() req: BridgeRequest) { return this.bridge.people(req.accessDevice!); }
}
