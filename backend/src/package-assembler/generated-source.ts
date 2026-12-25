import { posix } from 'node:path';
import * as estreePlugin from 'prettier/plugins/estree';
import * as typescriptPlugin from 'prettier/plugins/typescript';
import { format } from 'prettier/standalone';
import type { GeneratedArtifact } from '../figma-importer/figma-importer.types';

const TYPESCRIPT_FILE = /\.tsx?$/;
const RELATIVE_SPECIFIER = /(\bfrom\s+|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\2/g;

/**
 * Prepares generated TypeScript for people and for Node: relative imports name
 * the emitted file, because Node does not guess extensions or directory
 * indexes, and the source is formatted. Other artifacts pass through unchanged.
 */
export async function finishGeneratedSource(
  artifacts: GeneratedArtifact[],
): Promise<GeneratedArtifact[]> {
  const paths = new Set(artifacts.map((artifact) => artifact.path));
  return Promise.all(
    artifacts.map(async (artifact) =>
      TYPESCRIPT_FILE.test(artifact.path)
        ? {
            ...artifact,
            content: await format(withFileImports(artifact, paths), {
              parser: 'typescript',
              plugins: [estreePlugin, typescriptPlugin],
              singleQuote: true,
              trailingComma: 'all',
            }),
          }
        : artifact,
    ),
  );
}

function withFileImports(
  artifact: GeneratedArtifact,
  paths: ReadonlySet<string>,
): string {
  const directory = posix.dirname(artifact.path);
  return artifact.content.replace(
    RELATIVE_SPECIFIER,
    (statement, keyword: string, quote: string, specifier: string) => {
      const target = posix.join(directory, specifier);
      const suffix = ['', '/index'].find(
        (candidate) =>
          paths.has(`${target}${candidate}.ts`) ||
          paths.has(`${target}${candidate}.tsx`),
      );
      return suffix === undefined
        ? statement
        : `${keyword}${quote}${specifier}${suffix}.js${quote}`;
    },
  );
}
