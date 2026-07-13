// Keeper: the freshness engine. Answers the question that decides whether a repo is
// still alive — can it still be installed, built, and deployed, or has it rotted?
//
// Rot has four sources, in rough order of how badly they kill a repo:
//   1. an end-of-life runtime (an old Node the world has moved past),
//   2. known security vulnerabilities in dependencies,
//   3. dependencies drifted far behind (major versions behind = painful upgrades later),
//   4. missing scaffolding (no lockfile, no build/start/test script) so it won't run.
//
// This module is PURE and offline: it takes a scan plus already-collected registry
// data (what `npm outdated`/`npm audit` return) and produces a verdict + a SAFE,
// ordered update plan. The command layer does the actual npm calls; tests inject fake
// data so they never touch the network.

// End-of-life dates for Node major versions (the runtime most repos here declare).
// A repo pinned to an EOL major gets no security patches — a real rot signal.
export const NODE_EOL = {
  10: '2021-04-30',
  12: '2022-04-30',
  14: '2023-04-30',
  16: '2023-09-11',
  18: '2025-04-30',
  20: '2026-04-30',
  22: '2027-04-30'
};

// Parse "1.2.3" (and "1.2.3-beta") into numeric parts. Returns null when unparseable.
export function parseVersion(v) {
  if (!v) return null;
  const m = String(v).trim().replace(/^[^0-9]*/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

// How far is `latest` ahead of `current`? -> 'major' | 'minor' | 'patch' | 'none'.
export function bumpLevel(current, latest) {
  const a = parseVersion(current);
  const b = parseVersion(latest);
  if (!a || !b) return 'none';
  if (b.major > a.major) return 'major';
  if (b.major === a.major && b.minor > a.minor) return 'minor';
  if (b.major === a.major && b.minor === a.minor && b.patch > a.patch) return 'patch';
  return 'none';
}

// Pull the lowest Node major out of an engines range like ">=18", "16.x", "^20.1.0".
export function requiredNodeMajor(enginesNode) {
  if (!enginesNode) return null;
  const m = String(enginesNode).match(/(\d+)/);
  return m ? Number(m[1]) : null;
}

function isEol(nodeMajor, today, table) {
  if (nodeMajor == null) return false;
  const eol = table[nodeMajor];
  if (!eol) return nodeMajor < 18; // very old, unlisted majors are EOL
  return new Date(eol) < today;
}

const STATUS_RANK = { healthy: 0, aging: 1, 'at-risk': 2, critical: 3 };
function worst(a, b) {
  return STATUS_RANK[b] > STATUS_RANK[a] ? b : a;
}

// The verdict. `outdated` is npm-outdated-shaped: { name: {current, wanted, latest} }.
// `audit` is npm-audit-shaped metadata: { vulnerabilities: {low,moderate,high,critical,total} }.
export function assessFreshness(scan, { outdated = {}, audit = null, today = new Date(), nodeEOL = NODE_EOL } = {}) {
  const issues = [];
  let status = 'healthy';

  // 1. Runtime EOL. A range like ">=18" is an open FLOOR — it still allows current
  // Node, so an EOL floor is a mild "raise your minimum" nudge. A pinned range like
  // "18.x" or "^18" is stuck on an EOL major with no patches — that is at-risk.
  const declaredNode = scan.manifest?.engines?.node ?? null;
  const nodeMajor = requiredNodeMajor(declaredNode);
  const runtimeEol = isEol(nodeMajor, today, nodeEOL);
  const openFloor = /^\s*(>=|>)/.test(String(declaredNode || ''));
  if (declaredNode && runtimeEol) {
    if (openFloor) {
      issues.push({ kind: 'runtime-floor-eol', severity: 'low', detail: `The minimum Node (${nodeMajor}) is end-of-life — raise engines.node to a supported LTS.` });
      status = worst(status, 'aging');
    } else {
      issues.push({ kind: 'runtime-eol', severity: 'high', detail: `Node ${nodeMajor} is end-of-life — no security patches; move to a supported LTS.` });
      status = worst(status, 'at-risk');
    }
  } else if (!declaredNode) {
    issues.push({ kind: 'runtime-unpinned', severity: 'low', detail: 'No engines.node — the runtime it needs is unstated; pin a supported LTS.' });
    status = worst(status, 'aging');
  }

  // 2. Vulnerabilities. `audit` is the npm-audit vulnerabilities summary directly.
  const vuln = audit ?? null;
  if (vuln && (vuln.total ?? 0) > 0) {
    const sev = (vuln.critical ?? 0) + (vuln.high ?? 0) > 0 ? 'critical' : 'high';
    issues.push({ kind: 'vulnerabilities', severity: sev, detail: `${vuln.total} known vulnerabilit${vuln.total === 1 ? 'y' : 'ies'} (${vuln.critical ?? 0} critical, ${vuln.high ?? 0} high).` });
    status = worst(status, (vuln.critical ?? 0) + (vuln.high ?? 0) > 0 ? 'critical' : 'at-risk');
  }

  // 3. Dependency drift
  const behind = { major: [], minor: [], patch: [] };
  for (const [name, info] of Object.entries(outdated)) {
    const level = bumpLevel(info.current, info.latest);
    if (level !== 'none') behind[level].push({ name, current: info.current, latest: info.latest });
  }
  const totalBehind = behind.major.length + behind.minor.length + behind.patch.length;
  if (behind.major.length) {
    issues.push({ kind: 'deps-major-behind', severity: 'medium', detail: `${behind.major.length} dependency(ies) a MAJOR version behind — breaking upgrades that only get harder with age.` });
    status = worst(status, 'at-risk');
  }
  if (behind.minor.length || behind.patch.length) {
    issues.push({ kind: 'deps-behind', severity: 'low', detail: `${behind.minor.length} minor and ${behind.patch.length} patch update(s) available.` });
    status = worst(status, 'aging');
  }

  // 4. Missing scaffolding
  const m = scan.manifest;
  if (m) {
    if (!scan.signals.hasLockfile) {
      issues.push({ kind: 'no-lockfile', severity: 'medium', detail: 'No lockfile — installs are not reproducible; a fresh install may pull different, broken versions.' });
      status = worst(status, 'at-risk');
    }
    if (!m.hasTest) {
      issues.push({ kind: 'no-tests', severity: 'low', detail: 'No real test script — updates cannot be verified automatically.' });
      status = worst(status, 'aging');
    }
    if (!m.hasStart && !m.hasBuild && m.depCount > 0) {
      issues.push({ kind: 'no-run-scripts', severity: 'low', detail: 'No build or start script — how to run/deploy this is undocumented.' });
      status = worst(status, 'aging');
    }
  }

  // 5. Dormancy
  if (scan.lastActivityDays != null && scan.lastActivityDays > 365) {
    issues.push({ kind: 'dormant', severity: 'low', detail: `No commits in ${scan.lastActivityDays} days — likely unmaintained.` });
    status = worst(status, 'aging');
  }

  const updatePlan = buildUpdatePlan({ vuln, behind, runtimeEol, nodeMajor });

  return {
    status,
    issues,
    runtime: { declared: declaredNode, major: nodeMajor, eol: runtimeEol, floor: openFloor },
    deps: { total: m?.depCount ?? 0, outdated: totalBehind, ...behind },
    vulnerabilities: vuln,
    updatePlan
  };
}

// A SAFE, ordered plan: fix security first, then the low-risk bulk (patch+minor
// together, verified by tests), then majors ONE AT A TIME with manual review.
// Nothing here is auto-applied — the plan is advice a human (or a later, gated
// step) executes. It never pushes or publishes.
export function buildUpdatePlan({ vuln, behind, runtimeEol, nodeMajor }) {
  const plan = [];
  if (vuln && (vuln.total ?? 0) > 0) {
    plan.push({ step: 'security', risk: 'low', action: 'Run `npm audit fix` to patch non-breaking vulnerabilities; review anything that needs `--force` by hand.' });
  }
  if (behind.patch.length || behind.minor.length) {
    const names = [...behind.patch, ...behind.minor].map((d) => d.name).join(', ');
    plan.push({ step: 'safe-updates', risk: 'low', action: `Update patch+minor together, then run the tests: ${names}.` });
  }
  for (const d of behind.major) {
    plan.push({ step: 'major', risk: 'high', action: `Upgrade ${d.name} ${d.current} -> ${d.latest} alone: read its changelog for breaking changes, apply, run tests before the next one.` });
  }
  if (runtimeEol) {
    plan.push({ step: 'runtime', risk: 'medium', action: `Move off the end-of-life Node ${nodeMajor} to a supported LTS; update engines.node and CI, then re-test.` });
  }
  if (!plan.length) plan.push({ step: 'none', risk: 'none', action: 'Up to date — nothing to change.' });
  return plan;
}
