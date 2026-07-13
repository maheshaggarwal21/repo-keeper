import test from 'node:test';
import assert from 'node:assert/strict';
import { assessFreshness, bumpLevel, parseVersion, requiredNodeMajor, buildUpdatePlan, NODE_EOL } from '../src/freshness.js';
import { renderFreshness } from '../src/report.js';

// A scan stub shaped like scanRepo()'s output.
function scanStub(over = {}) {
  return {
    name: 'demo',
    path: '/x/demo',
    stacks: ['Node.js'],
    manifest: { engines: { node: '>=20' }, hasTest: true, hasStart: true, hasBuild: true, depCount: 3, ...over.manifest },
    structure: { totalFiles: 10 },
    signals: { hasLockfile: true, hasTests: true, ...over.signals },
    lastActivityDays: 30,
    ...over
  };
}

test('parseVersion and bumpLevel classify the gap', () => {
  assert.deepEqual(parseVersion('4.18.2'), { major: 4, minor: 18, patch: 2 });
  assert.equal(parseVersion('not-a-version'), null);
  assert.equal(bumpLevel('4.18.2', '5.0.0'), 'major');
  assert.equal(bumpLevel('4.18.2', '4.19.0'), 'minor');
  assert.equal(bumpLevel('4.18.2', '4.18.4'), 'patch');
  assert.equal(bumpLevel('4.18.2', '4.18.2'), 'none');
});

test('requiredNodeMajor pulls the major out of an engines range', () => {
  assert.equal(requiredNodeMajor('>=18'), 18);
  assert.equal(requiredNodeMajor('16.x'), 16);
  assert.equal(requiredNodeMajor('^20.1.0'), 20);
  assert.equal(requiredNodeMajor(null), null);
});

test('a current, healthy repo gets a clean bill', () => {
  const v = assessFreshness(scanStub(), { outdated: {}, audit: { total: 0 }, today: new Date('2026-01-01') });
  assert.equal(v.status, 'healthy');
  assert.equal(v.issues.length, 0);
  assert.equal(v.updatePlan[0].step, 'none');
});

test('a repo PINNED to an EOL Node major is at-risk', () => {
  const v = assessFreshness(scanStub({ manifest: { engines: { node: '16.x' }, hasTest: true, hasStart: true, hasBuild: true, depCount: 1 } }), {
    today: new Date('2026-01-01'),
    nodeEOL: NODE_EOL
  });
  assert.ok(v.runtime.eol);
  assert.ok(v.issues.some((i) => i.kind === 'runtime-eol'));
  assert.equal(v.status, 'at-risk');
  assert.ok(v.updatePlan.some((p) => p.step === 'runtime'));
});

test('an OPEN floor on an EOL major is only a mild aging nudge', () => {
  const v = assessFreshness(scanStub({ manifest: { engines: { node: '>=16' }, hasTest: true, hasStart: true, hasBuild: true, depCount: 1 } }), {
    today: new Date('2026-01-01'),
    nodeEOL: NODE_EOL
  });
  assert.ok(v.issues.some((i) => i.kind === 'runtime-floor-eol'));
  assert.equal(v.status, 'aging'); // not at-risk — ">=16" still allows current Node
});

test('critical vulnerabilities dominate the verdict', () => {
  const v = assessFreshness(scanStub(), { audit: { total: 2, critical: 1, high: 1 }, today: new Date('2026-01-01') });
  assert.equal(v.status, 'critical');
  assert.equal(v.updatePlan[0].step, 'security');
});

test('major-behind deps are planned one at a time, safe updates batched', () => {
  const outdated = {
    express: { current: '4.18.2', latest: '5.0.0' },
    chalk: { current: '5.2.0', latest: '5.3.0' },
    ms: { current: '2.1.2', latest: '2.1.3' }
  };
  const v = assessFreshness(scanStub(), { outdated, today: new Date('2026-01-01') });
  assert.equal(v.deps.major.length, 1);
  assert.equal(v.deps.minor.length, 1);
  assert.equal(v.deps.patch.length, 1);
  assert.equal(v.status, 'at-risk'); // a major behind is at-risk
  const majorSteps = v.updatePlan.filter((p) => p.step === 'major');
  assert.equal(majorSteps.length, 1);
  assert.match(majorSteps[0].action, /express/);
  assert.ok(v.updatePlan.some((p) => p.step === 'safe-updates'));
});

test('missing lockfile and tests are caught as rot', () => {
  const v = assessFreshness(
    scanStub({ manifest: { engines: { node: '>=20' }, hasTest: false, hasStart: false, hasBuild: false, depCount: 2 }, signals: { hasLockfile: false, hasTests: false } }),
    { today: new Date('2026-01-01') }
  );
  assert.ok(v.issues.some((i) => i.kind === 'no-lockfile'));
  assert.ok(v.issues.some((i) => i.kind === 'no-tests'));
  assert.ok(v.issues.some((i) => i.kind === 'no-run-scripts'));
  assert.equal(v.status, 'at-risk'); // no lockfile is at-risk
});

test('a long-dormant repo is flagged aging', () => {
  const v = assessFreshness(scanStub({ lastActivityDays: 800 }), { today: new Date('2026-01-01') });
  assert.ok(v.issues.some((i) => i.kind === 'dormant'));
});

test('renderFreshness prints a verdict, issues, and a numbered plan', () => {
  const scan = scanStub();
  const v = assessFreshness(scan, { outdated: { express: { current: '4.0.0', latest: '5.0.0' } }, today: new Date('2026-01-01') });
  const text = renderFreshness(scan, v);
  assert.match(text, /Freshness: demo/);
  assert.match(text, /Safe update plan:/);
  assert.match(text, /never pushes or deploys/);
});

test('buildUpdatePlan orders security -> safe -> majors -> runtime', () => {
  const plan = buildUpdatePlan({
    vuln: { total: 1, critical: 1 },
    behind: { major: [{ name: 'a', current: '1.0.0', latest: '2.0.0' }], minor: [{ name: 'b' }], patch: [] },
    runtimeEol: true,
    nodeMajor: 16
  });
  assert.deepEqual(plan.map((p) => p.step), ['security', 'safe-updates', 'major', 'runtime']);
});
