/**
 * access.ts: the rule of the runner route (acceptance 11): online false -> report; offline with a cached false -> report;
 * offline with nothing cached -> runner. The 120 minutes are the website's own rule, so the times are worked out from
 * made-up completion times.
 */
import type { Inspection } from '../../schemas';
import { auditIso, auditYmd, toAuditDateTime } from '../../dates';
import { CORRECTION_MINUTES, decideGate, type GateInput } from '../access';

/** Maldives time is a fixed UTC+5: the website's texts carry no offset. */
const HOURS = 60 * 60 * 1000;
const NOW = Date.parse('2026-11-24T12:00:00+05:00');
const completed = (minutesAgo: number): Inspection =>
  ({ id: 12, status: 'completed', completed_at: toAuditDateTime(NOW - minutesAgo * 60 * 1000) }) as unknown as Inspection;

function input(over: Partial<GateInput> = {}): GateInput {
  return {
    online: true,
    checking: false,
    cached: null,
    error: null,
    inspection: null,
    canEditAll: false,
    now: NOW,
    ...over,
  };
}

describe('online', () => {
  it('opens the runner on editable true, also for a completed inspection: the server alone decides', () => {
    expect(decideGate(input({ cached: { editable: true, answeredAt: NOW } }))).toBe('open');
    expect(decideGate(input({ cached: { editable: true, answeredAt: NOW }, inspection: completed(500) }))).toBe('open');
  });

  it('opens the report on editable false, before anything can be typed', () => {
    expect(decideGate(input({ cached: { editable: false, answeredAt: NOW } }))).toBe('report');
  });

  it('waits for the fresh answer, even when an older one is kept', () => {
    expect(decideGate(input({ checking: true, cached: { editable: true, answeredAt: NOW } }))).toBe('waiting');
    expect(decideGate(input({ checking: true }))).toBe('waiting');
  });

  it('says the inspection is gone on a 404, and forbids on a 403 nobody has an answer for', () => {
    expect(decideGate(input({ error: { status: 404, code: 'not_found' }, cached: { editable: true, answeredAt: NOW } }))).toBe('missing');
    expect(decideGate(input({ error: { status: 403, code: 'forbidden' } }))).toBe('forbidden');
  });

  it('falls back to the kept answer when the ask failed for any other reason', () => {
    expect(decideGate(input({ error: { status: 0 }, cached: { editable: false, answeredAt: NOW - HOURS } }))).toBe('report');
    expect(decideGate(input({ error: { status: 503, code: 'busy' } }))).toBe('open');
  });
});

describe('offline', () => {
  const offline = { online: false, checking: false };

  it('opens the report on a cached false', () => {
    expect(decideGate(input({ ...offline, cached: { editable: false, answeredAt: NOW - 3 * HOURS } }))).toBe('report');
  });

  it('opens the runner with nothing cached: the server\'s inspection_locked on the first save is the safety net', () => {
    expect(decideGate(input({ ...offline }))).toBe('open');
  });

  it('trusts a cached true while the inspection is in progress', () => {
    const inspection = { id: 12, status: 'in_progress', completed_at: null } as unknown as Inspection;
    expect(decideGate(input({ ...offline, cached: { editable: true, answeredAt: NOW - 3 * HOURS }, inspection }))).toBe('open');
  });

  it('trusts a cached true of a completed inspection only inside the website\'s 120 minutes', () => {
    expect(CORRECTION_MINUTES).toBe(120);
    expect(decideGate(input({ ...offline, cached: { editable: true, answeredAt: NOW }, inspection: completed(119) }))).toBe('open');
    expect(decideGate(input({ ...offline, cached: { editable: true, answeredAt: NOW }, inspection: completed(120) }))).toBe('report');
    expect(decideGate(input({ ...offline, cached: { editable: true, answeredAt: NOW }, inspection: completed(600) }))).toBe('report');
  });

  it('never lets the 120 minutes expire for a person who holds audit.all', () => {
    expect(decideGate(input({ ...offline, cached: { editable: true, answeredAt: NOW }, inspection: completed(600), canEditAll: true }))).toBe('open');
  });

  it('reads the completion time in Maldives time, the website\'s wall clock', () => {
    // 09:00 in the Maldives is 04:00 UTC.
    const inspection = { id: 12, status: 'completed', completed_at: '2026-11-24 09:00:00' } as unknown as Inspection;
    expect(auditIso('2026-11-24 09:00:00')).toBe('2026-11-24T09:00:00+05:00');
    expect(auditYmd('2026-11-24 09:00:00')).toBe('2026-11-24');
    const at = (hh: number, mm: number): number => Date.parse(`2026-11-24T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:00`);
    const cached = { editable: true, answeredAt: at(9, 5) };
    expect(decideGate(input({ ...offline, cached, inspection, now: at(10, 59) }))).toBe('open');
    expect(decideGate(input({ ...offline, cached, inspection, now: at(11, 1) }))).toBe('report');
  });
});
