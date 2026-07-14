// Repo Keeper command router. One verb per capability; more land as milestones ship.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const COMMANDS = {
  scan: () => import('./commands/scan.js'),
  freshen: () => import('./commands/freshen.js'),
  docs: () => import('./commands/docs.js'),
  audit: () => import('./commands/audit.js'),
  report: () => import('./commands/report.js')
};

const HELP = `keeper — keep your repos alive

Usage: keeper <command> [path] [options]

Commands:
  scan [path]   Cheap vital-signs scan: stack, structure, manifest, lockfile,
                README/tests/CI/license presence, last-commit age (--json for raw)
  freshen [path]  Freshness verdict + safe update plan: EOL runtime, vulnerabilities,
                outdated deps, missing scaffolding (--offline skips npm, --json for raw)
  docs [path]   Doc-Sync: report where the README drifted from the code; --write emits
                an accurate README.generated.md (never overwrites your README)
  audit [path]  Security audit: hardcoded secrets, exposed .env, browser-leaked secrets,
                vulnerable deps — verified, low false-positive (--offline skips npm audit)
  report [path]  All three agents in one vitality report + an overall verdict
                (--offline skips npm, --json for raw)
  help          Show this help
  version       Show version
`;

export async function run(argv) {
  const [cmd, ...args] = argv;

  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(HELP);
    return 0;
  }
  if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
    const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    console.log(`repo-keeper ${pkg.version}`);
    return 0;
  }

  const loader = COMMANDS[cmd];
  if (!loader) {
    console.error(`keeper: unknown command "${cmd}" — run "keeper help"`);
    return 1;
  }
  const mod = await loader();
  return mod.default(args);
}
