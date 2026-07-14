// `keeper freshen [path]` — the Keeper agent's freshness verdict + safe update plan.
import { scanRepo } from '../scan.js';
import { assessFreshness } from '../freshness.js';
import { renderFreshness } from '../report.js';
import { gitRunner, npmOutdated, npmAudit } from '../runners.js';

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
  return verdict.status === 'at-risk' || verdict.status === 'critical' ? 2 : 0;
}
