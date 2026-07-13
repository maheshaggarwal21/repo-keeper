// `keeper docs [path]` — Doc-Sync: report README drift; `--write` emits an accurate
// README skeleton to README.generated.md (never overwrites the real README).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { scanRepo } from '../scan.js';
import { analyzeReadme, regenerateReadme } from '../docsync.js';
import { renderDocs } from '../report.js';

function gitRunner(argv, cwd) {
  try {
    const r = spawnSync('git', argv, { cwd, encoding: 'utf8' });
    return { status: r.status ?? 1, stdout: r.stdout ?? '' };
  } catch {
    return { status: 1, stdout: '' };
  }
}

function readReadme(dir, scan) {
  if (!scan.signals.readme) return null;
  try {
    return readFileSync(path.join(dir, scan.signals.readme), 'utf8');
  } catch {
    return null;
  }
}

export default async function docs(args) {
  const dir = args.find((a) => !a.startsWith('--')) ?? '.';
  const scan = scanRepo(dir, { git: gitRunner });
  const readmeText = readReadme(scan.path, scan);
  const fileExists = (rel) => existsSync(path.join(scan.path, rel));
  const analysis = analyzeReadme(scan, readmeText, { fileExists });

  if (args.includes('--json')) {
    console.log(JSON.stringify(analysis, null, 2));
    return 0;
  }

  console.log(renderDocs(scan, analysis));

  if (args.includes('--write')) {
    const out = path.join(scan.path, 'README.generated.md');
    writeFileSync(out, regenerateReadme(scan), 'utf8');
    console.log(`\nkeeper: wrote ${out} — review and merge into your README.`);
  }
  return analysis.findings.some((f) => f.severity === 'high') ? 2 : 0;
}
