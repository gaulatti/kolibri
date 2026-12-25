import type { Diagnostic } from '../figma-importer/figma-importer.types';
import {
  safeErrorMetadata,
  sanitizeLogText,
} from '../observability/safe-error';

export const SAFE_FAILURE_SUMMARY =
  'Generation failed. Check the design-system configuration and try again.';
export const SAFE_INTERRUPTED_SUMMARY =
  'GENERATION_INTERRUPTED — Generation was interrupted before it completed. Start it again.';
export const ACTIVE_RUN_LIMIT_SUMMARY =
  'Too many generations are already in progress. Wait for one to finish and try again.';
const SAFE_PUBLICATION_FAILURE_SUMMARY =
  'The package was generated, but npm publication failed. Check the npm configuration and try again.';

const FIGMA_TOKEN_STEPS =
  "Create a new personal access token in Figma (Settings → Security → Personal access tokens, with read access to file content) and save it in this design system's settings.";

/**
 * Names a Figma refusal the person can act on, from Figma's status and its
 * sanitized response body. Undefined for any other failure.
 */
export function figmaFailure(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== 'FigmaRequestError') {
    return undefined;
  }
  const { statusCode, stderr } = error as Error & {
    statusCode?: number;
    stderr?: string;
  };
  const detail = (stderr ?? '').toLowerCase();
  if (
    (statusCode === 401 || statusCode === 403) &&
    detail.includes('expired')
  ) {
    return `FIGMA_TOKEN_EXPIRED — The Figma access token has expired. ${FIGMA_TOKEN_STEPS}`;
  }
  if (
    statusCode === 401 ||
    (statusCode === 403 && detail.includes('invalid token'))
  ) {
    return `FIGMA_TOKEN_INVALID — Figma does not accept the saved access token. ${FIGMA_TOKEN_STEPS}`;
  }
  if (statusCode === 403) {
    return "FIGMA_ACCESS_DENIED — The saved Figma access token cannot open this file. Use a token from a Figma account that can view the file, or a token with read access to file content, and save it in this design system's settings.";
  }
  if (statusCode === 404) {
    return "FIGMA_FILE_NOT_FOUND — Figma has no file with the saved file key. Check the Figma file URL in this design system's settings.";
  }
  if (statusCode === 429) {
    return 'FIGMA_RATE_LIMITED — Figma is limiting requests for this token. Try again in a few minutes.';
  }
  return undefined;
}

export function safeOperationalFailure(operation: string): string {
  const failures: Record<string, string> = {
    loading_figma_file:
      'SOURCE_RETRIEVAL_FAILED — The Figma file could not be retrieved.',
    storing_raw_snapshot:
      'STORAGE_FAILED — The source snapshot could not be stored.',
    normalizing:
      'NORMALIZATION_FAILED — The Figma file could not be normalized.',
    persisting_diagnostics:
      'DIAGNOSTIC_STORAGE_FAILED — Generation diagnostics could not be stored.',
    loading_figma_images:
      'FIGMA_IMAGE_RETRIEVAL_FAILED — Figma image assets could not be retrieved.',
    assembling_package:
      'PACKAGE_GENERATION_FAILED — The package could not be assembled.',
    storing_package:
      'STORAGE_FAILED — The generated package could not be stored.',
    persisting_success:
      'GENERATION_STATE_FAILED — The completed generation could not be saved.',
  };
  return (
    failures[operation] ??
    'GENERATION_RUNTIME_FAILED — Generation stopped unexpectedly.'
  );
}

export function safePublicationFailureSummary(
  error: unknown,
  redactions: Array<string | undefined>,
): string {
  const metadata = safeErrorMetadata(error, redactions);
  const detail = metadata.stderr ?? metadata.stdout ?? metadata.errorMessage;
  if (!detail) return SAFE_PUBLICATION_FAILURE_SUMMARY;
  return sanitizeLogText(
    `The package was generated, but npm publication failed. ${detail}`,
    redactions,
    1_000,
  );
}

export function safeDiagnosticMessage(diagnostic: Diagnostic): string {
  const details = [
    cleanDiagnosticText(diagnostic.code) || 'GENERATION_DIAGNOSTIC',
    cleanDiagnosticText(diagnostic.message) || 'Generation diagnostic',
    diagnostic.component
      ? `Component: ${cleanDiagnosticText(diagnostic.component)}`
      : null,
    diagnostic.nodeId
      ? `Node: ${cleanDiagnosticText(diagnostic.nodeId)}`
      : null,
  ].filter((value): value is string => Boolean(value));
  return details.join(' — ').slice(0, 1000);
}

function cleanDiagnosticText(value: string): string {
  return [...value]
    .map((character) => {
      const codePoint = character.codePointAt(0) as number;
      return codePoint <= 31 || codePoint === 127 ? ' ' : character;
    })
    .join('')
    .trim();
}
