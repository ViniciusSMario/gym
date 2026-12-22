import { Controller, Get, HttpStatus, Param, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PublicBranding } from '@shapeiro/contracts';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { LocalStorageService } from '../storage/local-storage.service';
import { BrandingService } from './branding.service';

/** Marca da academia antes do login: tela de entrada, app do aluno e ícone do celular. */
@ApiTags('branding')
@Controller('branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService, private readonly storage: LocalStorageService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Nome, logo e cor da academia para as telas públicas' })
  @ApiOkResponse({ description: 'Contrato PublicBranding de @shapeiro/contracts' })
  current(): Promise<PublicBranding> {
    return this.branding.current();
  }

  @Public()
  @Get('files/:name')
  @ApiOperation({ summary: 'Entrega a logo ou o ícone em uso (o nome muda a cada envio)' })
  async file(@Param('name') name: string, @Res() res: Response): Promise<void> {
    const file = await this.branding.findFile(name);
    if (!file) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Imagem não encontrada.');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
    await new Promise<void>((resolveSend, rejectSend) => {
      res.sendFile(this.storage.pathOf(file.storageKey), {
        headers: { 'Content-Type': file.mimeType, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Disposition': 'inline' },
        cacheControl: false,
        dotfiles: 'deny',
      }, (error) => (error && !res.headersSent ? rejectSend(new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Imagem não encontrada.')) : resolveSend()));
    });
  }
}
