import { KolibriMetrics } from './kolibri-metrics';

describe('kolibri_auth_accepted_tokens_total', () => {
  it('exposes the family with a HELP and TYPE line before any token is accepted', () => {
    const output = new KolibriMetrics().render();

    expect(output).toContain(
      '# HELP kolibri_auth_accepted_tokens_total Access tokens accepted for an authenticated request, by configured Cognito pool.',
    );
    expect(output).toContain(
      '# TYPE kolibri_auth_accepted_tokens_total counter',
    );
  });

  it('counts each accepted authenticated request under its pool label', () => {
    const metrics = new KolibriMetrics();

    metrics.recordAcceptedToken('gaulatti');
    metrics.recordAcceptedToken('gaulatti');
    metrics.recordAcceptedToken('legacy');

    const output = metrics.render();
    expect(output).toContain(
      'kolibri_auth_accepted_tokens_total{pool="gaulatti"} 2',
    );
    expect(output).toContain(
      'kolibri_auth_accepted_tokens_total{pool="legacy"} 1',
    );
  });
});
