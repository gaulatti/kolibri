import { finishGeneratedSource } from './generated-source';

async function finish(files: Record<string, string>) {
  const finished = await finishGeneratedSource(
    Object.entries(files).map(([path, content]) => ({ path, content })),
  );
  return Object.fromEntries(
    finished.map(({ path, content }) => [path, content]),
  );
}

describe('finishGeneratedSource', () => {
  it('names the emitted file in relative imports so Node can load the package', async () => {
    const files = await finish({
      'kit/src/index.ts': "export * from './components';",
      'kit/src/components/index.ts': "export * from './Button';",
      'kit/src/components/Button/index.ts': "export * from './Button.view';",
      'kit/src/components/Button/Button.view.tsx':
        "import { useId } from 'react';\nimport { missing } from './missing';",
    });

    expect(files['kit/src/index.ts']).toBe(
      "export * from './components/index.js';\n",
    );
    expect(files['kit/src/components/index.ts']).toBe(
      "export * from './Button/index.js';\n",
    );
    expect(files['kit/src/components/Button/index.ts']).toBe(
      "export * from './Button.view.js';\n",
    );
    expect(files['kit/src/components/Button/Button.view.tsx']).toBe(
      "import { useId } from 'react';\nimport { missing } from './missing';\n",
    );
  });

  it('formats TypeScript and leaves every other file untouched', async () => {
    const files = await finish({
      'kit/src/Label.tsx':
        'export function Label() { return <label className="a"><span>Text</span></label>; }',
      'kit/kolibri.manifest.json': '{"components":{}}',
    });

    expect(files['kit/src/Label.tsx'].split('\n').length).toBeGreaterThan(5);
    expect(files['kit/kolibri.manifest.json']).toBe('{"components":{}}');
  });
});
