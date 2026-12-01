/**
 * C-INT-01 acceptance 6. An attendance sheet notice invalidates the counts key the merged shell reads, and the
 * attendance manifest's inbox count (through the manifest and through the registry, as the Inbox tab reads it)
 * gives the to-sign number of the merged GET /inbox/counts answer.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { InboxCounts } from '@/lib/modules';
import attendance from '@/modules/attendance/module';
import { fakeNotice } from '@/testing';

import { registry } from './kit';

/** The capability the attendance section is shown to (a head of department who signs sheets). */
const SIGN_CAP = 'attendance.sign';

describe('Wave C inbox seam', () => {
  const fixture: InboxCounts = {
    counts: { 'attendance.to_sign': 4, attendance: 9 },
    badge: 4,
    rows: [],
  };

  it('a sheet notice invalidates the shell counts key', () => {
    const keys = attendance.onNotice?.(fakeNotice('attendance', 'sheet', 7, 'submitted')) ?? [];
    expect(keys).toContainEqual(['notification', 'counts']);
  });

  it('the manifest declares the inbox section for the people who sign sheets', () => {
    expect(attendance.inbox).toBeDefined();
    expect(attendance.inbox?.cap).toBe(SIGN_CAP);
  });

  it('the manifest count is the to-sign number, then the module key, and 0 when neither is a number', () => {
    const count = attendance.inbox?.count;
    expect(count).toBeInstanceOf(Function);
    expect(count?.(fixture)).toBe(4);
    expect(count?.({ counts: { attendance: 2 }, badge: 2, rows: [] })).toBe(2);
    expect(count?.({ counts: {}, badge: 0, rows: [] })).toBe(0);
  });

  it('the registry gives the attendance section to a person with that capability, with the same count', () => {
    const section = registry.inboxSections([SIGN_CAP]).find((entry) => entry.module === 'attendance');
    expect(section).toBeDefined();
    expect(section?.count(fixture)).toBe(4);
    expect(registry.inboxSections([]).some((entry) => entry.module === 'attendance')).toBe(false);
  });

  it('the report names the merged counts shape', () => {
    const report = fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8');
    expect(report).toContain('attendance.to_sign');
    expect(report).toContain("['notification', 'counts']");
    expect(report).toContain('risk 2');
  });
});
