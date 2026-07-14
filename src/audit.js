// Security Auditor: the productized version of the five-check audit. Standalone (no
// external dependency), tuned for LOW FALSE POSITIVES — the whole value is that when
// it flags something, it's real, so people trust it instead of muting it.
//
// v1 covers the checks that catch the most real breaches in shipped apps and that can
// be decided deterministically from source: hardcoded secrets, a committed/exposed
// .env, and secrets pushed to the browser via a public build prefix. Dependency
// vulnerabilities come from `npm audit` in the command layer. Everything here is a
// pure function over an injected file map, so tests never touch a real disk.

// High-confidence secret shapes. Provider-specific tokens (AWS/GitHub/Stripe/…) are
// near-zero false positive; the generic assignment rule is guarded hard below.
const SECRET_RULES = [
  { id: 'aws-access-key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, severity: 'critical', confidence: 'high' },
  { id: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/, severity: 'critical', confidence: 'high' },
  { id: 'stripe-secret-key', re: /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b/, severity: 'critical', confidence: 'high' },
  { id: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/, severity: 'critical', confidence: 'high' },
  { id: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, severity: 'high', confidence: 'high' },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, severity: 'high', confidence: 'medium' },
  // generic: secret-ish name assigned a QUOTED literal (so `= process.env.X` is ignored)
  { id: 'hardcoded-credential', re: /\b(?:api[_-]?key|apikey|secret|token|password|passwd|access[_-]?token|client[_-]?secret)\b\s*[:=]\s*(['"])([^'"\s]{8,})\1/i, severity: 'high', confidence: 'medium', valueGroup: 2 }
];

// Values that are clearly not real secrets — templates, env reads, obvious dummies.
const PLACEHOLDER = /your[_-]?|example|changeme|change[_-]?this|placeholder|dummy|sample|test[_-]?(?:key|token|secret)|xxxx+|<[^>]+>|\$\{|process\.env|redacted|\bnull\b|\bnone\b|0{8,}|(.)\1{7,}/i;

const SKIP_FILES = new Set(['.env.example', '.env.sample', '.env.template', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']);

function isPlaceholder(value) {
  return PLACEHOLDER.test(value);
}

// Test fixtures, mocks, examples, and eval scenarios routinely hold fake secrets on
// purpose. A real secret CAN hide there too, so we never drop the finding — we
// downgrade it to a low "verify this" note instead of a screaming critical. Cutting
// this noise is what keeps the tool trustworthy.
const TEST_PATH = /(?:^|[/_.-])(?:tests?|__tests__|specs?|fixtures?|mocks?|examples?|samples?|scenarios?|stories)(?:[/_.-]|$)/i;

function isTestFixture(rel) {
  return TEST_PATH.test(rel);
}

// Scan an injected { relpath: content } map for hardcoded secrets.
export function scanForSecrets(files) {
  const findings = [];
  for (const [rel, content] of Object.entries(files)) {
    const base = rel.split('/').pop();
    if (SKIP_FILES.has(base)) continue;
    const lines = String(content).split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const rule of SECRET_RULES) {
        const m = line.match(rule.re);
        if (!m) continue;
        const value = rule.valueGroup ? m[rule.valueGroup] : m[0];
        if (isPlaceholder(value)) continue;
        const inTest = isTestFixture(rel);
        const label = rule.id.replace(/-/g, ' ');
        findings.push({
          check: 'hardcoded-secret',
          rule: rule.id,
          severity: inTest ? 'low' : rule.severity,
          confidence: inTest ? 'low' : rule.confidence,
          file: rel,
          line: i + 1,
          detail: inTest
            ? `Possible ${label} in a test/fixture file — usually fake test data, but confirm it is not a real key.`
            : `Possible ${label} committed in source.`,
          fix: inTest
            ? 'If it is a real key, move it to an environment variable and rotate it; if it is fake test data, ignore.'
            : 'Move it to an environment variable, and rotate the secret — it is compromised the moment it enters git history.'
        });
      }
    });
  }
  return findings;
}

// .env committed/exposed, and secrets behind a browser-exposed build prefix.
export function checkEnvExposure(files, { gitignore = '' } = {}) {
  const findings = [];
  const hasEnv = Object.keys(files).some((f) => f === '.env' || f.endsWith('/.env'));
  const ignoresEnv = /(^|\n)\s*\*?\.env\b/.test(gitignore) || /(^|\n)\s*\.env(\*|\.\*)?\s*(\n|$)/.test(gitignore);
  if (hasEnv && !ignoresEnv) {
    findings.push({
      check: 'env-exposure',
      rule: 'env-not-ignored',
      severity: 'critical',
      confidence: 'high',
      file: '.env',
      line: 0,
      detail: 'A .env file is present but not in .gitignore — its secrets will be committed to history.',
      fix: 'Add .env to .gitignore and rotate every secret it contains.'
    });
  }

  const prefixRe = /\b(?:NEXT_PUBLIC_|VITE_|REACT_APP_)[A-Z0-9_]*(?:SECRET|PRIVATE|PASSWORD|SERVICE[_-]?ROLE)\b/;
  for (const [rel, content] of Object.entries(files)) {
    const lines = String(content).split(/\r?\n/);
    lines.forEach((line, i) => {
      if (prefixRe.test(line)) {
        findings.push({
          check: 'browser-exposed-secret',
          rule: 'public-prefix-secret',
          severity: 'high',
          confidence: 'medium',
          file: rel,
          line: i + 1,
          detail: 'A secret-looking value uses a NEXT_PUBLIC_/VITE_/REACT_APP_ prefix — build tools ship these to the browser.',
          fix: 'Do not expose secrets client-side; drop the public prefix and read it server-side only.'
        });
      }
    });
  }
  return findings;
}

const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 };

// Full audit over an injected file map + optional npm-audit summary. Findings come
// back sorted most-severe first.
export function auditRepo(files, { gitignore = '', vulnerabilities = null } = {}) {
  const findings = [...scanForSecrets(files), ...checkEnvExposure(files, { gitignore })];

  if (vulnerabilities && (vulnerabilities.total ?? 0) > 0) {
    const critical = (vulnerabilities.critical ?? 0) + (vulnerabilities.high ?? 0) > 0;
    findings.push({
      check: 'dependency-vulnerabilities',
      rule: 'npm-audit',
      severity: critical ? 'critical' : 'medium',
      confidence: 'high',
      file: 'package-lock.json',
      line: 0,
      detail: `${vulnerabilities.total} vulnerable dependenc${vulnerabilities.total === 1 ? 'y' : 'ies'} (${vulnerabilities.critical ?? 0} critical, ${vulnerabilities.high ?? 0} high).`,
      fix: 'Run `npm audit fix`; review anything requiring a breaking upgrade by hand.'
    });
  }

  findings.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
  const counts = findings.reduce((acc, f) => ((acc[f.severity] = (acc[f.severity] || 0) + 1), acc), {});
  return { findings, counts, clean: findings.length === 0 };
}
