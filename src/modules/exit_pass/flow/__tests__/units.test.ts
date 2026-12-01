/**
 * The pure parts of part 2: the answers' readers, the scanned-code reader, the words and looks, the entries of the four writes and
 * the filters of the approvals key.
 */
import { GATE_REASON_MAX, REJECT_REASON_MAX, approveEntry, limitReason, passIdOfEntryPath, rejectEntry, securityApproveEntry, securityRejectEntry } from '../api';
import { approvalsKey, normalizeFilters } from '../keys';
import {
  HINT_ADMIN,
  HINT_HOD,
  HINT_HR,
  RESULT_LOOK,
  approvalsEmpty,
  approvalsHint,
  approvalsSubtitle,
  departureStatus,
  resultLook,
  summaryPills,
} from '../look';
import { NOT_A_PASS_SENTENCE, passIdFromCode } from '../scanCode';
import { normalizeResult, parseApprovalsMeta, parseCounts, parseDeparturesMeta, parseVerify } from '../schemas';
import { VERIFY_RESULTS } from '../types';
import { rawPass } from '../../testing/portal';

describe('parseApprovalsMeta', () => {
  it('reads the unfiltered pending count, the departments without repeats, and keeps the paging', () => {
    const meta = parseApprovalsMeta({
      next_cursor: '25',
      has_more: true,
      counts: { pending: 7 },
      filters: { departments: ['Test Kitchen', ' ', 'Test Restaurant', 'Test Kitchen', 3] },
    });
    expect(meta).toEqual({ next_cursor: '25', has_more: true, counts: { pending: 7 }, filters: { departments: ['Test Kitchen', 'Test Restaurant'] } });
  });

  it('says "unknown" (null) for a count that is missing, and no departments for a page after the first', () => {
    expect(parseApprovalsMeta({ next_cursor: null })).toEqual({ next_cursor: null, counts: { pending: null }, filters: { departments: [] } });
    expect(parseApprovalsMeta(undefined).counts.pending).toBeNull();
    expect(parseApprovalsMeta({ counts: { pending: 'x' } }).counts.pending).toBeNull();
    expect(parseApprovalsMeta({ counts: { pending: '4' } }).counts.pending).toBe(4);
  });
});

describe('parseDeparturesMeta and parseCounts', () => {
  it('reads the four numbers of the summary, 0 where one is missing, and null when there is none', () => {
    expect(parseDeparturesMeta({ summary: { ready: 3, cleared: 1, stopped: 0 } }).summary).toEqual({ ready: 3, cleared: 1, stopped: 0, waiting: 0 });
    expect(parseDeparturesMeta({}).summary).toBeNull();
  });

  it('reads the counts, 0 where one is missing', () => {
    expect(parseCounts({ approvals_pending: 2, gate_ready: 5 })).toEqual({ approvals_pending: 2, mine_open: 0, gate_ready: 5 });
    expect(parseCounts(null)).toEqual({ approvals_pending: 0, mine_open: 0, gate_ready: 0 });
  });
});

describe('parseVerify', () => {
  it('knows the eight results of the server and calls any other word "unknown"', () => {
    for (const result of VERIFY_RESULTS) expect(normalizeResult(result)).toBe(result);
    expect(normalizeResult('something_new')).toBe('unknown');
    expect(normalizeResult(undefined)).toBe('unknown');
  });

  it('reads the sentence and the pass, and a missing pass as null', () => {
    const verified = parseVerify({ result: 'ready', message: '  Ready to go.  ', pass: rawPass({ id: 5, stage: 'approved' }) });
    expect(verified.result).toBe('ready');
    expect(verified.message).toBe('Ready to go.');
    expect(verified.pass?.id).toBe(5);
    expect(parseVerify({ result: 'not_found', message: 'None.', pass: null }).pass).toBeNull();
    expect(parseVerify('nonsense')).toEqual({ result: 'unknown', message: '', pass: null });
  });

  it('has an icon, a headline and a sentence for all eight results and for an unknown one, and no two icons alike for the eight', () => {
    for (const result of [...VERIFY_RESULTS, 'unknown'] as const) {
      const look = resultLook(result);
      expect(look.icon).toBeTruthy();
      expect(look.title).toBeTruthy();
      expect(look.sentence).toBeTruthy();
    }
    const icons = VERIFY_RESULTS.map((result) => RESULT_LOOK[result].icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
});

describe('passIdFromCode', () => {
  it('reads a plain number, the printed number, and the website\'s verify address', () => {
    expect(passIdFromCode('123')).toBe(123);
    expect(passIdFromCode('  45  ')).toBe(45);
    expect(passIdFromCode('EPID/77')).toBe(77);
    expect(passIdFromCode('epid/77')).toBe(77);
    expect(passIdFromCode('https://portal.example.test/exitpass/verify/321')).toBe(321);
    expect(passIdFromCode('https://portal.example.test/exitpass/verify/321/')).toBe(321);
    expect(passIdFromCode('https://portal.example.test/exitpass/verify/321?x=1#top')).toBe(321);
    expect(passIdFromCode('/exitpass/verify/9')).toBe(9);
  });

  it('refuses anything else: words, zero, a long number, another address, an address with more after the id', () => {
    for (const code of ['', '   ', 'abc', '0', '007', '12345678901', '-4', '12 34', 'https://portal.example.test/gatepass/verify/5', 'https://portal.example.test/exitpass/verify/5/extra', 'https://portal.example.test/exitpass/verify/abc']) {
      expect(passIdFromCode(code)).toBeNull();
    }
    expect(NOT_A_PASS_SENTENCE).toMatch(/isn't an exit pass/);
  });
});

describe('the words of the approvals screen', () => {
  it('words the hint for the step of the person', () => {
    expect(approvalsHint('HOD', 'Test Kitchen')).toBe(HINT_HOD);
    expect(approvalsHint('HOD', 'Human Resources')).toBe(HINT_HR);
    expect(approvalsHint('Admin', 'Test Operations')).toBe(HINT_ADMIN);
    expect(approvalsHint('Super Admin', null)).toBe(HINT_ADMIN);
    expect(approvalsHint(null, null)).toBe(HINT_HOD);
    expect(HINT_HOD).toBe('You approve first, then HR, then Security at the jetty.');
    expect(HINT_HR).toBe('The department has approved. After you, Security checks at the jetty.');
    expect(HINT_ADMIN).toBe('Passes waiting at any step.');
  });

  it('makes the sub line from the count and the department, leaving out what is not known', () => {
    expect(approvalsSubtitle(3, 'Test Kitchen')).toBe('3 waiting for you · Test Kitchen');
    expect(approvalsSubtitle(0, 'Test Kitchen')).toBe('0 waiting for you · Test Kitchen');
    expect(approvalsSubtitle(null, 'Test Kitchen')).toBe('Test Kitchen');
    expect(approvalsSubtitle(2, null)).toBe('2 waiting for you');
  });

  it('says "All caught up" for an empty Pending list, and something else for a list a filter has emptied', () => {
    expect(approvalsEmpty('pending', false).title).toBe('All caught up');
    expect(approvalsEmpty('pending', true).title).toBe('No passes match');
    expect(approvalsEmpty('approved', false).title).not.toBe('All caught up');
  });

  it('gives every stage a pill with an icon and a word, and four pills for the summary', () => {
    expect(departureStatus('approved')).toMatchObject({ label: 'Ready' });
    expect(departureStatus('cleared')).toMatchObject({ label: 'Let through' });
    expect(departureStatus('gate_rejected')).toMatchObject({ label: 'Stopped' });
    expect(departureStatus('hr_pending')).toMatchObject({ label: 'Waiting for approval' });
    const pills = summaryPills({ ready: 3, cleared: 1, stopped: 0, waiting: 2 });
    expect(pills.map((pill) => [pill.key, pill.count])).toEqual([
      ['ready', 3],
      ['cleared', 1],
      ['stopped', 0],
      ['waiting', 2],
    ]);
    expect(pills.every((pill) => pill.icon && pill.label)).toBe(true);
  });
});

describe('the writes as outbox entries', () => {
  it('makes the four entries: an approver\'s with no delay of its own (the Undo adds it), the gate\'s never delayed', () => {
    expect(approveEntry(12)).toEqual({ module: 'exit_pass', kind: 'approve', method: 'POST', path: '/exit-passes/12/approve' });
    expect(rejectEntry(12, 'Short-staffed')).toEqual({ module: 'exit_pass', kind: 'reject', method: 'POST', path: '/exit-passes/12/reject', body: { reason: 'Short-staffed' } });
    expect(securityApproveEntry(12)).toEqual({ module: 'exit_pass', kind: 'security_approve', method: 'POST', path: '/exit-passes/12/security/approve' });
    expect(securityRejectEntry(12, 'Other: wrong person')).toEqual({
      module: 'exit_pass',
      kind: 'security_reject',
      method: 'POST',
      path: '/exit-passes/12/security/reject',
      body: { reason: 'Other: wrong person' },
    });
    for (const entry of [approveEntry(1), rejectEntry(1, 'x'), securityApproveEntry(1), securityRejectEntry(1, 'x')]) expect(entry).not.toHaveProperty('notBefore');
  });

  it('cuts a reason to what the server takes: 1000 characters from an approver, 255 from the gate', () => {
    expect(limitReason('  fine  ', 10)).toBe('fine');
    expect((rejectEntry(1, 'a'.repeat(2000)).body as { reason: string }).reason).toHaveLength(REJECT_REASON_MAX);
    expect((securityRejectEntry(1, 'b'.repeat(999)).body as { reason: string }).reason).toHaveLength(GATE_REASON_MAX);
  });

  it('finds the pass id in the path of an entry', () => {
    expect(passIdOfEntryPath('/exit-passes/12/approve')).toBe(12);
    expect(passIdOfEntryPath('/exit-passes/12/reject')).toBe(12);
    expect(passIdOfEntryPath('/exit-passes/12/security/approve')).toBe(12);
    expect(passIdOfEntryPath('/exit-passes/12/security/reject')).toBe(12);
    expect(passIdOfEntryPath('/exit-passes/12')).toBeNull();
    expect(passIdOfEntryPath('/exit-passes/abc/approve')).toBeNull();
  });
});

describe('the approvals key', () => {
  it('drops empty filters, sorts the departments and makes the same choice one key', () => {
    expect(normalizeFilters({ status: 'pending', q: '  ', department: [], transfer_mode: '', leave_type: undefined })).toEqual({ status: 'pending' });
    const a = approvalsKey({ status: 'pending', department: ['Test Restaurant', 'Test Kitchen'] });
    const b = approvalsKey({ status: 'pending', department: ['Test Kitchen', 'Test Restaurant', 'Test Kitchen'] });
    expect(a).toEqual(b);
    expect(a.slice(0, 2)).toEqual(['exit_pass', 'approvals']);
    expect(approvalsKey({ status: 'pending' })).toEqual(['exit_pass', 'approvals', { status: 'pending' }]);
  });
});
