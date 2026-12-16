import { randomBytes } from 'node:crypto';

const DEFAULT_PUBLIC_URL = 'http://localhost:3000';
const DEFAULT_REDIRECT_HOSTS =
  'localhost,127.0.0.1,claude.ai,claude.com,chatgpt.com,www.cursor.com';

export type McpConfiguration = {
  publicUrl: string;
  redirectHosts: readonly string[];
  consentSecret: Buffer;
};

export function loadMcpConfiguration(env: NodeJS.ProcessEnv): McpConfiguration {
  return {
    publicUrl: (env.MCP_PUBLIC_URL || DEFAULT_PUBLIC_URL).replace(/\/+$/, ''),
    redirectHosts: (env.MCP_OAUTH_REDIRECT_HOSTS || DEFAULT_REDIRECT_HOSTS)
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter((host) => host.length > 0),
    consentSecret: env.MCP_CONSENT_SECRET
      ? Buffer.from(env.MCP_CONSENT_SECRET, 'utf8')
      : randomBytes(32),
  };
}

export const loadMcpConfigurationFromEnvironment = (): McpConfiguration =>
  loadMcpConfiguration(process.env);
