import { McpMetrics } from './mcp-metrics';

describe('McpMetrics', () => {
  it('counts requests, auth decisions and tool calls under closed labels', () => {
    const metrics = new McpMetrics();
    metrics.recordRequest('ok');
    metrics.recordRequest('ok');
    metrics.recordAuthDecision('undecidable');
    metrics.recordToolCall('list_generations', 'queued');
    const output = metrics.render();
    expect(output).toContain('kolibri_mcp_requests_total{outcome="ok"} 2');
    expect(output).toContain(
      'kolibri_mcp_requests_total{outcome="unauthorized"} 0',
    );
    expect(output).toContain('kolibri_mcp_auth_total{result="undecidable"} 1');
    expect(output).toContain(
      'kolibri_mcp_tool_calls_total{tool="list_generations",result="queued"} 1',
    );
    expect(output).toContain(
      'kolibri_mcp_tool_calls_total{tool="other",result="ok"} 0',
    );
    expect(output.endsWith('\n')).toBe(true);
  });

  it('names the contract families and the closed label keys', () => {
    const output = new McpMetrics().render();
    expect(output).toContain('# TYPE kolibri_mcp_tool_calls_total counter');
    expect(output).toContain('# TYPE kolibri_mcp_auth_total counter');
    expect(output).toContain('# TYPE kolibri_mcp_oauth_total counter');
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="register",result="ok"} 0',
    );
    expect(output).not.toContain('mcp_auth_decisions_total');
    expect(output).not.toContain('mcp_tool_calls_total{tool="unknown"');
  });

  it('counts an unlisted label value under other and never renders it verbatim', () => {
    const metrics = new McpMetrics();
    metrics.recordToolCall('drop_tables', 'ok"} 99 #');
    metrics.recordAuthDecision('jwt');
    metrics.recordOAuth('login', 'teapot');
    metrics.recordRequest('nope');
    const output = metrics.render();
    expect(output).toContain(
      'kolibri_mcp_tool_calls_total{tool="other",result="other"} 1',
    );
    expect(output).toContain('kolibri_mcp_auth_total{result="other"} 1');
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="other",result="other"} 1',
    );
    expect(output).toContain('kolibri_mcp_requests_total{outcome="other"} 1');
    expect(output).not.toContain('drop_tables');
    expect(output).not.toContain('teapot');
  });

  it('counts OAuth steps under the step and result labels', () => {
    const metrics = new McpMetrics();
    metrics.recordOAuth('token', 'ok');
    metrics.recordOAuth('callback', 'bad_request');
    const output = metrics.render();
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="token",result="ok"} 1',
    );
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="callback",result="bad_request"} 1',
    );
  });
});
