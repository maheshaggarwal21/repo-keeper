// Turn a scan into a short, human "vital signs" report. The Keeper agent adds a
// freshness verdict on top of this in M2; for now this is the shared baseline.

export function renderScan(scan) {
  const lines = [];
  lines.push(`Repo: ${scan.name}`);
  lines.push(`  path:    ${scan.path}`);
  lines.push(`  stack:   ${scan.stacks.length ? scan.stacks.join(', ') : 'unknown'}`);
  lines.push(`  files:   ${scan.structure.totalFiles}`);
  if (scan.lastActivityDays != null) {
    lines.push(`  last commit: ${scan.lastActivityDays} day(s) ago`);
  }

  if (scan.manifest) {
    const m = scan.manifest;
    lines.push('  manifest (package.json):');
    lines.push(`    name/version: ${m.name ?? '(unnamed)'}@${m.version ?? '?'}`);
    lines.push(`    engines.node: ${m.engines?.node ?? '(unspecified)'}`);
    lines.push(`    scripts:      ${m.scripts.length ? m.scripts.join(', ') : '(none)'}`);
    lines.push(`    deps:         ${m.depCount} prod, ${m.devDepCount} dev`);
  }

  const s = scan.signals;
  const mark = (b) => (b ? 'yes' : 'NO');
  lines.push('  vital signs:');
  lines.push(`    git repo:   ${mark(s.hasGit)}`);
  lines.push(`    lockfile:   ${s.hasLockfile ? s.lockfile : 'NO'}`);
  lines.push(`    README:     ${s.hasReadme ? s.readme : 'NO'}`);
  lines.push(`    tests:      ${mark(s.hasTests)}`);
  lines.push(`    CI:         ${mark(s.hasCI)}`);
  lines.push(`    license:    ${mark(s.hasLicense)}`);
  lines.push(`    .gitignore: ${mark(s.hasGitignore)}`);

  return lines.join('\n');
}
