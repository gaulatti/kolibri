import * as fs from "node:fs";
import * as path from "node:path";

const repositoryRoot = path.resolve(__dirname, "../..");
const read = (relativePath: string): string =>
  fs.readFileSync(path.join(repositoryRoot, relativePath), "utf8");

describe("backend deployment logging", () => {
  const githubWorkflow = read(".github/workflows/backend-deploy.yml");
  const gitlabWorkflow = read(".gitlab-ci.yml");

  it.each([
    ["GitHub", githubWorkflow],
    ["GitLab", gitlabWorkflow],
  ])("uses bounded host-local logs in %s", (_name, workflow) => {
    expect(workflow).toContain("--log-driver=local");
    expect(workflow).toContain("--log-opt max-size=10m");
    expect(workflow).toContain("--log-opt max-file=3");
    expect(workflow).not.toContain("awslogs");
    expect(workflow).not.toContain("BACKEND_LOG_GROUP");
  });

  it("deploys from GitHub only after a green Kolibri CI run on main, and keeps GitLab manual", () => {
    // gaulatti/kolibri#24-3: the deploy starts when CI completes on main and runs only for a green push.
    expect(githubWorkflow).toMatch(
      /on:\s*\n\s+workflow_run:\s*\n\s+workflows: \["Kolibri CI"\]\s*\n\s+types: \[completed\]\s*\n\s+branches: \[main\]\s*\n/,
    );
    expect(githubWorkflow).not.toMatch(/^\s+(push|pull_request|workflow_dispatch):/m);
    expect(githubWorkflow.match(/github\.event\.workflow_run\.conclusion == 'success'/g)).toHaveLength(2);
    expect(gitlabWorkflow.match(/when: manual/g)).toHaveLength(6);
  });

  it("tags, pushes and deploys the image of the commit CI verified", () => {
    // gaulatti/kolibri#24-3: the image tag equals workflow_run.head_sha, never the branch head.
    const tags = githubWorkflow.match(/ghcr\.io\/\$\{\{ github\.repository \}\}:\$\{\{ [^}]+ \}\}/g) ?? [];
    expect(tags).toHaveLength(3);
    for (const tag of tags) expect(tag).toContain("github.event.workflow_run.head_sha");
    expect(githubWorkflow).not.toContain("github.sha");
    expect(githubWorkflow).toContain("ref: ${{ github.event.workflow_run.head_sha }}");
  });

  it("mounts only the Kolibri credentials file into the container, never the whole ~/.aws", () => {
    // gaulatti/kolibri#24-3: one Kolibri-only credentials file, read-only, at the SDK's default path.
    const mounts = githubWorkflow.match(/-v [^\s"]+/g) ?? [];
    expect(mounts).toEqual(["-v $AWS_CREDS:/home/node/.aws/credentials:ro"]);
    expect(githubWorkflow).toContain('AWS_CREDS="$HOME/.config/kolibri/aws-credentials"');
    expect(githubWorkflow).not.toContain("$HOME/.aws");
  });

  it("keeps the Helix script one sh -c block with no single quote inside it", () => {
    // The ssh step runs on a host whose login shell is fish; the whole script is wrapped in
    // sh -c '...'. A single quote inside the block (even in a comment, as in "Milano's") ends it
    // early and fish parses the rest: run 46338258797 failed that way.
    const start = githubWorkflow.indexOf("sh -c '");
    expect(start).toBeGreaterThan(-1);
    const end = githubWorkflow.indexOf("\n            '", start + "sh -c '".length);
    expect(end).toBeGreaterThan(start);
    expect(githubWorkflow.slice(start + "sh -c '".length, end)).not.toContain("'");
  });

  it("publishes the backend on loopback only (nginx proxies it; Milano probes the public URL)", () => {
    const published = githubWorkflow.match(/-p \S+/g) ?? [];
    expect(published).toEqual(["-p 127.0.0.1:$PORT:$PORT"]);
  });
});
