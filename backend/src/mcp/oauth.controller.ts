import {
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/public.decorator';
import { clientAddress } from './client-address';
import { renderConsentPage } from './connect-page';
import { McpHttpError } from './mcp-errors';
import { asRecord, readCookie } from './mcp-http';
import {
  McpMetrics,
  OTHER,
  type McpMetrics as McpMetricsRef,
  type OAuthStep,
} from './mcp-metrics';
import { sendError } from './mcp-responses';
import {
  BINDING_COOKIE,
  MCP_CONFIGURATION,
  TRANSACTION_TTL_MS,
} from './mcp.constants';
import { type McpConfiguration } from './mcp.config';
import {
  OAuthProxyService,
  type OAuthProxyService as OAuthProxyServiceRef,
} from './oauth-proxy.service';

@Controller()
export class OAuthController {
  constructor(
    @Inject(MCP_CONFIGURATION)
    private readonly config: McpConfiguration,
    // Type-only aliases, not the value imports: see McpAuthenticator for why.
    @Inject(OAuthProxyService)
    private readonly oauth: OAuthProxyServiceRef,
    @Inject(McpMetrics)
    private readonly metrics: McpMetricsRef,
  ) {}

  @Public()
  @Get('.well-known/oauth-protected-resource')
  protectedResource(@Res() response: Response): void {
    response.json(this.oauth.protectedResourceMetadata());
  }

  @Public()
  @Get('.well-known/oauth-authorization-server')
  authorizationServer(@Res() response: Response): void {
    response.json(this.oauth.authorizationServerMetadata());
  }

  @Public()
  @Post('oauth/register')
  register(@Body() body: unknown, @Res() response: Response): void {
    try {
      response.status(201).json(this.oauth.register(body));
      this.metrics.recordOAuth('register', 'ok');
    } catch (error) {
      this.recordOAuthFailure('register', error);
      sendError(response, this.metrics, error, this.config.publicUrl);
    }
  }

  @Public()
  @Get('oauth/authorize')
  authorize(@Query() query: unknown, @Res() response: Response): void {
    try {
      // Express always yields a plain object here; asRecord returns it unchanged.
      const request = this.oauth.beginAuthorization(asRecord(query));
      response.cookie(BINDING_COOKIE, request.bindingId, {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/oauth',
        maxAge: TRANSACTION_TTL_MS,
      });
      response.type('text/html').send(
        renderConsentPage({
          transactionId: request.transactionId,
          csrf: request.csrf,
        }),
      );
      this.metrics.recordOAuth('authorize', 'ok');
    } catch (error) {
      this.recordOAuthFailure('authorize', error);
      sendError(response, this.metrics, error, this.config.publicUrl);
    }
  }

  /** The consent form posts here; the binding cookie must match the transaction. */
  @Public()
  @Post('oauth/callback')
  // No explicit Promise<void> return type: the annotation is the guarded value reference.
  async callback(
    @Req() request: Request,
    @Body() body: unknown,
    @Res() response: Response,
  ) {
    const form = asRecord(body);
    try {
      const location = await this.oauth.consent({
        transactionId: stringField(form.transaction_id),
        csrf: stringField(form.csrf),
        binding: readCookie(request.headers.cookie, BINDING_COOKIE),
        pat: stringField(form.pat),
        client: clientAddress(request),
      });
      response.clearCookie(BINDING_COOKIE, { path: '/oauth' });
      response.redirect(303, location);
      this.metrics.recordOAuth('callback', 'ok');
    } catch (error) {
      this.recordOAuthFailure('callback', error);
      sendError(response, this.metrics, error, this.config.publicUrl);
    }
  }

  @Public()
  @Post('oauth/token')
  token(@Body() body: unknown, @Res() response: Response): void {
    try {
      response.set('Cache-Control', 'no-store');
      response.json(this.oauth.exchangeCode(asRecord(body)));
      this.metrics.recordOAuth('token', 'ok');
    } catch (error) {
      this.recordOAuthFailure('token', error);
      sendError(response, this.metrics, error, this.config.publicUrl);
    }
  }

  /** Counts a refused OAuth step by its HTTP outcome; unexpected failures count as other. */
  private recordOAuthFailure(step: OAuthStep, error: unknown): void {
    const result = error instanceof McpHttpError ? error.outcome : OTHER;
    this.metrics.recordOAuth(step, result);
  }
}

function stringField(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
