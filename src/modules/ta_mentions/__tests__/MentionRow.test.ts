/**
 * The layout rule of a person's row on the log form, and the second line of a batch row. Layout itself cannot be seen in
 * jest; these check the decisions the components make.
 */
import { batchSubtitle } from '../components/BatchRow';
import { stepperOnOwnLine } from '../components/MentionRow';
import type { BatchSummary } from '../schemas';

describe('stepperOnOwnLine', () => {
  it('moves the stepper under the name on common phone widths', () => {
    expect(stepperOnOwnLine(360, 1)).toBe(true);
    expect(stepperOnOwnLine(375, 1)).toBe(true);
    expect(stepperOnOwnLine(390, 1)).toBe(true);
  });

  it('keeps one line when the name still gets about 120 pt', () => {
    expect(stepperOnOwnLine(430, 1)).toBe(false);
    expect(stepperOnOwnLine(768, 1.2)).toBe(false);
  });

  it('moves the stepper under the name at larger text sizes, however wide the screen', () => {
    expect(stepperOnOwnLine(768, 1.3)).toBe(true);
  });
});

describe('batchSubtitle', () => {
  const base: BatchSummary = {
    id: 1,
    month: '2026-11',
    month_label: 'November 2026',
    period_label: null,
    created_by: { id: 9, name: 'Test Admin' },
    created_at: '2026-11-20T10:00:00+05:00',
    entries_count: 2,
    total_mentions: 5,
    can_edit: true,
  } as BatchSummary;

  it('does not repeat the month (the row title) when the batch has no period label', () => {
    expect(batchSubtitle(base)).toBe('Logged by Test Admin');
  });

  it('puts the period label before the author', () => {
    expect(batchSubtitle({ ...base, period_label: '21 Oct - 20 Nov 2026' })).toBe('21 Oct - 20 Nov 2026 · Logged by Test Admin');
  });

  it('names an unknown author', () => {
    expect(batchSubtitle({ ...base, created_by: null } as BatchSummary)).toBe('Logged by Unknown');
  });
});
