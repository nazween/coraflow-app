/**
 * B-APP-30, acceptance 8: the accessibility sweep. Every Wave B screen is rendered through the real route files with the fake portal,
 * and the tree is walked:
 *
 *  - no pressable without an accessibilityLabel or text, and none without an accessibilityRole;
 *  - no pressable below 44 pt (its declared height or width, with its hit slop, is read; a size that comes from the content is counted
 *    and listed, not judged: jest has no layout);
 *  - no status by colour alone: every Pill (the kit's StatusPill draws one) has a word and an icon, a screen that shows a status shows
 *    at least one, and no small filled shape stands alone without words.
 *
 * Results are listed per screen: each screen is one test, and the summary line of every screen is printed when the file has run.
 */
import { AccessibilityInfo } from 'react-native';
import { configure, screen as rendered } from '@testing-library/react-native';

import type { ModuleManifest } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import activity from '@/modules/activity/module';
import { resetAttendanceState } from '@/modules/activity/extras/outbox';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import { resetDecisions } from '@/modules/exit_pass/flow/decisions';
import { resetFlowOutboxState } from '@/modules/exit_pass/flow/outbox';
import gatePass from '@/modules/gate_pass/module';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';
import { resetOutboxState as resetTripOutboxState } from '@/modules/trip/outbox';
import { resetToasts } from '@/ui/overlays/toast';

import { sweep, summaryOf, openScreen, type SweepResult } from './appKit';
import { SEED, type Persona } from './fakeWaveB';

configure({ asyncUtilTimeout: 8000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];

interface Screen {
  module: string;
  route: string;
  who: Persona;
  /** The screen shows a status (a stage, a state, a priority): at least this many Pills must be on it. */
  pills?: number;
}

const S = SEED;

/** Every screen of the eight modules: the routes of wave-B.md section 3, each opened by a person who may use it. */
const SCREENS: Screen[] = [
  // Exit pass
  { module: 'exit_pass', route: '/m/exit_pass', who: 'employee', pills: 1 },
  // The New form is swept as people with no open pass: the employee owns the seeded pass 101 (waiting for the HOD), so for them
  // /new opens that pass for editing, which the /edit row below already sweeps. The HOD row also sweeps the create-for-others picker.
  { module: 'exit_pass', route: '/m/exit_pass/new', who: 'hrHod' },
  { module: 'exit_pass', route: '/m/exit_pass/new', who: 'hod' },
  { module: 'exit_pass', route: `/m/exit_pass/${S.pass.waitingHod}/edit`, who: 'employee' },
  { module: 'exit_pass', route: '/m/exit_pass/on-behalf', who: 'hod' },
  { module: 'exit_pass', route: `/m/exit_pass/${S.pass.waitingHod}`, who: 'hod', pills: 1 },
  { module: 'exit_pass', route: `/m/exit_pass/${S.pass.readyAtGate}`, who: 'security', pills: 1 },
  { module: 'exit_pass', route: '/m/exit_pass/all', who: 'sysadmin', pills: 1 },
  { module: 'exit_pass', route: '/m/exit_pass/pending', who: 'hod' },
  { module: 'exit_pass', route: '/m/exit_pass/security-check', who: 'security' },
  { module: 'exit_pass', route: '/m/exit_pass/security-check/scan', who: 'security' },
  { module: 'exit_pass', route: '/m/exit_pass/departures', who: 'security', pills: 1 },
  // Gate pass
  { module: 'gate_pass', route: '/m/gate_pass', who: 'purchasing', pills: 1 },
  { module: 'gate_pass', route: '/m/gate_pass/new', who: 'purchasing' },
  { module: 'gate_pass', route: `/m/gate_pass/${S.gatePass.purchasing}`, who: 'purchasing', pills: 1 },
  { module: 'gate_pass', route: `/m/gate_pass/${S.gatePass.purchasing}/qr`, who: 'purchasing' },
  // Trips
  { module: 'trip', route: '/m/trip', who: 'employee', pills: 1 },
  { module: 'trip', route: `/m/trip/${S.trip.open}`, who: 'employee', pills: 1 },
  { module: 'trip', route: `/m/trip/${S.trip.open}/participants`, who: 'employee' },
  { module: 'trip', route: '/m/trip/manage', who: 'hrHod', pills: 1 },
  { module: 'trip', route: '/m/trip/new', who: 'hrHod' },
  { module: 'trip', route: `/m/trip/${S.trip.open}/edit`, who: 'hrHod' },
  { module: 'trip', route: `/m/trip/${S.trip.open}/people`, who: 'hrHod' },
  { module: 'trip', route: '/m/trip/security', who: 'security', pills: 1 },
  { module: 'trip', route: `/m/trip/${S.trip.open}/roll-call`, who: 'security' },
  // Events
  { module: 'event', route: '/m/event', who: 'employee', pills: 1 },
  { module: 'event', route: '/m/event/history', who: 'employee' },
  { module: 'event', route: `/m/event/${S.event.individual}`, who: 'employee', pills: 1 },
  { module: 'event', route: `/m/event/${S.event.team}/teams`, who: 'employee', pills: 1 },
  { module: 'event', route: `/m/event/${S.event.individual}/participants`, who: 'employee' },
  { module: 'event', route: '/m/event/manage', who: 'hrHod', pills: 1 },
  { module: 'event', route: '/m/event/new', who: 'hrHod' },
  { module: 'event', route: `/m/event/${S.event.individual}/edit`, who: 'hrHod' },
  { module: 'event', route: `/m/event/${S.event.individual}/broadcast`, who: 'hrHod' },
  // Activities
  { module: 'activity', route: '/m/activity', who: 'hod', pills: 1 },
  { module: 'activity', route: '/m/activity?tab=list', who: 'hod', pills: 1 },
  { module: 'activity', route: '/m/activity?tab=today', who: 'hod', pills: 1 },
  { module: 'activity', route: `/m/activity/${S.activity.today}`, who: 'hod', pills: 1 },
  { module: 'activity', route: '/m/activity/new', who: 'hod' },
  { module: 'activity', route: `/m/activity/${S.activity.today}/edit`, who: 'hod' },
  { module: 'activity', route: '/m/activity/import', who: 'hod' },
  { module: 'activity', route: `/m/activity/${S.activity.today}/attendance`, who: 'hod' },
  // Tasks
  { module: 'task', route: '/m/task', who: 'employee', pills: 1 },
  { module: 'task', route: `/m/task/${S.task.toEmployee}`, who: 'employee', pills: 1 },
  { module: 'task', route: '/m/task/new', who: 'employee' },
  { module: 'task', route: `/m/task/${S.task.byEmployee}/edit`, who: 'employee' },
  // Buggy
  { module: 'buggy', route: '/m/buggy', who: 'maintenance', pills: 1 },
  { module: 'buggy', route: '/m/buggy/new', who: 'admin' },
  { module: 'buggy', route: `/m/buggy/${S.buggy.pending}`, who: 'maintenance', pills: 1 },
  // Calendar
  { module: 'calendar', route: '/m/calendar', who: 'hrHod' },
  { module: 'calendar', route: '/m/calendar/new', who: 'hrHod' },
  { module: 'calendar', route: `/m/calendar/${S.entry.first}/edit`, who: 'hrHod' },
];

const results: { screen: Screen; result: SweepResult }[] = [];
/** Calls a screen made to a route the portal does not have, by screen (a contract check on the side: wave-B.md names every route). */
const unknownCalls: Record<string, string[]> = {};

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
  resetFlowOutboxState();
  resetTripOutboxState();
  resetAttendanceState();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  const lines = results.map(({ screen, result }) => `  ${summaryOf(screen.route, screen.who, result)}`);
  const totals = results.reduce((sum, { result }) => sum + result.pressables, 0);
  const unknown = Object.entries(unknownCalls).filter(([, calls]) => calls.length > 0).map(([route, calls]) => `  ${route}: ${[...new Set(calls)].join(', ')}`);
  if (unknown.length > 0) console.log(`Calls to routes the fake portal (wave-B.md section 3) does not have:\n${unknown.join('\n')}`);
  console.log(`Accessibility sweep of Wave B: ${results.length} screens, ${totals} pressables\n${lines.join('\n')}`);
});

/** The test ids of the kit's failure states (`forbidden-state`, `error-state`, `not-found-screen`) and the modules' own ones
 * (`<module>-forbidden`, `<module>-detail-error`, `<module>-not-found` and so on). */
const FAILED_STATE = /(^|-)(forbidden|not-found)(-state|-screen)?$|(^|-)error-state$|^[a-z]+(-[a-z]+)*-(detail|list|form|day|today|attendance|hub|screen)-error$|^[a-z_]+-error$/;

const detail = (findings: { who: string; detail: string }[]) => findings.map((finding) => `${finding.who}: ${finding.detail}`);

describe('every Wave B screen', () => {
  it.each(SCREENS.map((screen) => [screen.module, screen.route, screen.who, screen] as const))('%s %s as %s', async (_module, _route, _who, screen) => {
    const { server } = await openScreen({ who: screen.who, href: screen.route, manifests: MANIFESTS });
    const result = await sweep();
    unknownCalls[screen.route] = server.log.filter((request) => (request.status === 404 || request.status === 405) && !request.applied).map((request) => `${request.method} ${request.path}`);
    results.push({ screen, result });

    // Something was drawn and can be pressed (a screen of nothing would pass every rule), and it is the screen's content: no
    // forbidden, error or not-found state is on screen, and the portal refused none of the screen's calls.
    expect(result.pressables).toBeGreaterThan(0);
    const failedStates = rendered.queryAllByTestId(FAILED_STATE).map((node) => String(node.props.testID));
    expect({ failedStates: [...new Set(failedStates)] }).toEqual({ failedStates: [] });
    const refused = server.log.filter((request) => request.status >= 400).map((request) => `${request.status} ${request.method} ${request.path}`);
    expect({ refused }).toEqual({ refused: [] });
    expect({ unlabelled: detail(result.unlabelled) }).toEqual({ unlabelled: [] });
    expect({ noRole: detail(result.noRole) }).toEqual({ noRole: [] });
    expect({ below44pt: detail(result.small) }).toEqual({ below44pt: [] });
    // No status by colour alone.
    expect({ pillsWithoutBoth: detail(result.pillsNotBoth) }).toEqual({ pillsWithoutBoth: [] });
    expect({ colourOnly: detail(result.colourOnly) }).toEqual({ colourOnly: [] });
    if (screen.pills) expect(result.pills).toBeGreaterThanOrEqual(screen.pills);
  }, 40000);
});
