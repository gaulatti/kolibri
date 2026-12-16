import { Injectable } from '@nestjs/common';

/** Label value used for anything outside a closed set. */
export const OTHER = 'other';

export const REQUEST_OUTCOMES = [
  'ok',
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'method_not_allowed',
  'rate_limited',
  'unavailable',
  OTHER,
] as const;

export const AUTH_RESULTS = [
  'allow',
  'deny',
  'undecidable',
  'malformed',
  'missing',
  'oauth_token',
  'rate_limited',
  OTHER,
] as const;

export const TOOL_NAMES = [
  'list_design_systems',
  'get_library',
  'list_generations',
  'start_generation',
  OTHER,
] as const;

export const TOOL_RESULTS = [
  'ok',
  'error',
  'forbidden',
  'refused_token',
  'refused_confirmation',
  'dry_run',
  'queued',
  OTHER,
] as const;

export const OAUTH_STEPS = [
  'register',
  'authorize',
  'callback',
  'token',
  OTHER,
] as const;

export const OAUTH_RESULTS = [
  'ok',
  'bad_request',
  'forbidden',
  'unavailable',
  OTHER,
] as const;

export type RequestOutcome = (typeof REQUEST_OUTCOMES)[number];
export type AuthDecision = (typeof AUTH_RESULTS)[number];
export type ToolName = (typeof TOOL_NAMES)[number];
export type ToolOutcome = (typeof TOOL_RESULTS)[number];
export type OAuthStep = (typeof OAUTH_STEPS)[number];
export type OAuthResult = (typeof OAUTH_RESULTS)[number];

/**
 * One counter family whose label values come only from closed sets. A value
 * outside its set is counted under `other`, so user input never becomes a label.
 */
class ClosedCounter {
  private readonly counts = new Map<string, number>();

  constructor(
    readonly name: string,
    private readonly labels: readonly string[],
    private readonly sets: readonly (readonly string[])[],
  ) {
    for (const combination of this.combinations(0, [])) {
      this.counts.set(combination.join('\u0000'), 0);
    }
  }

  increment(...values: string[]): void {
    const normalized = values.map((value, index) =>
      this.sets[index].includes(value) ? value : OTHER,
    );
    // Every combination of closed values is seeded in the constructor, so the key exists.
    const key = normalized.join('\u0000');
    this.counts.set(key, (this.counts.get(key) as number) + 1);
  }

  render(): string[] {
    const lines = [`# TYPE ${this.name} counter`];
    for (const [key, count] of this.counts) {
      const values = key.split('\u0000');
      const pairs = this.labels.map(
        (label, index) => `${label}="${values[index]}"`,
      );
      lines.push(`${this.name}{${pairs.join(',')}} ${count}`);
    }
    return lines;
  }

  private combinations(index: number, prefix: string[]): string[][] {
    if (index === this.sets.length) return [prefix];
    return this.sets[index].flatMap((value) =>
      this.combinations(index + 1, [...prefix, value]),
    );
  }
}

/** Four counter families with closed label sets, rendered in Prometheus text format. */
@Injectable()
export class McpMetrics {
  private readonly requests = new ClosedCounter(
    'kolibri_mcp_requests_total',
    ['outcome'],
    [REQUEST_OUTCOMES],
  );
  private readonly authDecisions = new ClosedCounter(
    'kolibri_mcp_auth_total',
    ['result'],
    [AUTH_RESULTS],
  );
  private readonly toolCalls = new ClosedCounter(
    'kolibri_mcp_tool_calls_total',
    ['tool', 'result'],
    [TOOL_NAMES, TOOL_RESULTS],
  );
  private readonly oauthSteps = new ClosedCounter(
    'kolibri_mcp_oauth_total',
    ['step', 'result'],
    [OAUTH_STEPS, OAUTH_RESULTS],
  );

  recordRequest(outcome: string): void {
    this.requests.increment(outcome);
  }

  recordAuthDecision(result: string): void {
    this.authDecisions.increment(result);
  }

  recordToolCall(tool: string, result: string): void {
    this.toolCalls.increment(tool, result);
  }

  recordOAuth(step: string, result: string): void {
    this.oauthSteps.increment(step, result);
  }

  render(): string {
    const lines = [
      ...this.requests.render(),
      ...this.authDecisions.render(),
      ...this.toolCalls.render(),
      ...this.oauthSteps.render(),
    ];
    return `${lines.join('\n')}\n`;
  }
}
