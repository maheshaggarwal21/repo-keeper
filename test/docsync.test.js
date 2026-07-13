import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeReadme, regenerateReadme } from '../src/docsync.js';

function scanStub(over = {}) {
  return {
    name: 'demo',
    path: '/x/demo',
    stacks: ['Node.js'],
    manifest: {
      name: 'demo',
      description: 'A demo tool.',
      bin: { demo: 'bin/demo.js' },
      engines: { node: '>=18' },
      scripts: ['test', 'build'],
      hasTest: true,
      hasStart: false,
      hasBuild: true,
      depCount: 1,
      ...over.manifest
    },
    structure: { rows: [{ name: 'src', files: 5 }, { name: 'test', files: 2 }], totalFiles: 8 },
    signals: { hasCI: true, hasLicense: true, readme: 'README.md', ...over.signals }
  };
}

test('a README that matches the code reports no drift', () => {
  const scan = scanStub();
  const readme = '# demo\n\nRun `npm test` and `npm run build`. See `src/index.js`.';
  const a = analyzeReadme(scan, readme, { fileExists: () => true });
  assert.equal(a.hasReadme, true);
  assert.equal(a.findings.length, 0);
});

test('a script the README promises but the manifest lacks is flagged', () => {
  const scan = scanStub();
  const readme = 'Run `npm run lint` to check style.';
  const a = analyzeReadme(scan, readme, { fileExists: () => true });
  assert.ok(a.findings.some((f) => f.kind === 'missing-script' && /lint/.test(f.detail)));
});

test('`npm start` with no start script is flagged', () => {
  const scan = scanStub();
  const a = analyzeReadme(scan, 'Boot it with `npm start`.', { fileExists: () => true });
  assert.ok(a.findings.some((f) => f.kind === 'missing-script' && /start/.test(f.detail)));
});

test('a referenced file path that does not exist is flagged, real ones are not', () => {
  const scan = scanStub();
  const readme = 'The entry is `src/index.js`; config is in `src/gone.js`.';
  const a = analyzeReadme(scan, readme, { fileExists: (p) => p === 'src/index.js' });
  assert.ok(a.findings.some((f) => f.kind === 'missing-file' && /gone\.js/.test(f.detail)));
  assert.ok(!a.findings.some((f) => /index\.js/.test(f.detail)));
});

test('a command with arguments is not mistaken for a file path', () => {
  const scan = scanStub();
  // `keeper scan .` has a space -> not a path; should not be flagged missing-file
  const a = analyzeReadme(scan, 'Run `keeper scan .` to start.', { fileExists: () => false });
  assert.ok(!a.findings.some((f) => f.kind === 'missing-file'));
});

test('a CI badge with no workflow is stale', () => {
  const scan = scanStub({ signals: { hasCI: false, readme: 'README.md', hasLicense: true } });
  const readme = '![build](https://img.shields.io/github/actions/workflow/status/x/y/ci.yml)\n# demo';
  const a = analyzeReadme(scan, readme, { fileExists: () => true });
  assert.ok(a.findings.some((f) => f.kind === 'stale-ci-badge'));
});

test('a missing README is itself a finding', () => {
  const a = analyzeReadme(scanStub(), null, {});
  assert.equal(a.hasReadme, false);
  assert.ok(a.findings.some((f) => f.kind === 'no-readme'));
});

test('regenerateReadme states only what the manifest proves', () => {
  const md = regenerateReadme(scanStub());
  assert.match(md, /^# demo/m);
  assert.match(md, /A demo tool\./);
  assert.match(md, /Requires Node >=18/);
  assert.match(md, /`npm run test`/);
  assert.match(md, /`npm run build`/);
  assert.match(md, /## Layout/);
  assert.match(md, /`src\/`/);
  assert.match(md, /See `LICENSE`/);
});
