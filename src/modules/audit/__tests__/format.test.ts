import { rawActivity, rawInspection, rawSchedule } from '../core/testing/fixtures';
import {
  MAX_DASHBOARD_TABS,
  activityText,
  asOfText,
  dashboardTabs,
  familyInfo,
  inspectionSpoken,
  inspectionSubtitle,
  inspectionTitle,
  scoreText,
  searchHitStatus,
  searchHitSubtitle,
  sortUpcoming,
  statusWords,
  upcomingIsLate,
  upcomingSubtitle,
  upcomingTitle,
  villaLabel,
} from '../core/format';
import { parseActivityRows, parseDashboard, parseInspectionSummary, parseUpcoming } from '../schemas';

const inspection = (id: number, over: Record<string, unknown> = {}) => {
  const row = parseInspectionSummary(rawInspection(id, over));
  if (!row) throw new Error('fixture is not an inspection');
  return row;
};

describe('the dashboard tabs', () => {
  it('starts with All and then has a tab per template family the server sent, in the website\'s order', () => {
    const dashboard = parseDashboard({
      recent_inspections: [rawInspection(1)],
      recent_by_template: { snagging: [rawInspection(2, { template_name: 'Snagging' })], mod: [rawInspection(3)], minibar_checklist: [] },
    });
    const tabs = dashboardTabs(dashboard.recentInspections, dashboard.recentByTemplate);
    expect(tabs.map((tab) => tab.value)).toEqual(['all', 'mod', 'snagging', 'minibar_checklist']);
    expect(tabs.map((tab) => tab.label)).toEqual(['All', 'MOD', 'Snagging', 'Minibar']);
    expect(tabs.map((tab) => tab.accessibilityLabel)).toEqual(['All inspections', 'Manager on Duty inspections', 'Snagging inspections', 'Minibar checklist inspections']);
    expect(tabs.map((tab) => tab.templateName)).toEqual([null, 'Manager on Duty', 'Snagging', 'Minibar Checklist']);
    expect(tabs[0].inspections.map((row) => row.id)).toEqual([1]);
    expect(tabs[1].inspections.map((row) => row.id)).toEqual([3]);
    // A family with nothing in it still has its tab.
    expect(tabs[3].inspections).toEqual([]);
  });

  it('is All alone when the server sent no family', () => {
    expect(dashboardTabs([], {}).map((tab) => tab.value)).toEqual(['all']);
  });

  it('adds a family it does not know after the known ones, with its key written out', () => {
    const tabs = dashboardTabs([], { deep_clean: [], snagging: [] });
    expect(tabs.map((tab) => tab.value)).toEqual(['all', 'snagging', 'deep_clean']);
    expect(tabs[2]).toMatchObject({ label: 'Deep clean', templateName: null });
    expect(familyInfo('__proto__')).toMatchObject({ templateName: null });
  });

  it('never has more tabs than a segmented control holds', () => {
    const many = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((key) => [key, []]));
    expect(dashboardTabs([], many)).toHaveLength(MAX_DASHBOARD_TABS);
  });
});

describe('one inspection in words', () => {
  it('writes who, where, the villa and the item count of a Snagging inspection', () => {
    const row = inspection(2, { template_name: 'Snagging', villa_selection: 'BOTH', snagging_item_count: 12, location_name: 'Beach Villa 101' });
    expect(inspectionSubtitle(row)).toBe('Test Inspector · Beach Villa 101 · Both villas · 12 items');
    expect(inspectionSubtitle(inspection(3, { template_name: 'Snagging', villa_selection: 'LV', snagging_item_count: 1 }))).toBe('Test Inspector · Lagoon Villa · 1 item');
  });

  it('leaves the villa and the count to the Snagging template only', () => {
    expect(inspectionSubtitle(inspection(1, { villa_selection: 'BV', snagging_item_count: 5, location_name: 'Main kitchen' }))).toBe('Test Inspector · Main kitchen');
    expect(inspectionSubtitle(inspection(1, { inspector_name: null }))).toBe('');
  });

  it('names the villas', () => {
    expect([villaLabel('BV'), villaLabel('LV'), villaLabel('BOTH'), villaLabel(null)]).toEqual(['Beach Villa', 'Lagoon Villa', 'Both villas', '']);
  });

  it('writes a score as a whole percentage, or nothing', () => {
    expect([scoreText(92.5), scoreText(0), scoreText(100), scoreText(61.4), scoreText(null), scoreText(undefined), scoreText(NaN)]).toEqual(['93%', '0%', '100%', '61%', '', '', '']);
  });

  it('names an inspection by its title, else its template, else a plain word', () => {
    expect(inspectionTitle({ title: 'Snagging - 22 Nov 2026', template_name: 'Snagging' })).toBe('Snagging - 22 Nov 2026');
    expect(inspectionTitle({ title: '  ', template_name: 'Snagging' })).toBe('Snagging');
    expect(inspectionTitle({ title: '', template_name: null })).toBe('Inspection');
  });

  it('says it all in one sentence for a screen reader', () => {
    const done = inspection(2, { status: 'completed', score: '92.50', completed_at: '2026-11-21 23:59:00', template_name: 'Snagging', title: 'Snagging - 21 Nov 2026' });
    expect(inspectionSpoken(done)).toBe('Snagging - 21 Nov 2026, Completed, score 93%, completed Sat 21 Nov, 23:59, Test Inspector');
    expect(inspectionSpoken(inspection(1))).toBe('Manager on Duty - 22 Nov 2026, In progress, started Sun 22 Nov, 09:30, Test Inspector');
  });
});

describe('what is coming up', () => {
  const [late, ahead, unreadable] = parseUpcoming([
    rawSchedule(1, { title: 'Morning walk', next_due: '2026-11-20 09:00:00' }),
    rawSchedule(2, { title: null, template_name: 'Minibar Checklist', next_due: '2099-01-01 09:00:00', assigned_name: null }),
    rawSchedule(3, { title: null, template_name: null, next_due: 'soon' }),
  ]);

  it('names a schedule by its title, else its template', () => {
    expect([upcomingTitle(late), upcomingTitle(ahead), upcomingTitle(unreadable)]).toEqual(['Morning walk', 'Minibar Checklist', 'Inspection']);
  });

  it('says who and when, and "Not assigned" when nobody is', () => {
    expect(upcomingSubtitle(late)).toBe('Test Inspector · Due Fri 20 Nov, 09:00');
    expect(upcomingSubtitle(ahead)).toBe('Not assigned · Due Thu 1 Jan, 09:00');
    expect(upcomingSubtitle(unreadable)).toBe('Test Inspector');
  });

  it('knows a late one, at a clock it is given', () => {
    const now = Date.parse('2026-11-22T12:00:00+05:00');
    expect([upcomingIsLate(late, undefined, now), upcomingIsLate(ahead, undefined, now), upcomingIsLate(unreadable, undefined, now)]).toEqual([true, false, false]);
  });

  it('sorts the soonest first and an unreadable time last', () => {
    expect(sortUpcoming([ahead, unreadable, late]).map((item) => item.id)).toEqual([1, 2, 3]);
  });
});

describe('search hits', () => {
  const hit = (type: 'inspection' | 'action' | 'template', subtitle: string, url = 'https://portal.example.test/audit/run/12') => ({ type, title: 'T', subtitle, url });

  it('writes the website\'s status words as words: "In_progress" is "In progress"', () => {
    expect(statusWords('In_progress')).toBe('In progress');
    expect(statusWords('On_hold')).toBe('On hold');
    expect(statusWords('Open')).toBe('Open');
    expect(statusWords('Completed')).toBe('Completed');
    expect(statusWords('  ')).toBe('');
    expect(statusWords('two__words  spaced')).toBe('Two words spaced');
  });

  it('reads an inspection\'s status from what the website says about it, and from its address when it says nothing', () => {
    expect(searchHitStatus(hit('inspection', 'In_progress', 'https://portal.example.test/audit/run/12'))).toBe('in_progress');
    expect(searchHitStatus(hit('inspection', 'Completed', 'https://portal.example.test/audit/report/12'))).toBe('completed');
    // The website sends an inspection in progress to its runner and a completed one to its report.
    expect(searchHitStatus(hit('inspection', 'Inspection', 'https://portal.example.test/audit/run/12'))).toBe('in_progress');
    expect(searchHitStatus(hit('inspection', '', '/audit/report/7?x=1'))).toBe('completed');
    expect(searchHitStatus(hit('inspection', '', '/audit/other/7'))).toBeNull();
    expect(searchHitStatus(hit('action', 'In_progress'))).toBeNull();
    expect(searchHitStatus(hit('template', 'Template'))).toBeNull();
  });

  it('gives a hit a second line only when it adds something', () => {
    // The status of an inspection is a pill, and a template's "Template" repeats its group heading.
    expect(searchHitSubtitle(hit('inspection', 'In_progress'))).toBeNull();
    expect(searchHitSubtitle(hit('inspection', 'Completed', '/audit/report/3'))).toBeNull();
    expect(searchHitSubtitle(hit('template', 'Template', '/audit/template_builder?id=3'))).toBeNull();
    // An action keeps its status as words.
    expect(searchHitSubtitle(hit('action', 'In_progress', '/audit/actions?highlight=7'))).toBe('In progress');
    expect(searchHitSubtitle(hit('action', 'On_hold', '/audit/actions?highlight=7'))).toBe('On hold');
    expect(searchHitSubtitle(hit('action', '', '/audit/actions?highlight=7'))).toBeNull();
  });
});

describe('how fresh the numbers are', () => {
  it('writes the Maldives clock of the moment an answer was read', () => {
    // 04:11 UTC on the 22nd is 09:11 in Maldives.
    expect(asOfText(Date.parse('2026-11-22T04:11:07Z'))).toBe('09:11');
    expect(asOfText(Date.parse('2026-11-22T19:30:00Z'))).toBe('00:30');
  });

  it('gives nothing for a moment that is not one, so a heading never shows a wrong time', () => {
    for (const bad of [0, -1, NaN, Infinity, null, undefined]) expect(asOfText(bad)).toBeNull();
  });
});

describe('recent activity', () => {
  const [row] = parseActivityRows([rawActivity(1, { action: 'inspection_completed' })]);

  it('writes a sentence from the person and the action code', () => {
    expect(activityText(row)).toBe('Test Inspector completed an inspection');
    expect(activityText({ user_name: 'Test Admin', action: 'action_status_changed' })).toBe("Test Admin changed an action's status");
    expect(activityText({ user_name: null, action: 'template_saved' })).toBe('The system saved a template');
  });

  it('writes out an action code it has no words for, and never throws', () => {
    expect(activityText({ user_name: 'Test Admin', action: 'asset_retired' })).toBe('Test Admin asset retired');
    expect(activityText({ user_name: 'Test Admin', action: '' })).toBe('Test Admin did something');
    expect(activityText({ user_name: 'Test Admin', action: 'constructor' })).toBe('Test Admin constructor');
  });
});
