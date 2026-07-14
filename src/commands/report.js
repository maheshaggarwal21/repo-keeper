// `keeper report [path]` — the capstone: run all three agents and fold their verdicts
// into one vitality report. This is what you point at an old repo to learn, in a
// glance, whether it is still alive and what it would take to revive it.
import { scanRepo } from '../scan.js';
import { assessFreshness } from '../freshness.js';
import { analyzeReadme } from '../docsync.js';
import { auditRepo } from '../audit.js';
import { overallVitality } from '../vitality.js';
import { renderReport } from '../report.js';
import { gitRunner, npmOutdated, npmAudit, collectFiles, readGitignore, readReadme, fileExistsIn } from '../runners.js';

export default async function report(args) {
  const dir = args.find((a) => !a.startsWith('--')) ?? '.';
  const offline = args.includes('--offline');
  const scan = scanRepo(dir, { git: gitRunner });

  const freshness = assessFreshness(scan, {
    outdated: offline ? {} : npmOutdated(scan.path),
    audit: offline ? null : npmAudit(scan.path)
  });
  const docs = analyzeReadme(scan, readReadme(scan.path, scan), { fileExists: fileExistsIn(scan.path) });
  const audit = auditRepo(collectFiles(scan.path), {
    gitignore: readGitignore(scan.path),
    vulnerabilities: offline ? null : npmAudit(scan.path)
  });
  const overall = overallVitality({ freshness, docs, audit });

  if (args.includes('--json')) {
    console.log(JSON.stringify({ scan: { name: scan.name, path: scan.path }, overall, freshness, docs, audit }, null, 2));
    return 0;
  }

  console.log(renderReport(scan, { freshness, docs, audit, overall }));
  return overall.status === 'at-risk' || overall.status === 'critical' ? 2 : 0;
}
