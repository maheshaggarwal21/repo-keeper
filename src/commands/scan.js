// `keeper scan [path]` — the cheap first look at a repo. Deterministic, offline.
import { scanRepo } from '../scan.js';
import { renderScan } from '../report.js';
import { gitRunner } from '../runners.js';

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
