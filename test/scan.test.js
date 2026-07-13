import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanRepo, detectStacks, readManifest, signals } from '../src/scan.js';
import { renderScan } from '../src/report.js';

function fixture(files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'keeper-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return dir;
}

const NODE_PKG = JSON.stringify({
  name: 'demo',
  version: '1.2.3',
  type: 'module',
  engines: { node: '>=18' },
  scripts: { start: 'node index.js', test: 'node --test', build: 'tsc' },
  dependencies: { express: '^4.0.0' },
  devDependencies: { typescript: '^5.0.0' }
});

test('detectStacks finds markers in the repo root', () => {
  const dir = fixture({ 'package.json': NODE_PKG, 'Dockerfile': 'FROM node' });
  try {
    const stacks = detectStacks(dir);
    assert.ok(stacks.includes('Node.js'));
    assert.ok(stacks.includes('Docker'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readManifest normalizes scripts, engines, and dep counts', () => {
  const dir = fixture({ 'package.json': NODE_PKG });
  try {
    const m = readManifest(dir);
    assert.equal(m.name, 'demo');
    assert.equal(m.version, '1.2.3');
    assert.equal(m.engines.node, '>=18');
    assert.deepEqual(m.scripts.sort(), ['build', 'start', 'test']);
    assert.equal(m.hasTest, true);
    assert.equal(m.depCount, 1);
    assert.equal(m.devDepCount, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a placeholder test script does not count as real tests', () => {
  const dir = fixture({ 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'echo "Error: no test specified" && exit 1' } }) });
  try {
    assert.equal(readManifest(dir).hasTest, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('signals report vital signs honestly', () => {
  const dir = fixture({
    'package.json': NODE_PKG,
    'package-lock.json': '{}',
    'README.md': '# demo',
    'test/x.test.js': 'x',
    '.github/workflows/ci.yml': 'name: ci',
    'LICENSE': 'MIT',
    '.gitignore': 'node_modules'
  });
  try {
    const s = signals(dir);
    assert.equal(s.hasLockfile, true);
    assert.equal(s.lockfile, 'package-lock.json');
    assert.equal(s.hasReadme, true);
    assert.equal(s.hasTests, true);
    assert.equal(s.hasCI, true);
    assert.equal(s.hasLicense, true);
    assert.equal(s.hasGitignore, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a bare/rotting repo still scans without throwing', () => {
  const dir = fixture({ 'index.js': 'console.log(1)' });
  try {
    const scan = scanRepo(dir);
    assert.equal(scan.manifest, null);
    assert.equal(scan.stacks.length, 0);
    assert.equal(scan.signals.hasReadme, false);
    assert.equal(scan.signals.hasTests, false);
    const text = renderScan(scan);
    assert.match(text, /stack:\s+unknown/);
    assert.match(text, /README:\s+NO/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('scanRepo reads last-commit age from an injected git runner', () => {
  const dir = fixture({ 'package.json': NODE_PKG, '.git/HEAD': 'ref: refs/heads/main' });
  try {
    const tenDaysAgo = Math.floor(Date.now() / 1000) - 10 * 86400;
    const git = () => ({ status: 0, stdout: String(tenDaysAgo) });
    const scan = scanRepo(dir, { git });
    assert.equal(scan.lastActivityDays, 10);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('renderScan produces a readable vital-signs block', () => {
  const dir = fixture({ 'package.json': NODE_PKG, 'README.md': '# demo' });
  try {
    const text = renderScan(scanRepo(dir));
    assert.match(text, /Repo: /);
    assert.match(text, /engines\.node: >=18/);
    assert.match(text, /deps:\s+1 prod, 1 dev/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
