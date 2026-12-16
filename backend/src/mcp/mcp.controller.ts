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
import { McpAuthenticator } from './mcp-authenticator.service';
import { McpMetrics } from './mcp-metrics';
import { sendError } from './mcp-responses';
import { McpProtocolService } from './mcp-protocol.service';
import { MCP_CONFIGURATION } from './mcp.constants';
import { type McpConfiguration } from './mcp.config';
import { renderConnectPage } from './connect-page';

@Controller()
export class McpController {
  constructor(
    @Inject(MCP_CONFIGURATION)
    private readonly config: McpConfiguration,
    private readonly authenticator: McpAuthenticator,
    private readonly protocol: McpProtocolService,
    private readonly metrics: McpMetrics,
  ) {}

  @Public()
  @Post('mcp')
  async post(
    @Req() request: Request,
    @Res() response: Response,
    @Body() body: unknown,
  ): Promise<void> {
    try {
      const caller = await this.authenticator.authenticate(
        request.headers.authorization,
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
