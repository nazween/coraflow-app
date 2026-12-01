/**
 * The pure words of actions, issues and investigations (acceptance 8: mappers): the overdue rule, the filters the phone applies itself, the
 * icon and word of every status, the statuses the website offers from each one, the source of an action and its history lines.
 */
import { parseInspection } from '../../schemas';
import { rawInspectionDetail } from '../testing/fixtures';
import {
  ACTION_PRIORITY_FILTERS,
  ACTION_STATUS_FILTERS,
  INVESTIGATION_STATUS_FILTERS,
  ISSUE_CATEGORY_FILTERS,
  ISSUE_STATUS_FILTERS,
  actionIsOverdue,
  actionStatusPill,
  assigneeText,
  dueText,
  filterActions,
  filterInvestigations,
  findSource,
  historyLines,
  investigationCounts,
  investigationStatusPill,
  investigationStep,
  isIssueOverdue,
  issueCategoryPill,
  issueLocationName,
  issueStatusPill,
  priorityPill,
  severityPill,
  statusTargets,
  statusVerb,
} from '../format';

/** Wed 25 Nov 2026, 10:00 in Maldives. */
const NOW = Date.parse('2026-11-25T10:00:00+05:00');

describe('overdue', () => {
  it('is late when the due day is over and the action is not completed', () => {
    expect(actionIsOverdue({ due_date: '2026-11-24', status: 'in_progress' }, undefined, NOW)).toBe(true);
    expect(actionIsOverdue({ due_date: '2026-11-24', status: 'completed' }, undefined, NOW)).toBe(false);
    expect(actionIsOverdue({ due_date: '2026-11-25', status: 'open' }, undefined, NOW)).toBe(false);
    expect(actionIsOverdue({ due_date: null, status: 'open' }, undefined, NOW)).toBe(false);
    expect(actionIsOverdue({ due_date: 'not a date', status: 'open' }, undefined, NOW)).toBe(false);
  });

  it('counts a due day as over once the Maldives clock passes midnight (a day alone is never moved by a zone)', () => {
    // 18:30 UTC is 23:30 on the 25th in Maldives; 19:30 UTC is already 00:30 on the 26th.
    expect(actionIsOverdue({ due_date: '2026-11-25', status: 'open' }, undefined, Date.parse('2026-11-25T18:30:00Z'))).toBe(false);
    expect(actionIsOverdue({ due_date: '2026-11-25', status: 'open' }, undefined, Date.parse('2026-11-25T19:30:00Z'))).toBe(true);
  });

  it('is late for an issue too, until it is resolved', () => {
    expect(isIssueOverdue({ due_date: '2026-11-24', status: 'open' }, undefined, NOW)).toBe(true);
    expect(isIssueOverdue({ due_date: '2026-11-24', status: 'resolved' }, undefined, NOW)).toBe(false);
    expect(isIssueOverdue({ due_date: '2026-11-26', status: 'open' }, undefined, NOW)).toBe(false);
  });
});

describe('filterActions (the filters the phone applies after the server filtered by status)', () => {
  const rows = [
    { id: 1, priority: 'high' as const, status: 'open' as const, due_date: '2026-11-20' },
    { id: 2, priority: 'low' as const, status: 'completed' as const, due_date: '2026-11-20' },
    { id: 3, priority: 'high' as const, status: 'in_progress' as const, due_date: '2026-12-01' },
    { id: 4, priority: 'high' as const, status: 'open' as const, due_date: null },
  ];

  it('keeps every row when nothing is chosen', () => {
    expect(filterActions(rows, { status: 'all', priority: 'all' }, undefined, NOW).map((row) => row.id)).toEqual([1, 2, 3, 4]);
  });

  it('keeps the priority asked for', () => {
    expect(filterActions(rows, { status: 'all', priority: 'high' }, undefined, NOW).map((row) => row.id)).toEqual([1, 3, 4]);
  });

  it('keeps only the late ones for Overdue, whatever their priority', () => {
    expect(filterActions(rows, { status: 'overdue', priority: 'all' }, undefined, NOW).map((row) => row.id)).toEqual([1]);
    expect(filterActions(rows, { status: 'overdue', priority: 'low' }, undefined, NOW)).toEqual([]);
  });

  it('keeps the status asked for too, so the list is right even when the server sent more than that status', () => {
    expect(filterActions(rows, { status: 'open', priority: 'high' }, undefined, NOW).map((row) => row.id)).toEqual([1, 4]);
  });

  it('offers the website\'s status tabs and priorities', () => {
    expect(ACTION_STATUS_FILTERS.map((filter) => filter.value)).toEqual(['all', 'open', 'in_progress', 'on_hold', 'overdue', 'completed']);
    expect(ACTION_PRIORITY_FILTERS.map((filter) => filter.value)).toEqual(['all', 'critical', 'high', 'medium', 'low']);
    expect(ISSUE_STATUS_FILTERS.map((filter) => filter.value)).toEqual(['all', 'open', 'in_progress', 'resolved']);
    expect(ISSUE_CATEGORY_FILTERS.map((filter) => filter.value)).toEqual(['all', 'safety', 'maintenance', 'housekeeping', 'fnb', 'guest_complaint', 'other']);
    expect(INVESTIGATION_STATUS_FILTERS.map((filter) => filter.value)).toEqual(['all', 'open', 'in_progress', 'review', 'closed']);
  });
});

describe('filterInvestigations (the website has no filter for them, so the phone does it)', () => {
  const rows = [
    { id: 1, status: 'open' as const },
    { id: 2, status: 'review' as const },
    { id: 3, status: 'open' as const },
    { id: 4, status: 'closed' as const },
  ];
  it('keeps the status asked for, in the order of the server', () => {
    expect(filterInvestigations(rows, 'open').map((row) => row.id)).toEqual([1, 3]);
    expect(filterInvestigations(rows, 'all')).toHaveLength(4);
  });
  it('counts every status for the chips', () => {
    expect(investigationCounts(rows)).toEqual({ all: 4, open: 2, in_progress: 0, review: 1, closed: 1 });
  });
});

describe('every status is an icon and a word', () => {
  it('actions: Open, In progress, On hold, Completed, each with its own icon', () => {
    const pills = (['open', 'in_progress', 'on_hold', 'completed'] as const).map((status) => actionStatusPill(status));
    expect(pills.map((pill) => pill.label)).toEqual(['Open', 'In progress', 'On hold', 'Completed']);
    expect(new Set(pills.map((pill) => pill.icon)).size).toBe(4);
    expect(new Set(pills.map((pill) => pill.tone)).size).toBe(4);
    expect(actionStatusPill('completed')).toEqual({ tone: 'teal', icon: 'check-circle', label: 'Completed' });
  });

  it('a priority and a severity share the website\'s four words', () => {
    expect((['critical', 'high', 'medium', 'low'] as const).map((priority) => priorityPill(priority).label)).toEqual(['Critical', 'High', 'Medium', 'Low']);
    expect(new Set((['critical', 'high', 'medium', 'low'] as const).map((priority) => priorityPill(priority).icon)).size).toBe(4);
    expect(severityPill('high')).toEqual(priorityPill('high'));
  });

  it('issues: Open, In progress, Resolved, and a word the app does not know written out in grey', () => {
    expect(issueStatusPill('resolved')).toEqual({ tone: 'teal', icon: 'check-circle', label: 'Resolved' });
    expect(issueStatusPill('in_progress')).toEqual(actionStatusPill('in_progress'));
    expect(issueStatusPill('pending review')).toEqual({ tone: 'grey', icon: 'info', label: 'Pending review' });
    expect(issueStatusPill('')).toEqual({ tone: 'grey', icon: 'info', label: 'No status' });
  });

  it('issues: the six categories of the website, and Other for one it does not know', () => {
    expect((['safety', 'maintenance', 'housekeeping', 'fnb', 'guest_complaint', 'other'] as const).map((category) => issueCategoryPill(category).label)).toEqual([
      'Safety',
      'Maintenance',
      'Housekeeping',
      'F&B',
      'Guest complaint',
      'Other',
    ]);
    expect(issueCategoryPill(null)).toEqual(issueCategoryPill('other'));
    expect(issueCategoryPill('pool').label).toBe('Pool');
  });

  it('investigations: Open, In progress, Under review, Closed', () => {
    expect((['open', 'in_progress', 'review', 'closed'] as const).map((status) => investigationStatusPill(status).label)).toEqual(['Open', 'In progress', 'Under review', 'Closed']);
    expect(new Set((['open', 'in_progress', 'review', 'closed'] as const).map((status) => investigationStatusPill(status).icon)).size).toBe(4);
  });
});

describe('the statuses the website offers from each one', () => {
  it('actions: Start progress, Hold, Resume, Mark done, Reopen', () => {
    expect(statusTargets('action', 'open')).toEqual(['in_progress', 'completed']);
    expect(statusTargets('action', 'in_progress')).toEqual(['on_hold', 'completed']);
    expect(statusTargets('action', 'on_hold')).toEqual(['in_progress', 'completed']);
    expect(statusTargets('action', 'completed')).toEqual(['open']);
    expect(statusVerb('action', 'open', 'in_progress')).toBe('Start progress');
    expect(statusVerb('action', 'in_progress', 'on_hold')).toBe('Hold');
    expect(statusVerb('action', 'on_hold', 'in_progress')).toBe('Resume');
    expect(statusVerb('action', 'in_progress', 'completed')).toBe('Mark done');
    expect(statusVerb('action', 'completed', 'open')).toBe('Reopen');
  });

  it('issues: Start progress, Resolve, Reopen', () => {
    expect(statusTargets('issue', 'open')).toEqual(['in_progress', 'resolved']);
    expect(statusTargets('issue', 'in_progress')).toEqual(['resolved']);
    expect(statusTargets('issue', 'resolved')).toEqual(['open']);
    expect(statusVerb('issue', 'open', 'in_progress')).toBe('Start progress');
    expect(statusVerb('issue', 'in_progress', 'resolved')).toBe('Resolve');
    expect(statusVerb('issue', 'resolved', 'open')).toBe('Reopen');
  });

  it('investigations: one step at a time, Start, Submit review, Close', () => {
    expect(statusTargets('investigation', 'open')).toEqual(['in_progress']);
    expect(statusTargets('investigation', 'in_progress')).toEqual(['review']);
    expect(statusTargets('investigation', 'review')).toEqual(['closed']);
    expect(statusTargets('investigation', 'closed')).toEqual([]);
    expect(investigationStep('open')).toBe('Start');
    expect(investigationStep('in_progress')).toBe('Submit review');
    expect(investigationStep('review')).toBe('Close');
    expect(investigationStep('closed')).toBeNull();
  });
});

describe('the source of an action', () => {
  // Through the core's reader, as a screen reads it: flags become booleans and an unreadable value the plainest one.
  const parsed = parseInspection(rawInspectionDetail(31));
  if (parsed === null) throw new Error('The fixture did not read as an inspection');
  const inspection = parsed;

  it('finds the question the action came from, with its section and the answer', () => {
    expect(findSource(inspection, 412)).toEqual({
      sectionName: 'Kitchen',
      questionLabel: 'Are the fridge temperatures logged?',
      answerValue: 'No',
      notes: 'Log sheet missing for two days',
      flagged: true,
    });
    expect(findSource(inspection, 413)).toMatchObject({ sectionName: 'Kitchen', questionLabel: 'Any other remarks?', answerValue: null, flagged: false });
  });

  it('finds nothing for a question that is not in the inspection', () => {
    expect(findSource(inspection, 999)).toBeNull();
    expect(findSource(inspection, null)).toBeNull();
  });
});

describe('words of a row', () => {
  it('names the assignee, or says there is none', () => {
    expect(assigneeText('Test Person 7')).toBe('Test Person 7');
    expect(assigneeText(null)).toBe('Unassigned');
    expect(assigneeText('')).toBe('Unassigned');
  });

  it('writes the due day, or that there is none', () => {
    expect(dueText('2026-11-30')).toBe('Due Mon 30 Nov');
    expect(dueText('2026-11-22')).toBe('Due Sun 22 Nov');
    expect(dueText(null)).toBe('No due date');
    expect(dueText('')).toBe('No due date');
  });

  it('finds the name of an issue\'s location, which the detail answer leaves out', () => {
    const locations = [
      { id: 1, name: 'Main kitchen', parent_id: null, type: 'area', sort_order: 1, is_active: 1 },
      { id: 2, name: 'Beach Villa 101', parent_id: null, type: 'villa', sort_order: 2, is_active: 1 },
    ];
    expect(issueLocationName({ location_id: 2, location_name: 'Old name' }, locations)).toBe('Beach Villa 101');
    expect(issueLocationName({ location_id: 2, location_name: 'From the list' }, [])).toBe('From the list');
    expect(issueLocationName({ location_id: 9, location_name: null }, locations)).toBeNull();
    expect(issueLocationName({ location_id: null, location_name: null }, locations)).toBeNull();
  });
});

describe('the history of an action (its rows of the activity log)', () => {
  const rows = [
    { id: 10, user_id: 2, user_name: 'Test Person 2', action: 'action_saved', resource_type: 'action', resource_id: 3, created_at: '2026-11-20 08:30:00', details_json: null },
    { id: 11, user_id: 7, user_name: 'Test Person 7', action: 'action_saved', resource_type: 'action', resource_id: 4, created_at: '2026-11-20 09:30:00', details_json: null },
    { id: 12, user_id: 7, user_name: 'Test Person 7', action: 'action_status_changed', resource_type: 'action', resource_id: 3, created_at: '2026-11-21 09:00:00', details_json: '{"status":"completed"}' },
    { id: 13, user_id: 7, user_name: 'Test Person 7', action: 'issue_saved', resource_type: 'issue', resource_id: 3, created_at: '2026-11-21 09:30:00', details_json: null },
  ];

  it('keeps the rows about this action only, newest first, and says what each one did', () => {
    const lines = historyLines('action', 3, rows);
    expect(lines.map((line) => line.id)).toEqual([12, 10]);
    expect(lines[0]).toEqual({ id: 12, text: 'Status changed to Completed', who: 'Test Person 7', when: 'Sat 21 Nov, 09:00' });
    expect(lines[1].text).toBe('Saved the action');
  });

  it('says only that the status changed when the row does not say to what, and who when the name is missing', () => {
    const [line] = historyLines('action', 3, [{ ...rows[2], details_json: null, user_name: null }]);
    expect(line.text).toBe("Changed the action's status");
    expect(line.who).toBe('Someone');
  });

  it('answers nothing when the log has no row about the action', () => {
    expect(historyLines('action', 99, rows)).toEqual([]);
  });
});
