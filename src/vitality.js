// Fold the three agents' verdicts into one overall vitality status. Pure: it takes
// the freshness verdict, the doc-drift analysis, and the audit result, maps each onto
// the same healthy -> aging -> at-risk -> critical scale, and returns the worst.

const RANK = { healthy: 0, aging: 1, 'at-risk': 2, critical: 3 };

export function overallVitality({ freshness, docs, audit } = {}) {
  const parts = {};

  parts.freshness = freshness?.status ?? 'healthy';

  const c = audit?.counts ?? {};
  parts.security = c.critical ? 'critical' : c.high ? 'at-risk' : c.medium ? 'aging' : 'healthy';

  const df = docs?.findings ?? [];
  parts.docs = df.some((f) => f.severity === 'high') ? 'at-risk' : df.length ? 'aging' : 'healthy';

  const status = Object.values(parts).reduce((worst, s) => (RANK[s] > RANK[worst] ? s : worst), 'healthy');
  return { status, parts };
}
