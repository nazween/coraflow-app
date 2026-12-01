/**
 * B-APP-30 (integration, for REPORT.md): the second part of a module is reachable from the first. Wave B built most modules in two
 * parts (a hub and a manage or approvals half) that plug into each other through slots; each half was tested alone. Here the hub or
 * detail of part 1 is drawn for a person who may use part 2, every button on it is pressed, and the routes it navigates to are
 * collected: the routes of wave-B.md section 3 that the person must be able to reach in one step have to be among them.
 *
 * Navigation is a spy here (the router is not run), so a press only records where it would go.
 */
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen } from '@testing-library/react-native';
import React, { type ReactElement } from 'react';

import { resetNetMonitor } from '@/lib/net';
import { ActivityDetailScreen } from '@/modules/activity/screens/ActivityDetailScreen';
import { ActivitiesScreen } from '@/modules/activity/screens/ActivitiesScreen';
import { resetAttendanceState } from '@/modules/activity/extras/outbox';
import { RequestsScreen } from '@/modules/buggy/screens/RequestsScreen';
import { CalendarScreen } from '@/modules/calendar/screens/CalendarScreen';
import { EventDetailScreen } from '@/modules/event/screens/EventDetailScreen';
import { UpcomingScreen as EventHub } from '@/modules/event/screens/UpcomingScreen';
import { ApprovalsScreen } from '@/modules/exit_pass/flow/screens/ApprovalsScreen';
import { GateHubScreen } from '@/modules/exit_pass/flow/screens/GateHubScreen';
import { HubScreen } from '@/modules/exit_pass/screens/HubScreen';
import { PassDetailScreen } from '@/modules/exit_pass/screens/PassDetailScreen';
import { DetailScreen as GatePassDetail } from '@/modules/gate_pass/screens/DetailScreen';
import { ListScreen as GatePassList } from '@/modules/gate_pass/screens/ListScreen';
import { ManageScreen as EventManage } from '@/modules/event/manage/screens/ManageScreen';
import { ManageScreen as TripManage } from '@/modules/trip/manage/screens/ManageScreen';
import { TaskDetailScreen } from '@/modules/task/screens/TaskDetailScreen';
import { TasksScreen } from '@/modules/task/screens/TasksScreen';
import { TripDetailScreen } from '@/modules/trip/screens/TripDetailScreen';
import { UpcomingScreen as TripHub } from '@/modules/trip/screens/UpcomingScreen';
import { resetOutboxState as resetTripOutboxState } from '@/modules/trip/outbox';
import { renderWithApp } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { sleep } from './appKit';
import { SEED, createWaveBServer, personaMe, type Persona, type WaveB } from './fakeWaveB';

configure({ asyncUtilTimeout: 8000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetTripOutboxState();
  resetAttendanceState();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

interface Case {
  /** What the person is looking at. */
  name: string;
  who: Persona;
  screen: ReactElement;
  /** Routes of wave-B.md section 3 that one press must be able to reach from here. */
  reaches: string[];
  /** A text that tells the screen has drawn its content, so that the presses start on the real screen. */
  ready: string | RegExp;
  /** Changes the seed of the fake portal before the screen is drawn. */
  prepare?: (wave: WaveB) => void;
}

const S = SEED;

const CASES: Case[] = [
  // Exit pass: the hub leads to the approvals, the gate and the lists, by what the person may do.
  { name: 'exit pass hub, employee', who: 'employee', screen: <HubScreen />, reaches: ['/m/exit_pass/new'], ready: 'Test Atoll' },
  { name: 'exit pass hub, HOD', who: 'hod', screen: <HubScreen />, reaches: ['/m/exit_pass/new', '/m/exit_pass/pending', '/m/exit_pass/on-behalf'], ready: /./ },
  { name: 'exit pass hub, security', who: 'security', screen: <HubScreen />, reaches: ['/m/exit_pass/security-check'], ready: /./ },
  { name: 'exit pass hub, sysadmin', who: 'sysadmin', screen: <HubScreen />, reaches: ['/m/exit_pass/all'], ready: /./ },
  { name: 'exit pass detail, the owner', who: 'employee', screen: <PassDetailScreen id={S.pass.waitingHod} />, reaches: [`/m/exit_pass/${S.pass.waitingHod}/edit`], ready: 'Test Atoll' },
  { name: 'approvals list, HOD', who: 'hod', screen: <ApprovalsScreen />, reaches: [`/m/exit_pass/${S.pass.waitingHod}`], ready: /Test Employee/ },
  { name: 'gate hub, security', who: 'security', screen: <GateHubScreen />, reaches: ['/m/exit_pass/security-check/scan', '/m/exit_pass/departures', `/m/exit_pass/${S.pass.readyAtGate}`], ready: /./ },
  // Gate pass
  { name: 'gate pass list, purchasing approver', who: 'purchasing', screen: <GatePassList />, reaches: ['/m/gate_pass/new', `/m/gate_pass/${S.gatePass.purchasing}`], ready: /Test Supplier/ },
  // Trips
  { name: 'trips hub, HR HOD', who: 'hrHod', screen: <TripHub />, reaches: ['/m/trip/manage'], ready: 'Test Trip 31' },
  // trip.manage_list is Roles::passesHrhod: a plain HOD (not of Human Resources) also reaches the manage list.
  { name: 'trips hub, HOD', who: 'hod', screen: <TripHub />, reaches: ['/m/trip/manage'], ready: 'Test Trip 31' },
  { name: 'trip manage list, HOD', who: 'hod', screen: <TripManage />, reaches: ['/m/trip/new'], ready: 'Test Trip 31' },
  { name: 'trips hub, security', who: 'security', screen: <TripHub />, reaches: ['/m/trip/security'], ready: 'Test Trip 31' },
  { name: 'trip detail, HR HOD', who: 'hrHod', screen: <TripDetailScreen id={String(S.trip.open)} />, reaches: [`/m/trip/${S.trip.open}/edit`, `/m/trip/${S.trip.open}/people`], ready: 'Test Trip 31' },
  { name: 'trip detail with many people, employee', who: 'employee', screen: <TripDetailScreen id={String(S.trip.open)} />, reaches: [`/m/trip/${S.trip.open}/participants`], ready: 'Test Trip 31', prepare: (wave) => { for (let n = 20; n < 27; n += 1) wave.trips.trips[0].staff.push({ id: 9000 + n, staff_id: `TEST00${n}`, name: `Test Guest ${n}`, department: 'Test Kitchen', position: 'Test Cook', avatar_url: null }); } },
  { name: 'trip detail, security', who: 'security', screen: <TripDetailScreen id={String(S.trip.open)} />, reaches: [`/m/trip/${S.trip.open}/roll-call`], ready: 'Test Trip 31' },
  { name: 'trip manage list, HR HOD', who: 'hrHod', screen: <TripManage />, reaches: ['/m/trip/new', `/m/trip/${S.trip.open}`], ready: 'Test Trip 31' },
  // Events
  { name: 'events hub, HR HOD', who: 'hrHod', screen: <EventHub />, reaches: ['/m/event/manage', '/m/event/history'], ready: 'Test Event 41' },
  { name: 'event detail, HR HOD', who: 'hrHod', screen: <EventDetailScreen id={S.event.individual} />, reaches: [`/m/event/${S.event.individual}/edit`, `/m/event/${S.event.individual}/broadcast`, `/m/event/${S.event.individual}/participants`], ready: 'Test Event 41' },
  { name: 'event manage list, HR HOD', who: 'hrHod', screen: <EventManage />, reaches: ['/m/event/new', `/m/event/${S.event.individual}`], ready: 'Test Event 41' },
  // Activities
  { name: 'activities, HOD', who: 'hod', screen: <ActivitiesScreen />, reaches: ['/m/activity/new'], ready: 'Activities' },
  { name: 'activity detail, HOD', who: 'hod', screen: <ActivityDetailScreen id={String(S.activity.today)} />, reaches: [`/m/activity/${S.activity.today}/edit`, `/m/activity/${S.activity.today}/attendance`], ready: 'Test Activity 51' },
  { name: 'gate pass detail, purchasing approver', who: 'purchasing', screen: <GatePassDetail id={String(S.gatePass.purchasing)} />, reaches: [`/m/gate_pass/${S.gatePass.purchasing}/qr`], ready: /Test Supplier/ },
  // Tasks
  { name: 'tasks hub, employee', who: 'employee', screen: <TasksScreen />, reaches: ['/m/task/new', `/m/task/${S.task.toEmployee}`], ready: 'Test Task 61' },
  { name: 'task detail, the one who gave it', who: 'employee', screen: <TaskDetailScreen id={S.task.byEmployee} />, reaches: [`/m/task/${S.task.byEmployee}/edit`], ready: 'Test Task By Employee' },
  // Buggy
  { name: 'buggy requests, Admin', who: 'admin', screen: <RequestsScreen />, reaches: ['/m/buggy/new', `/m/buggy/${S.buggy.pending}`], ready: /./ },
  // Calendar
  { name: 'calendar, HR HOD', who: 'hrHod', screen: <CalendarScreen />, reaches: ['/m/calendar/new'], ready: /./ },
];

type Node = ReturnType<typeof screen.getByRole>;

/** What a button is called: its label, or the text it holds, or its test id. */
function nameOf(node: Node): string {
  const label = (node.props as { accessibilityLabel?: unknown }).accessibilityLabel;
  if (typeof label === 'string' && label !== '') return label;
  const parts: string[] = [];
  const walk = (current: Node) => {
    for (const child of current.children) {
      if (typeof child === 'string') {
        if (current.type === 'Text') parts.push(child);
      } else {
        walk(child);
      }
    }
  };
  walk(node);
  const text = parts.join(' ').trim();
  return text !== '' ? text : String((node.props as { testID?: unknown }).testID ?? '(unnamed)');
}

describe('part 2 is reachable from part 1 (one press, for the person who may use it)', () => {
  it.each(CASES.map((entry) => [entry.name, entry] as const))('%s', async (_name, entry) => {
    const { server, wave } = createWaveBServer();
    entry.prepare?.(wave);
    const app = await renderWithApp(entry.screen, { server, session: personaMe(entry.who) });
    await sleep(400);
    await app.flush();
    expect(entry.ready === '' ? true : await screen.findAllByText(entry.ready, { exact: typeof entry.ready === 'string' }).then((found) => found.length > 0)).toBe(true);

    // Press every button on the screen once, one after the other. A press may open a sheet over the screen or redraw it, so the
    // buttons are read again after each press (hidden ones too, which a sheet puts behind it), and a name is pressed once per place.
    const pressed: string[] = [];
    const taken = new Set<string>();
    for (let round = 0; round < 140; round += 1) {
      const counts = new Map<string, number>();
      const next = screen.queryAllByRole('button', { includeHiddenElements: true }).find((candidate) => {
        const name = nameOf(candidate);
        const n = (counts.get(name) ?? 0) + 1;
        counts.set(name, n);
        return !taken.has(`${name}#${n}`);
      });
      if (!next) break;
      const name = nameOf(next);
      const index = [...screen.queryAllByRole('button', { includeHiddenElements: true })].filter((candidate) => nameOf(candidate) === name).indexOf(next) + 1;
      taken.add(`${name}#${index}`);
      pressed.push(name);
      try {
        await fireEvent.press(next);
      } catch {
        // A press that is refused, or whose button went away with the redraw, is not what is judged here.
      }
    }
    await app.flush();

    const routes = [...(app.router?.push.mock.calls ?? []), ...(app.router?.navigate.mock.calls ?? [])].map((call) => String(typeof call[0] === 'string' ? call[0] : (call[0] as { pathname?: string })?.pathname));
    const bare = routes.map((route) => route.split('?')[0]);
    expect({ screen: entry.name, missing: entry.reaches.filter((route) => !bare.includes(route)), reached: [...new Set(bare)], pressed: pressed.length }).toEqual({ screen: entry.name, missing: [], reached: [...new Set(bare)], pressed: pressed.length });
  }, 60000);
});

describe('known gaps found by this suite (each is listed in REPORT.md with the task that owns it)', () => {
  // The Import button of the Activities list was left to the part 1 owner (B-APP-09) by the part 2 task (B-APP-10: "OPEN: part 1 has
  // no slot on the Activities list, so the part 1 owner must render <ImportHeaderAction />"). Nothing renders it, so a manager cannot
  // reach /m/activity/import from the app (only the web link /activities/bulk leads there). `it.failing` keeps the test in place and
  // green while the gap is open; when the button is added this test fails, and the marker is to be removed.
  it.failing('KNOWN GAP (B-APP-09 / B-APP-10): the Activities list has a button to the import screen for a manager', async () => {
    const { server } = createWaveBServer();
    const app = await renderWithApp(<ActivitiesScreen />, { server, session: personaMe('hod') });
    await sleep(400);
    await app.flush();
    expect(await screen.findByText('Activities')).toBeTruthy();
    expect(screen.getByRole('button', { name: /import/i })).toBeTruthy();
  });
});
