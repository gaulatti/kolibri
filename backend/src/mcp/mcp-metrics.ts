import { Injectable } from '@nestjs/common';

export const REQUEST_OUTCOMES = [
  'ok',
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'method_not_allowed',
  'rate_limited',
  'unavailable',
] as const;

export const AUTH_DECISIONS = [
  'allow',
  'deny',
  'undecidable',
  'malformed',
  'missing',
  'oauth_token',
  'rate_limited',
] as const;

export const TOOL_NAMES = [
  'list_design_systems',
  'get_library',
  'list_generations',
  'start_generation',
  'unknown',
] as const;

export const TOOL_OUTCOMES = [
  'ok',
  'error',
  'forbidden',
  'refused_token',
  'refused_confirmation',
  'dry_run',
  'queued',
] as const;

export type RequestOutcome = (typeof REQUEST_OUTCOMES)[number];
export type AuthDecision = (typeof AUTH_DECISIONS)[number];
export type ToolName = (typeof TOOL_NAMES)[number];
export type ToolOutcome = (typeof TOOL_OUTCOMES)[number];

function zeroed<const L extends readonly string[]>(
  labels: L,
): Record<L[number], number> {
  const counts = {} as Record<L[number], number>;
  for (const label of labels) counts[label as L[number]] = 0;
  return counts;
}

/** Three counters whose label values come only from the closed sets above. */
@Injectable()
export class McpMetrics {
  private readonly requests = zeroed(REQUEST_OUTCOMES);
  private readonly authDecisions = zeroed(AUTH_DECISIONS);
  private readonly toolCalls: Record<ToolName, Record<ToolOutcome, number>> = {
    list_design_systems: zeroed(TOOL_OUTCOMES),
    get_library: zeroed(TOOL_OUTCOMES),
    list_generations: zeroed(TOOL_OUTCOMES),
    start_generation: zeroed(TOOL_OUTCOMES),
    unknown: zeroed(TOOL_OUTCOMES),
  };

  recordRequest(outcome: RequestOutcome): void {
    this.requests[outcome] += 1;
  }

  recordAuthDecision(decision: AuthDecision): void {
    this.authDecisions[decision] += 1;
  }

  recordToolCall(tool: ToolName, outcome: ToolOutcome): void {
    this.toolCalls[tool][outcome] += 1;
  }

  render(): string {
    const lines = [
      '# TYPE mcp_requests_total counter',
      ...Object.entries(this.requests).map(
        ([outcome, count]) =>
          `mcp_requests_total{outcome="${outcome}"} ${count}`,
      ),
      '# TYPE mcp_auth_decisions_total counter',
      ...Object.entries(this.authDecisions).map(
        ([decision, count]) =>
          `mcp_auth_decisions_total{decision="${decision}"} ${count}`,
      ),
      '# TYPE mcp_tool_calls_total counter',
    ];
    for (const [tool, outcomes] of Object.entries(this.toolCalls)) {
      for (const [outcome, count] of Object.entries(outcomes)) {
        lines.push(
          `mcp_tool_calls_total{tool="${tool}",outcome="${outcome}"} ${count}`,
        );
      }
    }
    return `${lines.join('\n')}\n`;
  }
}
