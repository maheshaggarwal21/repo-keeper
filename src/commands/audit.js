// `keeper audit [path]` — the Security Auditor. Collects the repo's text files and
// .gitignore, runs `npm audit`, and hands them to the pure auditRepo() engine.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { scanRepo } from '../scan.js';
import { auditRepo } from '../audit.js';
import { renderAudit } from '../report.js';

function gitRunner(argv, cwd) {
  try {
    const r = spawnSync('git', argv, { cwd, encoding: 'utf8' });
    return { status: r.status ?? 1, stdout: r.stdout ?? '' };
  } catch {
    return { status: 1, stdout: '' };
  }
}

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', 'out', '.venv', 'venv', '__pycache__', 'vendor', 'target', '.cache']);
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tar|exe|dll|so|dylib|woff2?|ttf|eot|mp[34]|mov|wasm|node)$/i;
const MAX_BYTES = 512 * 1024;

// Collect { relpath: content } for text files, bounded and offline. Includes dotfiles
// like .env so the auditor can see them.
function collectFiles(root) {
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

function npmAudit(cwd) {
  try {
    const r = spawnSync('npm', ['audit', '--json'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
    if (!r.stdout) return null;
    const v = JSON.parse(r.stdout)?.metadata?.vulnerabilities;
    return v ? { low: v.low ?? 0, moderate: v.moderate ?? 0, high: v.high ?? 0, critical: v.critical ?? 0, total: v.total ?? 0 } : null;
  } catch {
    return null;
  }
}

export default async function audit(args) {
  const dir = args.find((a) => !a.startsWith('--')) ?? '.';
  const scan = scanRepo(dir, { git: gitRunner });
  const files = collectFiles(scan.path);
  const gitignore = existsSync(path.join(scan.path, '.gitignore')) ? readFileSync(path.join(scan.path, '.gitignore'), 'utf8') : '';
  const vulnerabilities = args.includes('--offline') ? null : npmAudit(scan.path);

  const result = auditRepo(files, { gitignore, vulnerabilities });

  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  console.log(renderAudit(scan, result));
  return (result.counts.critical || result.counts.high) ? 2 : 0;
}
