import {
  httpMethodLabel,
  httpStatusClass,
  KolibriMetrics,
  UNMATCHED_ROUTE,
} from './kolibri-metrics';

describe('KolibriMetrics', () => {
  let metrics: KolibriMetrics;

  beforeEach(() => {
    metrics = new KolibriMetrics();
  });

  it('exposes every family with zero-valued series before any traffic', () => {
    const output = metrics.render();

    expect(output.endsWith('\n')).toBe(true);
    expect(output).toContain(
      '# HELP kolibri_http_requests_total HTTP requests handled, by method, route template and status class.',
    );
    expect(output).toContain('# TYPE kolibri_http_requests_total counter');
    expect(output).toContain(
      '# TYPE kolibri_http_request_duration_seconds histogram',
    );
    expect(output).toContain('# TYPE kolibri_generation_runs_active gauge');
    expect(output).toContain('kolibri_generation_runs_active 0');
    expect(output).toContain('kolibri_database_ready 0');
    for (const result of ['succeeded', 'failed', 'interrupted', 'rejected']) {
      expect(output).toContain(
        `kolibri_generation_runs_total{result="${result}"} 0`,
      );
    }
    expect(output).toContain(
      'kolibri_figma_requests_total{result="succeeded"} 0',
    );
    expect(output).toContain('kolibri_figma_requests_total{result="failed"} 0');
    expect(output).toContain(
      'kolibri_generation_run_duration_seconds_bucket{le="+Inf"} 0',
    );
    expect(output).toContain('kolibri_generation_run_duration_seconds_count 0');
  });

  it('counts HTTP requests by method, route template and status class', () => {
    metrics.recordHttpRequest('GET', '/design-systems/:id', 200, 0.02);
    metrics.recordHttpRequest('GET', '/design-systems/:id', 404, 0.02);
    metrics.recordHttpRequest('POST', '/generations', 503, 0.4);

    const output = metrics.render();
    expect(output).toContain(
      'kolibri_http_requests_total{method="GET",route="/design-systems/:id",status_class="2xx"} 1',
    );
    expect(output).toContain(
      'kolibri_http_requests_total{method="GET",route="/design-systems/:id",status_class="4xx"} 1',
    );
    expect(output).toContain(
      'kolibri_http_requests_total{method="POST",route="/generations",status_class="5xx"} 1',
    );
  });

  it('records cumulative duration buckets, sum and count per label set', () => {
    metrics.recordHttpRequest('GET', '/health', 200, 0.003);
    metrics.recordHttpRequest('GET', '/health', 200, 0.2);
    metrics.recordHttpRequest('GET', '/health', 200, 7200);

    const output = metrics.render();
    expect(output).toContain(
      'kolibri_http_request_duration_seconds_bucket{method="GET",route="/health",le="0.005"} 1',
    );
    expect(output).toContain(
      'kolibri_http_request_duration_seconds_bucket{method="GET",route="/health",le="0.25"} 2',
    );
    expect(output).toContain(
      'kolibri_http_request_duration_seconds_bucket{method="GET",route="/health",le="3600"} 2',
    );
    expect(output).toContain(
      'kolibri_http_request_duration_seconds_bucket{method="GET",route="/health",le="+Inf"} 3',
    );
    expect(output).toContain(
      'kolibri_http_request_duration_seconds_count{method="GET",route="/health"} 3',
    );
    expect(output).toContain(
      'kolibri_http_request_duration_seconds_sum{method="GET",route="/health"} 7200.203',
    );
  });

  it('maps unexpected methods to OTHER and never echoes them as labels', () => {
    metrics.recordHttpRequest('PROPFIND', UNMATCHED_ROUTE, 404, 0.01);

    const output = metrics.render();
    expect(output).toContain(
      'kolibri_http_requests_total{method="OTHER",route="unmatched",status_class="4xx"} 1',
    );
    expect(output).not.toContain('PROPFIND');
  });

  it('escapes label values that contain quotes, backslashes or newlines', () => {
    metrics.recordHttpRequest('GET', 'a"b\\c\nd', 200, 0.01);

    expect(metrics.render()).toContain('route="a\\"b\\\\c\\nd"');
  });

  it('tracks generation outcomes, duration and the active gauge', () => {
    metrics.generationRunStarted();
    metrics.generationRunStarted();
    metrics.generationRunFinished();
    metrics.recordGenerationRun('succeeded');
    metrics.recordGenerationRun('succeeded');
    metrics.recordGenerationRun('rejected');
    metrics.observeGenerationRunDuration(12);

    const output = metrics.render();
    expect(output).toContain('kolibri_generation_runs_active 1');
    expect(output).toContain(
      'kolibri_generation_runs_total{result="succeeded"} 2',
    );
    expect(output).toContain(
      'kolibri_generation_runs_total{result="rejected"} 1',
    );
    expect(output).toContain(
      'kolibri_generation_run_duration_seconds_bucket{le="10"} 0',
    );
    expect(output).toContain(
      'kolibri_generation_run_duration_seconds_bucket{le="30"} 1',
    );
    expect(output).toContain('kolibri_generation_run_duration_seconds_sum 12');
    expect(output).toContain('kolibri_generation_run_duration_seconds_count 1');
  });

  it('counts Figma requests and reports database readiness', () => {
    metrics.recordFigmaRequest('succeeded');
    metrics.recordFigmaRequest('failed');
    metrics.recordFigmaRequest('failed');
    metrics.setDatabaseReady(true);

    let output = metrics.render();
    expect(output).toContain(
      'kolibri_figma_requests_total{result="succeeded"} 1',
    );
    expect(output).toContain('kolibri_figma_requests_total{result="failed"} 2');
    expect(output).toContain('kolibri_database_ready 1');

    metrics.setDatabaseReady(false);
    output = metrics.render();
    expect(output).toContain('kolibri_database_ready 0');
  });

  it('maps HTTP methods to the closed label set', () => {
    expect(httpMethodLabel('GET')).toBe('GET');
    expect(httpMethodLabel('OPTIONS')).toBe('OPTIONS');
    expect(httpMethodLabel('TRACE')).toBe('OTHER');
  });

  it('maps status codes to classes and clamps out-of-range codes to 5xx', () => {
    expect(httpStatusClass(101)).toBe('1xx');
    expect(httpStatusClass(204)).toBe('2xx');
    expect(httpStatusClass(302)).toBe('3xx');
    expect(httpStatusClass(401)).toBe('4xx');
    expect(httpStatusClass(599)).toBe('5xx');
    expect(httpStatusClass(0)).toBe('5xx');
    expect(httpStatusClass(600)).toBe('5xx');
  });
});
