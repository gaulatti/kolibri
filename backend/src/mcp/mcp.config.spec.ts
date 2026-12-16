import {
  loadMcpConfiguration,
  loadMcpConfigurationFromEnvironment,
} from './mcp.config';

describe('loadMcpConfiguration', () => {
  it('uses local defaults when nothing is configured', () => {
    const configuration = loadMcpConfiguration({});
    expect(configuration.publicUrl).toBe('http://localhost:3000');
    expect(configuration.redirectHosts).toEqual([
      'localhost',
      '127.0.0.1',
      'claude.ai',
      'claude.com',
      'chatgpt.com',
      'www.cursor.com',
    ]);
    expect(configuration.consentSecret).toHaveLength(32);
  });

  it('reads the public URL without a trailing slash and normalises redirect hosts', () => {
    const configuration = loadMcpConfiguration({
      MCP_PUBLIC_URL: 'https://api.example.test//',
      MCP_OAUTH_REDIRECT_HOSTS: ' Example.TEST , , other.test ',
      MCP_CONSENT_SECRET: 'configured-secret',
    });
    expect(configuration.publicUrl).toBe('https://api.example.test');
    expect(configuration.redirectHosts).toEqual(['example.test', 'other.test']);
    expect(configuration.consentSecret.toString('utf8')).toBe(
      'configured-secret',
    );
  });

  it('reads the process environment through the Nest factory', () => {
    const saved = process.env.MCP_PUBLIC_URL;
    process.env.MCP_PUBLIC_URL = 'https://factory.example.test';
    try {
      expect(loadMcpConfigurationFromEnvironment().publicUrl).toBe(
        'https://factory.example.test',
      );
    } finally {
      if (saved === undefined) delete process.env.MCP_PUBLIC_URL;
      else process.env.MCP_PUBLIC_URL = saved;
    }
  });
});
