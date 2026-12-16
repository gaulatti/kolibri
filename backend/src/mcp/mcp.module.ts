import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DesignSystemsModule } from '../design-systems/design-systems.module';
import { GenerationModule } from '../generation/generation.module';
import { UserReference } from '../persistence/entities';
import { McpAuditService } from './mcp-audit.service';
import { FailedSignInGuard } from './failed-sign-in-guard';
import { McpAuthenticator } from './mcp-authenticator.service';
import { McpController } from './mcp.controller';
import { McpMetrics } from './mcp-metrics';
import { McpProtocolService } from './mcp-protocol.service';
import { McpToolsService } from './mcp-tools.service';
import { OAuthController } from './oauth.controller';
import { OAuthProxyService } from './oauth-proxy.service';
import { MCP_CONFIGURATION, POMPEII_AUTHORIZER } from './mcp.constants';
import { loadMcpConfigurationFromEnvironment } from './mcp.config';
import { PompeiiSignInService } from './pompeii-sign-in.service';
import { UnconfiguredPompeiiAuthorizer } from './pompeii-authorizer';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserReference]),
    GenerationModule,
    DesignSystemsModule,
  ],
  controllers: [McpController, OAuthController],
  providers: [
    {
      provide: MCP_CONFIGURATION,
      useFactory: loadMcpConfigurationFromEnvironment,
    },
    { provide: POMPEII_AUTHORIZER, useClass: UnconfiguredPompeiiAuthorizer },
    McpMetrics,
    FailedSignInGuard,
    McpAuditService,
    PompeiiSignInService,
    McpAuthenticator,
    OAuthProxyService,
    McpProtocolService,
    McpToolsService,
  ],
})
export class McpModule {}
