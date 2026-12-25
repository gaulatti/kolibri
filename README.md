# Kolibri

Kolibri turns a Figma design system into a React component library. Point it at a
Figma file and it gives you an npm package: CSS design tokens, typed components,
and a Storybook story for each one.

```tsx
import '@acme/kit/styles/kolibri.css';
import { Button, Checkbox } from '@acme/kit';

export function App() {
  return (
    <form>
      <Checkbox aria-label="Accept the terms" />
      <Button type="submit">Subscribe</Button>
    </form>
  );
}
```

Generated components are ordinary source code. This is part of the `Button` that
Kolibri writes:

```tsx
export type ButtonViewProps = PropsWithChildren<HTMLAttributes<HTMLElement>> & {
  variant?: 'primary' | 'secondary';
  slots?: Partial<Record<ButtonPart, ElementType>>;
  partProps?: Partial<Record<ButtonPart, ButtonPartPropsValue>>;
};
```

## How it works

1. You sign in, create a design system, and save a Figma file key and access token.
2. Kolibri reads the file and extracts tokens, components, variants, and images.
3. It generates the package. You download it, or have Kolibri publish it to npm.

Dialogs, accordions, tabs, tooltips, popovers, and menus come with keyboard and
ARIA behavior when the Figma layers name the parts that behavior needs. Without
those names, and always for switches and radio groups, you get the visual
component and supply the behavior yourself.
[Component contracts](docs/component-contracts.md) lists the layer names. Run the
[Figma compatibility prompt](docs/figma-compatibility-prompt.md) on a file before
you generate from it for the first time.

## Run it locally

You need Docker and an Amazon Cognito user pool for sign-in.
[Self-hosting](docs/self-hosting.md) explains how to create the pool.

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
docker compose up --build --watch
```

Put the same Cognito app client ID in both files. The web app listens on
`http://localhost:5188` and the API on `http://localhost:3188`. Records, secrets,
and generated packages stay in local Docker volumes, so no AWS credentials are
needed.

## Repository layout

| Folder | Contents |
| --- | --- |
| [`backend/`](backend/README.md) | NestJS API and the generation pipeline |
| [`frontend/`](frontend/README.md) | React web app |
| [`infrastructure/`](infrastructure/README.md) | AWS CDK stack and production runbook |
| `contract/` | [Renderer-neutral component schema](docs/neutral-contract-release.md) |
| `conformance/` | [Check of that schema against another library](docs/bleecker-toggle-conformance.md) |

## Documentation

- [Architecture](docs/architecture.md): components, data, and trust boundaries
- [Generation pipeline](docs/generation-pipeline.md): from Figma file to package
- [HTTP API](docs/api.md) and [MCP server](docs/mcp.md)
- [Self-hosting](docs/self-hosting.md) and [operations](docs/operations.md)

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md) before proposing a change. Report
vulnerabilities as described in [SECURITY.md](SECURITY.md), not in a public issue.
