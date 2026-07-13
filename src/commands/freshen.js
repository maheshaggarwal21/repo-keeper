// `keeper freshen [path]` — the Keeper agent's freshness verdict + safe update plan.
// Runs the real `npm outdated` / `npm audit` (both exit non-zero by design when they
// find something, so we parse stdout regardless of exit code), then hands the data to
// the pure assessFreshness() engine.

import { spawnSync } from 'node:child_process';
import { scanRepo } from '../scan.js';
import { assessFreshness } from '../freshness.js';
import { renderFreshness } from '../report.js';

function gitRunner(argv, cwd) {
  try {
    const r = spawnSync('git', argv, { cwd, encoding: 'utf8' });
    return { status: r.status ?? 1, stdout: r.stdout ?? '' };
  } catch {
    return { status: 1, stdout: '' };
  }
}

// Returns { current, wanted, latest } per dependency. Empty on any failure.
function npmOutdated(cwd) {
  try {
    const r = spawnSync('npm', ['outdated', '--json'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
    if (!r.stdout) return {};
    const raw = JSON.parse(r.stdout);
    const out = {};
    for (const [name, info] of Object.entries(raw)) {
      out[name] = { current: info.current, wanted: info.wanted, latest: info.latest };
    }
    return out;
  } catch {
    return {};
  }
}

// Returns npm-audit metadata.vulnerabilities, or null if unavailable.
function npmAudit(cwd) {
  try {
    const r = spawnSync('npm', ['audit', '--json'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
    if (!r.stdout) return null;
    const raw = JSON.parse(r.stdout);
    const v = raw?.metadata?.vulnerabilities;
    if (!v) return null;
    return { low: v.low ?? 0, moderate: v.moderate ?? 0, high: v.high ?? 0, critical: v.critical ?? 0, total: v.total ?? 0 };
  } catch {
    return null;
  }
}

export default async function freshen(args) {
  const dir = args.find((a) => !a.startsWith('--')) ?? '.';
  const scan = scanRepo(dir, { git: gitRunner });

  if (!scan.manifest) {
    console.log(`keeper: ${scan.name} has no package.json — freshness checks are Node-only for now.`);
    return 0;
  }

  const offline = args.includes('--offline');
  const outdated = offline ? {} : npmOutdated(scan.path);
  const audit = offline ? null : npmAudit(scan.path);

  const verdict = assessFreshness(scan, { outdated, audit });

  if (args.includes('--json')) {
    console.log(JSON.stringify(verdict, null, 2));
    return 0;
  }
  console.log(renderFreshness(scan, verdict));
  // exit code signals health for scripting: 0 healthy/aging, 2 at-risk/critical
  return verdict.status === 'at-risk' || verdict.status === 'critical' ? 2 : 0;
}
