import { renderConnectPage, renderConsentPage } from './connect-page';

describe('connect and consent pages', () => {
  it('renders the connect page with an escaped endpoint', () => {
    const html = renderConnectPage('https://api.example.test"x');
    expect(html).toContain('&quot;x/mcp');
    expect(html).toContain('kolibri:libraries:read');
    expect(html).toContain('<title>Kolibri MCP</title>');
  });

  it('renders a consent form that posts to the callback with escaped hidden fields', () => {
    const html = renderConsentPage({
      transactionId: 'tx"1',
      csrf: 'sig<2>',
    });
    expect(html).toContain('action="/oauth/callback"');
    expect(html).toContain('value="tx&quot;1"');
    expect(html).toContain('value="sig&lt;2&gt;"');
    expect(html).toContain('name="pat" required');
  });
});
