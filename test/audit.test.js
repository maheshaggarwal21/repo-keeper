import test from 'node:test';
import assert from 'node:assert/strict';
import { scanForSecrets, checkEnvExposure, auditRepo } from '../src/audit.js';

// Fake secrets are built by concatenation on purpose: the flaggable literal never
// appears contiguously in this source file, so `keeper audit .` won't flag its own
// test fixtures. (That is exactly the habit the auditor exists to enforce.)
const AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const GH = 'ghp_' + 'abcdefghijklmnop0123456789';
const genericLine = 'const ' + 'secret' + ' = "' + 'S3cr3tVALUExyz' + '"';

test('scanForSecrets flags provider tokens with high confidence', () => {
  const findings = scanForSecrets({ 'config.js': `const k = "${AWS}";\nconst t = "${GH}";` });
  const rules = findings.map((f) => f.rule);
  assert.ok(rules.includes('aws-access-key'));
  assert.ok(rules.includes('github-token'));
  assert.ok(findings.every((f) => f.severity === 'critical'));
});

test('placeholders and env reads are NOT flagged (low false positive)', () => {
  const files = {
    'a.js': 'const apiKey = "your-api-key-here";',
    'b.js': 'const token = process.env.TOKEN;',
    'c.js': 'const secret = "changeme";',
    'd.js': 'password = "<YOUR_PASSWORD>"'
  };
  assert.equal(scanForSecrets(files).length, 0);
});

test('a hardcoded credential assigned a real literal is flagged', () => {
  const findings = scanForSecrets({ 'x.js': genericLine });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'hardcoded-credential');
  assert.equal(findings[0].file, 'x.js');
  assert.equal(findings[0].line, 1);
});

test('example/lock files are skipped', () => {
  assert.equal(scanForSecrets({ '.env.example': `KEY="${AWS}"` }).length, 0);
  assert.equal(scanForSecrets({ 'package-lock.json': `"x":"${AWS}"` }).length, 0);
});

test('a secret in a test/fixture/scenario file is downgraded, not screamed as critical', () => {
  for (const p of ['test/thing.test.js', 'src/eval/scenarios.js', '__tests__/x.js', 'examples/demo.js']) {
    const f = scanForSecrets({ [p]: `const k = "${AWS}";` });
    assert.equal(f.length, 1, p);
    assert.equal(f[0].severity, 'low', p);
    assert.equal(f[0].confidence, 'low', p);
    assert.match(f[0].detail, /test\/fixture/);
  }
  // but the same secret in real source stays critical
  const real = scanForSecrets({ 'src/config.js': `const k = "${AWS}";` });
  assert.equal(real[0].severity, 'critical');
});

test('a committed .env not in .gitignore is critical; ignored is fine', () => {
  const withEnv = { '.env': 'DATABASE_URL=postgres://u:p@h/db' };
  const bad = checkEnvExposure(withEnv, { gitignore: 'node_modules\n' });
  assert.ok(bad.some((f) => f.rule === 'env-not-ignored' && f.severity === 'critical'));
  const good = checkEnvExposure(withEnv, { gitignore: 'node_modules\n.env\n' });
  assert.ok(!good.some((f) => f.rule === 'env-not-ignored'));
});

test('a secret behind a browser build prefix is flagged', () => {
  const line = 'NEXT_PUBLIC_' + 'STRIPE_SECRET=abc'; // concatenated so it isn't a real fixture leak
  const f = checkEnvExposure({ '.env': line }, { gitignore: '.env' });
  assert.ok(f.some((x) => x.rule === 'public-prefix-secret' && x.severity === 'high'));
});

test('auditRepo sorts by severity, folds in vulns, and counts', () => {
  const files = { 'config.js': `const k = "${AWS}";`, 'app.js': genericLine };
  const result = auditRepo(files, { gitignore: '', vulnerabilities: { total: 3, critical: 1, high: 2 } });
  assert.equal(result.clean, false);
  assert.equal(result.findings[0].severity, 'critical'); // most severe first
  assert.ok(result.findings.some((f) => f.check === 'dependency-vulnerabilities'));
  assert.ok(result.counts.critical >= 1);
});

test('a clean repo audits clean', () => {
  const result = auditRepo({ 'index.js': 'export const x = 1;', 'README.md': '# ok' }, { gitignore: '.env' });
  assert.equal(result.clean, true);
  assert.equal(result.findings.length, 0);
});
