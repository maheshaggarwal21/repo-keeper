// The side-effectful edges — git, npm, and the filesystem walk — in one place, so
// the command layer stays thin and the pure engines (scan/freshness/docsync/audit)
// never grow a dependency on the outside world. (Keeping these DRY is the same
// anti-rot the tool preaches.)

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export function gitRunner(argv, cwd) {
  try {
    const r = spawnSync('git', argv, { cwd, encoding: 'utf8' });
    return { status: r.status ?? 1, stdout: r.stdout ?? '' };
  } catch {
    return { status: 1, stdout: '' };
  }
}

// npm outdated / audit both exit non-zero by design when they find something, so we
// parse stdout regardless of exit code and swallow any failure into an empty result.
export function npmOutdated(cwd) {
  try {
    const r = spawnSync('npm', ['outdated', '--json'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
    if (!r.stdout) return {};
    const raw = JSON.parse(r.stdout);
    const out = {};
    for (const [name, info] of Object.entries(raw)) out[name] = { current: info.current, wanted: info.wanted, latest: info.latest };
    return out;
  } catch {
    return {};
  }
}

export function npmAudit(cwd) {
  try {
    const r = spawnSync('npm', ['audit', '--json'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
    if (!r.stdout) return null;
    const v = JSON.parse(r.stdout)?.metadata?.vulnerabilities;
    return v ? { low: v.low ?? 0, moderate: v.moderate ?? 0, high: v.high ?? 0, critical: v.critical ?? 0, total: v.total ?? 0 } : null;
  } catch {
    return null;
  }
}

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', 'out', '.venv', 'venv', '__pycache__', 'vendor', 'target', '.cache']);
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tar|exe|dll|so|dylib|woff2?|ttf|eot|mp[34]|mov|wasm|node)$/i;
const MAX_BYTES = 512 * 1024;

// Collect { relpath: content } for text files, bounded and offline. Includes dotfiles
// (e.g. .env) so the auditor can see them.
export function collectFiles(root) {
  const out = {};
  const walk = (dir, depth) => {
    if (depth > 8) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name), depth + 1);
      } else {
        if (BINARY.test(entry.name)) continue;
        const full = path.join(dir, entry.name);
        try {
          if (statSync(full).size > MAX_BYTES) continue;
          out[path.relative(root, full).split(path.sep).join('/')] = readFileSync(full, 'utf8');
        } catch {
          /* unreadable — skip */
        }
      }
    }
  };
  try {
    walk(root, 0);
  } catch {
    /* best effort */
  }
  return out;
}

export function readGitignore(dir) {
  const fp = path.join(dir, '.gitignore');
  return existsSync(fp) ? readFileSync(fp, 'utf8') : '';
}

export function readReadme(dir, scan) {
  if (!scan.signals.readme) return null;
  try {
    return readFileSync(path.join(dir, scan.signals.readme), 'utf8');
  } catch {
    return null;
  }
}

export function fileExistsIn(dir) {
  return (rel) => existsSync(path.join(dir, rel));
}
