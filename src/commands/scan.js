// `keeper scan [path]` — the cheap first look at a repo. Deterministic, offline.
import { spawnSync } from 'node:child_process';
import { scanRepo } from '../scan.js';
import { renderScan } from '../report.js';

function gitRunner(argv, cwd) {
  try {
    const r = spawnSync('git', argv, { cwd, encoding: 'utf8' });
    return { status: r.status ?? 1, stdout: r.stdout ?? '' };
  } catch {
    return { status: 1, stdout: '' };
  }
}

export default async function scan(args) {
  const dir = args.find((a) => !a.startsWith('--')) ?? '.';
  const scanned = scanRepo(dir, { git: gitRunner });
  if (args.includes('--json')) {
    console.log(JSON.stringify(scanned, null, 2));
    return 0;
  }
  console.log(renderScan(scanned));
  return 0;
}
