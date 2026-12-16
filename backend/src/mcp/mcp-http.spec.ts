import { asRecord, escapeHtml, readCookie } from './mcp-http';

describe('mcp-http helpers', () => {
  it('treats only plain objects as records', () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expect(asRecord(null)).toEqual({});
    expect(asRecord(['x'])).toEqual({});
    expect(asRecord('text')).toEqual({});
  });

  it('reads a named cookie, keeping any equals signs inside its value', () => {
    expect(readCookie(undefined, 'kolibri_mcp_binding')).toBeUndefined();
    expect(readCookie('other=1', 'kolibri_mcp_binding')).toBeUndefined();
    expect(
      readCookie('a=1; kolibri_mcp_binding=ab=cd; b=2', 'kolibri_mcp_binding'),
    ).toBe('ab=cd');
  });

  it('escapes characters that are significant in HTML', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });
});
