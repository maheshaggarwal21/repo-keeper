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

// The Keeper freshness verdict on top of a scan.
export function renderFreshness(scan, verdict) {
  const badge = { healthy: 'HEALTHY', aging: 'AGING', 'at-risk': 'AT RISK', critical: 'CRITICAL' }[verdict.status] || verdict.status;
  const lines = [];
  lines.push(`Freshness: ${scan.name} — ${badge}`);
  if (verdict.runtime.declared) {
    const tag = verdict.runtime.eol ? (verdict.runtime.floor ? '  (minimum is EOL)' : '  (END OF LIFE)') : '';
    lines.push(`  runtime: Node ${verdict.runtime.declared}${tag}`);
  }
  lines.push(`  deps:    ${verdict.deps.total} declared · ${verdict.deps.outdated} outdated (${verdict.deps.major.length} major, ${verdict.deps.minor.length} minor, ${verdict.deps.patch.length} patch)`);
  if (verdict.vulnerabilities && (verdict.vulnerabilities.total ?? 0) > 0) {
    lines.push(`  vulns:   ${verdict.vulnerabilities.total} (${verdict.vulnerabilities.critical ?? 0} critical, ${verdict.vulnerabilities.high ?? 0} high)`);
  }

  lines.push('');
  lines.push('  Issues:');
  if (!verdict.issues.length) lines.push('    (none — this repo is in good shape)');
  for (const i of verdict.issues) lines.push(`    [${i.severity.toUpperCase().padEnd(8)}] ${i.detail}`);

  lines.push('');
  lines.push('  Safe update plan:');
  verdict.updatePlan.forEach((p, i) => lines.push(`    ${i + 1}. (${p.risk} risk) ${p.action}`));
  lines.push('');
  lines.push('  Note: this is a plan, not an action. Repo Keeper proposes; it never pushes or deploys.');
  return lines.join('\n');
}

// Doc-Sync drift report.
export function renderDocs(scan, analysis) {
  const lines = [];
  lines.push(`Doc-Sync: ${scan.name}`);
  if (!analysis.findings.length) {
    lines.push('  README matches the code — no drift found.');
    return lines.join('\n');
  }
  lines.push(`  ${analysis.findings.length} drift issue(s) — the README no longer matches reality:`);
  for (const f of analysis.findings) lines.push(`    [${f.severity.toUpperCase().padEnd(6)}] ${f.detail}`);
  lines.push('');
  lines.push('  Run `keeper docs <path> --write` to write an accurate README skeleton to README.generated.md');
  lines.push('  (it never overwrites your README — you review and merge).');
  return lines.join('\n');
}

// Security Auditor findings report (most severe first).
export function renderAudit(scan, audit) {
  const lines = [];
  lines.push(`Security audit: ${scan.name}`);
  if (audit.clean) {
    lines.push('  No hardcoded secrets, exposed .env, or browser-leaked secrets found.');
    lines.push('  (Deep logic checks — IDOR, price trust, authz — still need human review.)');
    return lines.join('\n');
  }
  const c = audit.counts;
  lines.push(`  ${audit.findings.length} finding(s): ${c.critical || 0} critical, ${c.high || 0} high, ${c.medium || 0} medium, ${c.low || 0} low`);
  lines.push('');
  for (const f of audit.findings) {
    const loc = f.line ? `${f.file}:${f.line}` : f.file;
    lines.push(`  [${f.severity.toUpperCase().padEnd(8)}] ${loc}  (${f.confidence} confidence)`);
    lines.push(`      ${f.detail}`);
    lines.push(`      fix: ${f.fix}`);
  }
  lines.push('');
  lines.push('  Findings are advisory — Repo Keeper never edits or rotates secrets for you.');
  return lines.join('\n');
}

const BADGE = { healthy: 'HEALTHY', aging: 'AGING', 'at-risk': 'AT RISK', critical: 'CRITICAL' };

// The full vitality report: one headline verdict, then all three sections.
export function renderReport(scan, { freshness, docs, audit, overall }) {
  const c = audit.counts || {};
  const lines = [];
  lines.push('='.repeat(64));
  lines.push(`VITALITY REPORT: ${scan.name}    OVERALL: ${BADGE[overall.status] || overall.status}`);
  lines.push('='.repeat(64));
  lines.push(`  freshness: ${BADGE[overall.parts.freshness]}   ·   docs: ${docs.findings.length} drift issue(s)   ·   security: ${audit.findings.length} finding(s) (${c.critical || 0} crit, ${c.high || 0} high)`);
  lines.push('');
  lines.push(renderFreshness(scan, freshness));
  lines.push('');
  lines.push(renderDocs(scan, docs));
  lines.push('');
  lines.push(renderAudit(scan, audit));
  return lines.join('\n');
}
