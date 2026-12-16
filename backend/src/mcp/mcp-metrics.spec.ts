import { McpMetrics } from './mcp-metrics';

describe('McpMetrics', () => {
  it('counts requests, auth decisions and tool calls under closed labels', () => {
    const metrics = new McpMetrics();
    metrics.recordRequest('ok');
    metrics.recordRequest('ok');
    metrics.recordAuthDecision('undecidable');
    metrics.recordToolCall('list_generations', 'queued');
    const output = metrics.render();
    expect(output).toContain('mcp_requests_total{outcome="ok"} 2');
    expect(output).toContain('mcp_requests_total{outcome="unauthorized"} 0');
    expect(output).toContain(
      'mcp_auth_decisions_total{decision="undecidable"} 1',
    );
    expect(output).toContain(
      'mcp_tool_calls_total{tool="list_generations",outcome="queued"} 1',
    );
    expect(output).toContain(
      'mcp_tool_calls_total{tool="unknown",outcome="ok"} 0',
    );
    expect(output.endsWith('\n')).toBe(true);
  });
});
