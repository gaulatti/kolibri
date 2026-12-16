import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/public.decorator';
import {
  McpAuthenticator,
  type McpAuthenticator as McpAuthenticatorRef,
} from './mcp-authenticator.service';
import { McpMetrics, type McpMetrics as McpMetricsRef } from './mcp-metrics';
import { clientAddress } from './client-address';
import { sendError } from './mcp-responses';
import {
  McpProtocolService,
  type McpProtocolService as McpProtocolServiceRef,
} from './mcp-protocol.service';
import { MCP_CONFIGURATION } from './mcp.constants';
import { type McpConfiguration } from './mcp.config';
import { renderConnectPage } from './connect-page';

@Controller()
export class McpController {
  constructor(
    @Inject(MCP_CONFIGURATION)
    private readonly config: McpConfiguration,
    // Type-only aliases, not the value imports: see McpAuthenticator for why.
    @Inject(McpAuthenticator)
    private readonly authenticator: McpAuthenticatorRef,
    @Inject(McpProtocolService)
    private readonly protocol: McpProtocolServiceRef,
    @Inject(McpMetrics)
    private readonly metrics: McpMetricsRef,
  ) {}

  // No explicit Promise<void> return type: the annotation is the guarded value reference.
  @Public()
  @Post('mcp')
  async post(
    @Req() request: Request,
    @Res() response: Response,
    @Body() body: unknown,
  ) {
    try {
      const caller = await this.authenticator.authenticate(
        request.headers.authorization,
        clientAddress(request),
      );
      const reply = await this.protocol.handle(body, caller);
      this.metrics.recordRequest('ok');
      if (!reply) {
        response.status(202).end();
        return;
      }
      response.status(200).json(reply);
    } catch (error) {
      sendError(response, this.metrics, error, this.config.publicUrl);
    }
  }

  /** A browser gets the connect page; any other GET is refused because the server streams nothing. */
  @Public()
  @Get('mcp')
  get(@Req() request: Request, @Res() response: Response): void {
    const accept = request.headers.accept ?? '';
    if (/text\/html/i.test(accept)) {
      this.metrics.recordRequest('ok');
      response.type('text/html').send(renderConnectPage(this.config.publicUrl));
      return;
    }
    this.refuseMethod(response);
  }

  @Public()
  @Delete('mcp')
  remove(@Res() response: Response): void {
    this.refuseMethod(response);
  }

  private refuseMethod(response: Response): void {
    this.metrics.recordRequest('method_not_allowed');
    response.set('Allow', 'POST').status(405).json({
      error: 'method_not_allowed',
      error_description: 'This server accepts POST only',
    });
  }
}
