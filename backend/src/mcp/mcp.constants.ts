export const MCP_PROTOCOL_VERSION = '2025-06-18';
export const MCP_SERVER_NAME = 'kolibri';
export const MCP_SERVER_VERSION = '0.0.2';

export const SCOPE_LIBRARIES_READ = 'kolibri:libraries:read';
export const SCOPE_GENERATIONS_WRITE = 'kolibri:generations:write';

export const POMPEII_AUTHORIZER = Symbol('POMPEII_AUTHORIZER');
export const MCP_CONFIGURATION = Symbol('MCP_CONFIGURATION');

export const MAX_STORE_ENTRIES = 1000;
export const RETRY_AFTER_SECONDS = 5;
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_REQUESTS = 60;
/** Failed sign-ins (malformed or denied credentials) one client may make per window. */
export const FAILED_SIGN_IN_MAX = 10;
export const FAILED_SIGN_IN_WINDOW_MS = 60_000;
/** Client key used when the caller does not supply an address. */
export const ANONYMOUS_CLIENT = 'anonymous';
export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
export const AUTHORIZATION_CODE_TTL_MS = 60 * 1000;
export const TRANSACTION_TTL_MS = 10 * 60 * 1000;
export const CLIENT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const BINDING_COOKIE = 'kolibri_mcp_binding';
export const MAX_SUBJECT_LENGTH = 120;
