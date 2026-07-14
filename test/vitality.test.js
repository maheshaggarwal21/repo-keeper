import test from 'node:test';
import assert from 'node:assert/strict';
import { overallVitality } from '../src/vitality.js';

test('overall vitality is the worst of the three agents', () => {
  const v = overallVitality({
    freshness: { status: 'aging' },
    docs: { findings: [] },
    audit: { counts: { critical: 1 } }
  });
  assert.equal(v.status, 'critical'); // security critical dominates
  assert.equal(v.parts.security, 'critical');
  assert.equal(v.parts.freshness, 'aging');
});

test('a healthy repo across the board is healthy', () => {
  const v = overallVitality({ freshness: { status: 'healthy' }, docs: { findings: [] }, audit: { counts: {} } });
  assert.equal(v.status, 'healthy');
});

test('high-severity doc drift pulls the verdict to at-risk', () => {
  const v = overallVitality({
    freshness: { status: 'healthy' },
    docs: { findings: [{ severity: 'high' }] },
    audit: { counts: {} }
  });
  assert.equal(v.parts.docs, 'at-risk');
  assert.equal(v.status, 'at-risk');
});

test('minor doc drift is only aging', () => {
  const v = overallVitality({ freshness: { status: 'healthy' }, docs: { findings: [{ severity: 'low' }] }, audit: { counts: {} } });
  assert.equal(v.parts.docs, 'aging');
  assert.equal(v.status, 'aging');
});

test('high vulnerabilities map security to at-risk', () => {
  const v = overallVitality({ freshness: { status: 'healthy' }, docs: { findings: [] }, audit: { counts: { high: 2 } } });
  assert.equal(v.parts.security, 'at-risk');
});

test('empty input defaults to healthy without throwing', () => {
  assert.equal(overallVitality().status, 'healthy');
  assert.equal(overallVitality({}).status, 'healthy');
});
