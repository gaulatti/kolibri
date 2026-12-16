import { Injectable, Logger } from '@nestjs/common';

export type McpAuditEntry = {
  action: 'generation.start';
  outcome: 'queued' | 'refused_token' | 'refused_confirmation';
  userReferenceId: string;
  designSystemId: string;
  runId?: string;
};

/** Structured audit record for write attempts made through MCP. */
@Injectable()
export class McpAuditService {
  private readonly logger = new Logger('McpAudit');

  record(entry: McpAuditEntry): void {
    this.logger.log({ event: 'audit', via: 'mcp', ...entry });
  }
}
