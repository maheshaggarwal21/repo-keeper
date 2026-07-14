// `keeper audit [path]` — the Security Auditor. Collects the repo's text files and
// .gitignore, runs `npm audit`, and hands them to the pure auditRepo() engine.
import { scanRepo } from '../scan.js';
import { auditRepo } from '../audit.js';
import { renderAudit } from '../report.js';
import { gitRunner, collectFiles, readGitignore, npmAudit } from '../runners.js';

export default async function audit(args) {
  const dir = args.find((a) => !a.startsWith('--')) ?? '.';
  const scan = scanRepo(dir, { git: gitRunner });
  const files = collectFiles(scan.path);
  const gitignore = readGitignore(scan.path);
  const vulnerabilities = args.includes('--offline') ? null : npmAudit(scan.path);

  const result = auditRepo(files, { gitignore, vulnerabilities });

  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  console.log(renderAudit(scan, result));
  return result.counts.critical || result.counts.high ? 2 : 0;
}
