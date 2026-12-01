import { otherPersonText, taskSummary } from '../format';
import { PRIORITY_INFO, STATUS_INFO, isClosed, normalizePriority, normalizeStatus, statusLabel, statusMessage } from '../status';
import { PRIORITIES, STATUSES } from '../types';
import { BOSS, ME, OTHER, byMe, rawTask, toMe } from '../testing/portal';
import { parseTask } from '../schemas';

describe('status', () => {
  it('has the words, a tone and an icon for each of the five statuses', () => {
    expect(STATUSES.map((status) => STATUS_INFO[status].label)).toEqual(['Pending', 'On-going', 'On hold', 'Completed', 'Cancelled']);
    for (const status of STATUSES) {
      expect(STATUS_INFO[status].icon).toBeTruthy();
      expect(STATUS_INFO[status].tone).toBeTruthy();
    }
  });

  it('spells the last one "Cancelled" on screen though the API says "Canceled"', () => {
    expect(statusLabel('Canceled')).toBe('Cancelled');
    expect(normalizeStatus('Cancelled')).toBe('Canceled');
  });

  it('closes the tasks that are completed or cancelled, and only those', () => {
    expect(STATUSES.filter(isClosed)).toEqual(['Completed', 'Canceled']);
  });

  it('says "Marked as completed" in the toast', () => {
    expect(statusMessage('Completed')).toBe('Marked as completed');
    expect(statusMessage('On-Going')).toBe('Marked as on-going');
    expect(statusMessage('On-Hold')).toBe('Marked as on hold');
    expect(statusMessage('Canceled')).toBe('Marked as cancelled');
  });
});

describe('priority', () => {
  it('has an icon and a word for each of the four, so it is never colour alone', () => {
    expect(PRIORITIES.map((priority) => PRIORITY_INFO[priority].label)).toEqual(['Low', 'Normal', 'High', 'Urgent']);
    for (const priority of PRIORITIES) expect(PRIORITY_INFO[priority].icon).toBeTruthy();
  });

  it('reads any letter case, and an unknown word as Normal', () => {
    expect(normalizePriority('HIGH')).toBe('High');
    expect(normalizePriority('whenever')).toBe('Normal');
    expect(normalizePriority(undefined)).toBe('Normal');
  });
});

describe('the words of a row', () => {
  const task = (raw: Record<string, unknown>) => parseTask(raw)!;

  it('says who gave a task on "To me" and who got it on "By me"', () => {
    expect(otherPersonText(task(toMe(1)), 'to_me', ME.staff_id)).toBe(`From ${BOSS.name}`);
    expect(otherPersonText(task(byMe(2)), 'by_me', ME.staff_id)).toBe(`To ${OTHER.name}`);
  });

  it('says the other person on History, whichever way the task went', () => {
    expect(otherPersonText(task(toMe(1)), 'history', ME.staff_id)).toBe(`From ${BOSS.name}`);
    expect(otherPersonText(task(byMe(2)), 'history', ME.staff_id)).toBe(`To ${OTHER.name}`);
  });

  it('says so when a task was given to oneself', () => {
    const own = task(rawTask({ assigned_to: ME, assigned_by: ME }));
    expect(otherPersonText(own, 'to_me', ME.staff_id)).toBe('Given to yourself');
    expect(otherPersonText(own, 'by_me', ME.staff_id.toLowerCase())).toBe('Given to yourself');
  });

  it('does not call a task with no assigner mine: it names nobody', () => {
    const old = task(rawTask({ assigned_to: ME, assigned_by: null }));
    expect(otherPersonText(old, 'to_me', ME.staff_id)).toBe('');
    expect(otherPersonText(old, 'history', ME.staff_id)).not.toBe('Given to yourself');
  });

  it('puts the title, priority, status, due day and the overdue mark in the label a screen reader says', () => {
    const label = taskSummary(task(toMe(1, { priority: 'Urgent', status: 'On-Going', overdue: true })), 'to_me', ME.staff_id);
    expect(label).toBe(`Test task 1, Urgent priority, On-going, Due Wed 25 Nov, Overdue, From ${BOSS.name}`);
  });
});
