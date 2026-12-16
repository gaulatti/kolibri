import { escapeHtml } from './mcp-http';

export function renderConnectPage(publicUrl: string): string {
  const endpoint = escapeHtml(`${publicUrl}/mcp`);
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Kolibri MCP</title></head>
<body>
<h1>Kolibri MCP server</h1>
<p>Add this Streamable HTTP endpoint to your MCP client:</p>
<pre>${endpoint}</pre>
<p>Your client starts the OAuth sign-in. You then enter your Pompeii personal access token on the consent page. Read tools need <code>kolibri:libraries:read</code>. Generation requires a sign-in through the OAuth connector, not a bare personal access token.</p>
</body>
</html>
`;
}

export function renderConsentPage(input: {
  transactionId: string;
  csrf: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sign in to Kolibri MCP</title></head>
<body>
<h1>Sign in to Kolibri MCP</h1>
<form method="post" action="/oauth/callback" autocomplete="off">
<input type="hidden" name="transaction_id" value="${escapeHtml(input.transactionId)}">
<input type="hidden" name="csrf" value="${escapeHtml(input.csrf)}">
<label>Pompeii personal access token <input type="password" name="pat" required></label>
<button type="submit">Allow</button>
</form>
</body>
</html>
`;
}
