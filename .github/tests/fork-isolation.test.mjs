import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import test from 'node:test';
import {parse} from 'yaml';
import {allowed, evaluate} from './workflow-expressions.mjs';

// Unit test: it parses the workflow files and evaluates their conditions with GitHub's expression
// engine. It starts no service, database, network client or runner.
const workflowsUrl = new URL('../workflows/', import.meta.url);
const workflows = Object.fromEntries(readdirSync(workflowsUrl)
  .filter(file => /\.ya?ml$/.test(file))
  .map(file => [file, parse(readFileSync(new URL(file, workflowsUrl), 'utf8'))]));
const ci = workflows['ci.yml'];
const sameRepository = 'github.event.pull_request.head.repo.full_name == github.repository';

function triggers(workflow) {
  const on = workflow.on ?? workflow[true];
  if (typeof on === 'string') return [on];
  return Array.isArray(on) ? on : Object.keys(on ?? {});
}

// A pull_request_target context for either a same-repository or a fork head, with explicit gate and assessment outcomes.
function pullRequestTarget({fork, draft = false, gate = 'success', assessment = 'success'}) {
  return {
    github: {event_name: 'pull_request_target', repository: 'gaulatti/kolibri', ref: 'refs/heads/main', run_id: 1,
      event: {deleted: false, pull_request: {number: 24, draft, head: {sha: 'a'.repeat(40), repo: {full_name: fork ? 'external/contribution' : 'gaulatti/kolibri'}}}}},
    inputs: {pull_request: '', check_author: false},
    needs: {
      'resolve-clouseau': {result: 'success', outputs: {sha: 'b'.repeat(40), digest: 'c'.repeat(64)}},
      'assess-intent': {result: assessment, outputs: {number: '24', 'review-record': '{}',
        assessment: JSON.stringify({record_digest: 'd'.repeat(64), repair_digest: 'e'.repeat(64)})}},
      'approve-and-merge': {result: gate, outputs: {}},
    },
  };
}

function pullRequest({fork}) {
  return {
    github: {event_name: 'pull_request', repository: 'gaulatti/kolibri', ref: 'refs/heads/fix', run_id: 2,
      event: {pull_request: {number: 24, draft: false, head: {sha: 'a'.repeat(40), repo: {full_name: fork ? 'external/contribution' : 'gaulatti/kolibri'}}}}},
    inputs: {pull_request: '', check_author: false},
    needs: {'resolve-clouseau': {result: 'success', outputs: {sha: 'b'.repeat(40), digest: 'c'.repeat(64)}}},
  };
}

const pullRequestTargetContexts = [];
for (const fork of [false, true]) for (const draft of [false, true]) for (const gate of ['success', 'failure'])
  for (const assessment of ['success', 'failure', 'skipped']) pullRequestTargetContexts.push(pullRequestTarget({fork, draft, gate, assessment}));

const forkContexts = pullRequestTargetContexts.filter(c => c.github.event.pull_request.head.repo.full_name !== 'gaulatti/kolibri');

const writes = job => {
  const permissions = job.permissions;
  const text = JSON.stringify(job);
  if (permissions === 'write-all') return true;
  const writePermission = permissions && typeof permissions === 'object' &&
    Object.values(permissions).some(value => value !== 'read' && value !== 'none');
  return Boolean(writePermission) || text.includes('secrets.') || text.includes('gh pr merge');
};

// A job runs when its job-level condition holds and at least one of its steps does.
const runs = (job, c) => allowed(job.if, c) && (job.steps ?? []).some(step => allowed(step.if, c));
const guarded = expression => String(expression ?? '').includes(sameRepository);

test('every privileged job reachable from pull_request_target carries the same-repository condition', () => {
  const privileged = Object.entries(ci.jobs).filter(([, job]) => writes(job));
  assert.ok(privileged.length >= 4, 'the privileged job set must not shrink silently');
  for (const [name, job] of privileged) {
    for (const c of forkContexts) assert.equal(runs(job, c), false, `${name} must not run for a fork head`);
    const reachable = pullRequestTargetContexts.some(c => !forkContexts.includes(c) && runs(job, c));
    if (!reachable) continue;
    assert.ok(guarded(job.if) || job.steps.every(step => guarded(step.if)), `${name} lacks the same-repository condition`);
  }
});

test('a fork pull request approval check never reports as approve-and-merge', () => {
  const name = ci.jobs['approve-and-merge'].name;
  for (const c of forkContexts) assert.notEqual(evaluate(name, c).coerceString(), 'approve-and-merge');
  for (const c of pullRequestTargetContexts.filter(c => !forkContexts.includes(c) && !c.github.event.pull_request.draft)) {
    assert.equal(evaluate(name, c).coerceString(), 'approve-and-merge');
  }
});

test('a fork pull request runs verification only, with read-only permissions and no secrets', () => {
  assert.deepEqual(ci.permissions, {contents: 'read'});
  const forkPullRequest = pullRequest({fork: true});
  for (const [name, job] of Object.entries(ci.jobs)) {
    if (!runs(job, forkPullRequest)) continue;
    assert.ok(!writes(job), name);
    assert.ok(!JSON.stringify(job).includes('secrets.'), name);
  }
});

test('no workflow triggered by pull_request or pull_request_target uses a self-hosted runner', () => {
  const checked = [];
  for (const [file, workflow] of Object.entries(workflows)) {
    if (!triggers(workflow).some(event => ['pull_request', 'pull_request_target'].includes(event))) continue;
    checked.push(file);
    for (const [name, job] of Object.entries(workflow.jobs)) {
      assert.ok(!JSON.stringify(job['runs-on'] ?? '').includes('self-hosted'), `${file}:${name}`);
    }
  }
  assert.ok(checked.includes('ci.yml'));
});
