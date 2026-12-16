import { Logger } from '@nestjs/common';
import { McpAuditService } from './mcp-audit.service';

describe('McpAuditService', () => {
  it('logs a structured audit record tagged via mcp', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    new McpAuditService().record({
      action: 'generation.start',
      outcome: 'queued',
      userReferenceId: 'user-1',
      designSystemId: 'design-1',
      runId: 'run-1',
    });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'audit',
        via: 'mcp',
        outcome: 'queued',
        runId: 'run-1',
      }),
    );
    log.mockRestore();
  });
});
