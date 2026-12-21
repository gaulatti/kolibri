import { Injectable } from '@nestjs/common';

export const HTTP_METHOD_LABELS = [
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
  'OTHER',
] as const;
export const HTTP_STATUS_CLASSES = ['1xx', '2xx', '3xx', '4xx', '5xx'] as const;
export const GENERATION_RUN_RESULTS = [
  'succeeded',
  'failed',
  'interrupted',
  'rejected',
] as const;
export const FIGMA_REQUEST_RESULTS = ['succeeded', 'failed'] as const;

export type HttpMethodLabel = (typeof HTTP_METHOD_LABELS)[number];
export type HttpStatusClass = (typeof HTTP_STATUS_CLASSES)[number];
export type GenerationRunResult = (typeof GENERATION_RUN_RESULTS)[number];
export type FigmaRequestResult = (typeof FIGMA_REQUEST_RESULTS)[number];

/** Used for requests that matched no route, so raw URLs never become labels. */
export const UNMATCHED_ROUTE = 'unmatched';

export const PROMETHEUS_CONTENT_TYPE =
  'text/plain; version=0.0.4; charset=utf-8';

const DURATION_BUCKETS_SECONDS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300,
  600, 1200, 1800, 3600,
];

type Labels = Readonly<Record<string, string>>;

type CounterSeries = { labels: Labels; value: number };
type HistogramSeries = {
  labels: Labels;
  buckets: number[];
  sum: number;
  count: number;
};

function seriesKey(labelNames: readonly string[], labels: Labels): string {
  return labelNames.map((name) => labels[name]).join('\u0000');
}

function escapeLabelValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');
}

function formatLabels(labels: Labels): string {
  const pairs = Object.entries(labels).map(
    ([name, value]) => `${name}="${escapeLabelValue(value)}"`,
  );
  return pairs.length ? `{${pairs.join(',')}}` : '';
}

function familyHeader(name: string, help: string, type: string): string[] {
  return [`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`];
}

class CounterFamily {
  private readonly series = new Map<string, CounterSeries>();

  constructor(
    private readonly name: string,
    private readonly help: string,
    private readonly labelNames: readonly string[],
  ) {}

  seed(labels: Labels): void {
    this.entry(labels);
  }

  increment(labels: Labels): void {
    this.entry(labels).value += 1;
  }

  render(): string[] {
    return [
      ...familyHeader(this.name, this.help, 'counter'),
      ...[...this.series.values()].map(
        ({ labels, value }) => `${this.name}${formatLabels(labels)} ${value}`,
      ),
    ];
  }

  private entry(labels: Labels): CounterSeries {
    const key = seriesKey(this.labelNames, labels);
    let series = this.series.get(key);
    if (!series) {
      series = { labels: pick(labels, this.labelNames), value: 0 };
      this.series.set(key, series);
    }
    return series;
  }
}

class HistogramFamily {
  private readonly series = new Map<string, HistogramSeries>();

  constructor(
    private readonly name: string,
    private readonly help: string,
    private readonly labelNames: readonly string[],
    private readonly bounds: readonly number[],
  ) {}

  seed(labels: Labels): void {
    this.entry(labels);
  }

  observe(labels: Labels, value: number): void {
    const series = this.entry(labels);
    series.count += 1;
    series.sum += value;
    this.bounds.forEach((bound, index) => {
      if (value <= bound) series.buckets[index] += 1;
    });
  }

  render(): string[] {
    const lines = familyHeader(this.name, this.help, 'histogram');
    for (const { labels, buckets, sum, count } of this.series.values()) {
      this.bounds.forEach((bound, index) => {
        lines.push(
          `${this.name}_bucket${formatLabels({ ...labels, le: String(bound) })} ${buckets[index]}`,
        );
      });
      lines.push(
        `${this.name}_bucket${formatLabels({ ...labels, le: '+Inf' })} ${count}`,
        `${this.name}_sum${formatLabels(labels)} ${sum}`,
        `${this.name}_count${formatLabels(labels)} ${count}`,
      );
    }
    return lines;
  }

  private entry(labels: Labels): HistogramSeries {
    const key = seriesKey(this.labelNames, labels);
    let series = this.series.get(key);
    if (!series) {
      series = {
        labels: pick(labels, this.labelNames),
        buckets: this.bounds.map(() => 0),
        sum: 0,
        count: 0,
      };
      this.series.set(key, series);
    }
    return series;
  }
}

class GaugeFamily {
  private value = 0;

  constructor(
    private readonly name: string,
    private readonly help: string,
  ) {}

  set(value: number): void {
    this.value = value;
  }

  increment(): void {
    this.value += 1;
  }

  decrement(): void {
    this.value -= 1;
  }

  render(): string[] {
    return [
      ...familyHeader(this.name, this.help, 'gauge'),
      `${this.name} ${this.value}`,
    ];
  }
}

function pick(labels: Labels, names: readonly string[]): Labels {
  return Object.fromEntries(names.map((name) => [name, labels[name]]));
}

/**
 * Process-local Prometheus registry for Kolibri. Every label value comes from a
 * closed set, a fixed route template, or a fixed label name, never from user input.
 */
@Injectable()
export class KolibriMetrics {
  private readonly httpRequests = new CounterFamily(
    'kolibri_http_requests_total',
    'HTTP requests handled, by method, route template and status class.',
    ['method', 'route', 'status_class'],
  );
  private readonly httpDurations = new HistogramFamily(
    'kolibri_http_request_duration_seconds',
    'HTTP request duration in seconds, by method and route template.',
    ['method', 'route'],
    DURATION_BUCKETS_SECONDS,
  );
  private readonly generationRuns = new CounterFamily(
    'kolibri_generation_runs_total',
    'Generation runs by result.',
    ['result'],
  );
  private readonly generationDurations = new HistogramFamily(
    'kolibri_generation_run_duration_seconds',
    'Duration in seconds of generation runs that started processing.',
    [],
    DURATION_BUCKETS_SECONDS,
  );
  private readonly generationActive = new GaugeFamily(
    'kolibri_generation_runs_active',
    'Generation runs currently being processed.',
  );
  private readonly figmaRequests = new CounterFamily(
    'kolibri_figma_requests_total',
    'Requests sent to Figma, by result.',
    ['result'],
  );
  private readonly acceptedTokens = new CounterFamily(
    'kolibri_auth_accepted_tokens_total',
    'Access tokens accepted for an authenticated request, by configured Cognito pool.',
    ['pool'],
  );
  private readonly databaseReady = new GaugeFamily(
    'kolibri_database_ready',
    'Whether the last database probe succeeded (1) or failed (0).',
  );

  constructor() {
    for (const result of GENERATION_RUN_RESULTS) {
      this.generationRuns.seed({ result });
    }
    for (const result of FIGMA_REQUEST_RESULTS) {
      this.figmaRequests.seed({ result });
    }
    this.generationDurations.seed({});
  }

  recordHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    durationSeconds: number,
  ): void {
    const labels = {
      method: httpMethodLabel(method),
      route,
    };
    this.httpRequests.increment({
      ...labels,
      status_class: httpStatusClass(statusCode),
    });
    this.httpDurations.observe(labels, durationSeconds);
  }

  recordGenerationRun(result: GenerationRunResult): void {
    this.generationRuns.increment({ result });
  }

  observeGenerationRunDuration(durationSeconds: number): void {
    this.generationDurations.observe({}, durationSeconds);
  }

  generationRunStarted(): void {
    this.generationActive.increment();
  }

  generationRunFinished(): void {
    this.generationActive.decrement();
  }

  recordFigmaRequest(result: FigmaRequestResult): void {
    this.figmaRequests.increment({ result });
  }

  /** Once per accepted authenticated request, labelled with its configured pool. */
  recordAcceptedToken(pool: string): void {
    this.acceptedTokens.increment({ pool });
  }

  setDatabaseReady(ready: boolean): void {
    this.databaseReady.set(ready ? 1 : 0);
  }

  render(): string {
    const lines = [
      ...this.httpRequests.render(),
      ...this.httpDurations.render(),
      ...this.generationRuns.render(),
      ...this.generationDurations.render(),
      ...this.generationActive.render(),
      ...this.figmaRequests.render(),
      ...this.acceptedTokens.render(),
      ...this.databaseReady.render(),
    ];
    return `${lines.join('\n')}\n`;
  }
}

export function httpMethodLabel(method: string): HttpMethodLabel {
  return (HTTP_METHOD_LABELS as readonly string[]).includes(method)
    ? (method as HttpMethodLabel)
    : 'OTHER';
}

export function httpStatusClass(statusCode: number): HttpStatusClass {
  const digit = Math.floor(statusCode / 100);
  return digit >= 1 && digit <= 5 ? (`${digit}xx` as HttpStatusClass) : '5xx';
}
