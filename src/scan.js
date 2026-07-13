// The shared scanner core. Every Repo Keeper agent (Keeper / Doc-Sync / Security)
// starts from one cheap, deterministic pass over a repo: what stack it is, what it
// contains, what it declares, and the vital signs that tell you whether it is still
// a living project. No network, never throws — a scan of a broken repo still returns
// a useful (partial) picture.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const IGNORE_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'coverage', '.next', 'out',
  '.venv', 'venv', '__pycache__', 'vendor', 'target', '.cache'
]);

// A stack is detected by a marker file in the repo root. Order matters only for
// display; a polyglot repo reports several.
const STACK_MARKERS = [
  ['Node.js', 'package.json'],
  ['Python (pip)', 'requirements.txt'],
  ['Python (poetry/pep621)', 'pyproject.toml'],
  ['Go', 'go.mod'],
  ['Rust', 'Cargo.toml'],
  ['Ruby', 'Gemfile'],
  ['PHP (Composer)', 'composer.json'],
  ['Java (Maven)', 'pom.xml'],
  ['Java (Gradle)', 'build.gradle'],
  ['Docker', 'Dockerfile']
];

const LOCKFILES = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'poetry.lock', 'Cargo.lock', 'Gemfile.lock', 'composer.lock', 'go.sum'];

function safeReaddir(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function readJson(fp) {
  try {
    return JSON.parse(readFileSync(fp, 'utf8'));
  } catch {
    return null;
  }
}

export function detectStacks(dir) {
  const out = [];
  for (const [name, marker] of STACK_MARKERS) {
    if (existsSync(path.join(dir, marker)) && !out.includes(name)) out.push(name);
  }
  return out;
}

// Read a Node manifest into a normalized shape. Returns null when there is none.
export function readManifest(dir) {
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg) return null;
  return {
    name: pkg.name ?? null,
    version: pkg.version ?? null,
    description: pkg.description ?? null,
    bin: pkg.bin ?? null,
    private: Boolean(pkg.private),
    type: pkg.type ?? 'commonjs',
    engines: pkg.engines ?? null,
    scripts: pkg.scripts ? Object.keys(pkg.scripts) : [],
    hasStart: Boolean(pkg.scripts?.start),
    hasBuild: Boolean(pkg.scripts?.build),
    hasTest: Boolean(pkg.scripts?.test) && !/no test specified/i.test(pkg.scripts.test),
    dependencies: pkg.dependencies ?? {},
    devDependencies: pkg.devDependencies ?? {},
    depCount: Object.keys(pkg.dependencies ?? {}).length,
    devDepCount: Object.keys(pkg.devDependencies ?? {}).length
  };
}

// Bounded file count per top-level directory; cheap signal of where the code lives.
function countFiles(dir, depth = 0) {
  if (depth > 6) return 0;
  let n = 0;
  for (const entry of safeReaddir(dir)) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      n += countFiles(path.join(dir, entry.name), depth + 1);
    } else {
      n++;
    }
  }
  return n;
}

export function structure(dir) {
  const rows = [];
  let rootFiles = 0;
  for (const entry of safeReaddir(dir)) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue;
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      rows.push({ name: entry.name, files: countFiles(path.join(dir, entry.name)) });
    } else {
      rootFiles++;
    }
  }
  rows.sort((a, b) => b.files - a.files);
  const totalFiles = rows.reduce((s, r) => s + r.files, 0) + rootFiles;
  return { rows, rootFiles, totalFiles };
}

function findFirst(dir, names) {
  for (const entry of safeReaddir(dir)) {
    if (entry.isFile() && names.some((n) => entry.name.toLowerCase() === n)) return entry.name;
  }
  return null;
}

// Vital signs that separate a living repo from a dead one.
export function signals(dir) {
  const lockfile = LOCKFILES.find((f) => existsSync(path.join(dir, f))) ?? null;
  const readme = findFirst(dir, ['readme.md', 'readme.markdown', 'readme.txt', 'readme']);
  const hasTests =
    existsSync(path.join(dir, 'test')) ||
    existsSync(path.join(dir, 'tests')) ||
    existsSync(path.join(dir, '__tests__'));
  const hasCI = existsSync(path.join(dir, '.github', 'workflows'));
  const hasGit = existsSync(path.join(dir, '.git'));
  const hasLicense = findFirst(dir, ['license', 'license.md', 'license.txt', 'copying']) != null;
  const hasGitignore = existsSync(path.join(dir, '.gitignore'));
  return { lockfile, hasLockfile: Boolean(lockfile), readme, hasReadme: Boolean(readme), hasTests, hasCI, hasGit, hasLicense, hasGitignore };
}

// The full cheap scan. `git` is an injectable runner (dir -> {status, stdout}) so
// last-activity age can be read in real use while tests stay offline.
export function scanRepo(dir, { git } = {}) {
  const resolved = path.resolve(dir);
  const name = path.basename(resolved);
  const stacks = detectStacks(resolved);
  const manifest = readManifest(resolved);
  const struct = structure(resolved);
  const sig = signals(resolved);

  let lastActivityDays = null;
  if (git && sig.hasGit) {
    const r = git(['log', '-1', '--format=%ct'], resolved);
    if (r && r.status === 0 && r.stdout) {
      const ts = Number(r.stdout.trim());
      if (Number.isFinite(ts)) lastActivityDays = Math.floor((Date.now() / 1000 - ts) / 86400);
    }
  }

  return { name, path: resolved, stacks, manifest, structure: struct, signals: sig, lastActivityDays };
}
