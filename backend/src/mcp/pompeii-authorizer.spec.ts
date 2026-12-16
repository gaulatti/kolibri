import { UnconfiguredPompeiiAuthorizer } from './pompeii-authorizer';

describe('UnconfiguredPompeiiAuthorizer', () => {
  it('answers undecidable so /mcp fails closed until the Authorize client is bound', async () => {
    await expect(
      new UnconfiguredPompeiiAuthorizer().authorize(),
    ).resolves.toEqual({ decision: 'undecidable' });
  });
});
