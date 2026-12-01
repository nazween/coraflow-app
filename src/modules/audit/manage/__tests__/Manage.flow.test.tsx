/**
 * Schedules, assets and training through the harness (task C-APP-AUD-06).
 * Mappers, who can write, a schedule save (and a 422 on the title and the choice rows), an asset save and search,
 * deleting a programme, and saving attendance. A notice for schedule, asset or training reads that list again.
 */
import React, { useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { useIsRestoring } from '@tanstack/react-query';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, fakeNotice, fakeSocket, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import auditManifest from '../../module';
import { auditKeys } from '../../keys';
import * as scheduleSheet from '../components/ScheduleFormSheet';
import { rawSchedule } from '../../core/testing/fixtures';
import { MANAGER_CAPS, VIEWER_CAPS, openScreen } from '../../core/testing/open';
import { installAuditRoutes } from '../../core/testing/portal';
import { addCalendarDays, assetOverdue, certMark, maldivesYmd, scheduleDetail } from '../format';
import { AssetsScreen } from '../screens/AssetsScreen';
import { SchedulesScreen } from '../screens/SchedulesScreen';
import { SessionScreen } from '../screens/SessionScreen';
import { TrainingScreen } from '../screens/TrainingScreen';
import { rawAsset, rawAttendance, rawProgram, rawSession } from '../testing/fixtures';
import { installManage, type ManageState } from '../testing/portal';
import {
  assetPayload,
  attendancePayload,
  parseAttendance,
  parseSchedules,
  programPayload,
  schedulePayload,
  sessionPayload,
  type AssetFormValues,
  type ProgramFormValues,
  type ScheduleFormValues,
  type SessionFormValues,
} from '../schemas';

jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const PEOPLE = [
  { id: 7, name: 'Test Person 7', department: 'Quality' },
  { id: 8, name: 'Test Person 8', department: 'Quality' },
  { id: 9, name: 'Test Person 9', department: 'Quality' },
];

const SCHEDULE_VALUES: ScheduleFormValues = {
  template_id: 1,
  title: 'Morning walk',
  frequency: 'weekly',
  time_of_day: '09:00',
  day_of_week: 1,
  day_of_month: 1,
  assigned_to: null,
  location_id: null,
  is_active: true,
};

interface OpenManageOptions {
  caps?: readonly string[];
  seed?: Partial<ManageState>;
  offline?: boolean;
  templates?: Record<string, unknown>[];
}

async function openManage(element: ReactElement, options: OpenManageOptions = {}) {
  let manage!: ManageState;
  const opened = await openScreen(element, {
    caps: options.caps ? [...options.caps] : MANAGER_CAPS,
    portal: { employees: PEOPLE, ...(options.templates !== undefined ? { templates: options.templates } : {}) },
    offline: options.offline,
    customize: (_server, portal) => {
      manage = installManage(portal, options.seed);
    },
  });
  return { ...opened, manage };
}

const reads = (server: FakeServer, action: string): number => server.requests(`GET /audit/read/${action}`).length;

const gate = {
  open: false,
  restoring: true,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    gate.listeners.add(listener);
    return () => {
      gate.listeners.delete(listener);
    };
  },
  release() {
    gate.open = true;
    for (const listener of [...gate.listeners]) listener();
  },
};

function Late({ children }: { children: ReactNode }) {
  const open = useSyncExternalStore(gate.subscribe, () => gate.open, () => gate.open);
  const restoring = useIsRestoring();
  useEffect(() => {
    gate.restoring = restoring;
  }, [restoring]);
  return open ? <>{children}</> : null;
}

async function openLive(element: ReactElement, seed: Partial<ManageState> = {}) {
  const server = createFakeServer();
  const portal = installAuditRoutes(server, { employees: PEOPLE });
  const manage = installManage(portal, seed);
  gate.open = false;
  gate.restoring = true;
  const app = await renderWithApp(<Late>{element}</Late>, {
    session: 'employee',
    caps: MANAGER_CAPS,
    server,
    manifests: [auditManifest],
    settings: { realtime: { versions: true, socket: true, host: 'relay.test', key: 'k' } },
    noJitter: true,
  });
  await waitFor(() => {
    if (gate.restoring) throw new Error('The saved query cache is still being restored');
  });
  app.client.removeQueries({ queryKey: [auditManifest.id] });
  await act(async () => {
    gate.release();
  });
  await app.flush();
  const socket = fakeSocket(app.me?.user.id ?? 0);
  socket.connect();
  await waitFor(() => expect(socket.live).toBe(true));
  return { server, manage, socket };
}

async function chooseTemplate() {
  await fireEvent.press(await screen.findByTestId('audit-schedule-form-template'));
  await fireEvent.press(await screen.findByTestId('audit-schedule-form-templates-option-1'));
  await waitFor(() => expect(within(screen.getByTestId('audit-schedule-form-template')).getByText('Manager on Duty')).toBeTruthy());
}

describe('mappers', () => {
  const now = Date.UTC(2026, 10, 25, 20, 0, 0);

  it('builds the website payloads and keeps Sunday as 0', () => {
    expect(maldivesYmd(now)).toBe('2026-11-26');
    expect(schedulePayload(SCHEDULE_VALUES)).toEqual({
      template_id: 1,
      title: 'Morning walk',
      frequency: 'weekly',
      day_of_week: 1,
      day_of_month: null,
      time_of_day: '09:00',
      assigned_to: null,
      location_id: null,
      is_active: 1,
    });
    expect(schedulePayload(SCHEDULE_VALUES)).not.toHaveProperty('id');
    expect(schedulePayload({ ...SCHEDULE_VALUES, day_of_week: 0 }).day_of_week).toBe(0);
    expect(schedulePayload({ ...SCHEDULE_VALUES, frequency: 'daily' })).toMatchObject({ day_of_week: null, day_of_month: null });
    expect(schedulePayload({ ...SCHEDULE_VALUES, frequency: 'monthly', day_of_month: 15 })).toMatchObject({ day_of_week: null, day_of_month: 15 });
    expect(schedulePayload({ ...SCHEDULE_VALUES, is_active: false }).is_active).toBe(0);
    expect(schedulePayload(SCHEDULE_VALUES, 4).id).toBe(4);

    const asset: AssetFormValues = { name: 'Pool ladder', category: 'equipment', location_id: null, serial_number: '', status: 'active', next_inspection_due: '', notes: '' };
    expect(assetPayload(asset)).toMatchObject({ name: 'Pool ladder', next_inspection_due: null, location_id: null });
    expect(assetPayload(asset)).not.toHaveProperty('id');

    const program: ProgramFormValues = { name: 'Pool safety', category: 'Service', duration_hours: '', description: '', is_mandatory: true };
    expect(programPayload(program)).toEqual({ name: 'Pool safety', description: '', category: 'Service', duration_hours: null, is_mandatory: 1 });

    const session: SessionFormValues = { program_id: 1, instructor: 'Test Trainer', scheduled_day: '2026-12-01', scheduled_time: '09:00', location: 'Training room', notes: '' };
    expect(sessionPayload(session)).toMatchObject({ scheduled_date: '2026-12-01T09:00', program_id: 1 });
    expect(sessionPayload({ ...session, scheduled_day: '' }).scheduled_date).toBeNull();

    expect(attendancePayload({ sessionId: 3, userId: 7, status: 'absent', score: 80, certifiedUntil: '2027-01-01' })).toEqual({
      session_id: 3,
      user_id: 7,
      status: 'absent',
      score: 80,
      certified_until: '2027-01-01',
    });

    expect(parseSchedules([{ id: 1, day_of_week: 0, frequency: 'weekly' }, { title: 'no id' }])[0].day_of_week).toBe(0);
    expect(parseSchedules([{ title: 'no id' }])).toEqual([]);
    expect(parseAttendance([{ id: 1 }, { id: 2, user_id: 7, status: 'attended' }])).toHaveLength(1);

    expect(assetOverdue('2026-11-26', now)).toBe(true);
    expect(assetOverdue('2026-11-27', now)).toBe(false);
    expect(certMark('2026-11-26', now).label).toBe('Expired');
    expect(certMark('2026-12-26', now).label).toBe('Expiring');
    expect(certMark('2026-12-27', now).label).toBe('Valid');
    expect(certMark(null, now).label).toBe('Valid');

    const weekly = { frequency: 'weekly' as const, dayOfMonth: null, timeOfDay: null, templateName: null, locationName: null, assignedName: null, nextDue: null };
    expect(scheduleDetail({ ...weekly, dayOfWeek: null })).toBe('No location · Unassigned · Day not set');
    expect(scheduleDetail({ ...weekly, dayOfWeek: null })).not.toContain('Every');
    expect(scheduleDetail({ ...weekly, dayOfWeek: 1 })).toContain('Every Monday');
  });
});

describe('schedules', () => {
  it('hides the page without audit.access and stays read-only without audit.schedules', async () => {
    const hidden = await openManage(<SchedulesScreen />, { caps: [] });
    expect(await screen.findByTestId('audit-schedules-forbidden')).toBeTruthy();
    expect(reads(hidden.server, 'get_schedules')).toBe(0);
    await cleanup();

    await openManage(<SchedulesScreen />, { caps: VIEWER_CAPS, seed: { schedules: [rawSchedule(1, { title: 'Morning walk', assigned_to: null })] } });
    expect(await screen.findByTestId('audit-schedule-1')).toBeTruthy();
    expect(screen.queryByTestId('audit-schedules-new')).toBeNull();
    await fireEvent.press(screen.getByTestId('audit-schedule-1'));
    expect(await screen.findByTestId('audit-schedule-form-title')).toBeTruthy();
    expect(screen.queryByTestId('audit-schedule-form-save')).toBeNull();
    expect(screen.queryByTestId('audit-schedule-form-delete')).toBeNull();
  });

  it('links to upcoming inspections on the audit home and does not read them here', async () => {
    const { app, server } = await openManage(<SchedulesScreen />, { seed: { schedules: [] } });
    await screen.findByText('No schedules yet');
    await fireEvent.press(screen.getByTestId('audit-schedules-upcoming'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit');
    expect(reads(server, 'get_upcoming_inspections')).toBe(0);
  });

  it('saves a weekly schedule, sends Monday and is_active 1, and shows it', async () => {
    const { server } = await openManage(<SchedulesScreen />, { seed: { schedules: [] } });
    await screen.findByText('No schedules yet');
    await fireEvent.press(screen.getByTestId('audit-schedules-new'));
    await chooseTemplate();
    await fireEvent.changeText(screen.getByTestId('audit-schedule-form-title'), 'Morning walk');
    await fireEvent.press(screen.getByRole('radio', { name: 'Weekly' }));
    await fireEvent.press(screen.getByTestId('audit-schedule-form-save'));

    await waitFor(() => expect(server.requests('POST /audit/write/save_schedule')).toHaveLength(1));
    const sent = server.requests('POST /audit/write/save_schedule')[0];
    expect(sent.body).toEqual({
      template_id: 1,
      title: 'Morning walk',
      frequency: 'weekly',
      day_of_week: 1,
      day_of_month: null,
      time_of_day: '09:00',
      assigned_to: null,
      location_id: null,
      is_active: 1,
    });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Morning walk')).toBeTruthy();
    const row = screen.getByTestId('audit-schedule-50');
    expect(within(row).getByText('Weekly')).toBeTruthy();
    expect(within(row).getByText('Active')).toBeTruthy();
    expect(within(row).getByText(/Manager on Duty/)).toBeTruthy();
    expect(within(row).getByText(/Every Monday/)).toBeTruthy();
    expect(within(row).getByText(/Unassigned/)).toBeTruthy();
    expect(within(row).getByText(/No location/)).toBeTruthy();
  });

  it('sends Sunday as 0', async () => {
    const { server } = await openManage(<SchedulesScreen />, { seed: { schedules: [] } });
    await screen.findByText('No schedules yet');
    await fireEvent.press(screen.getByTestId('audit-schedules-new'));
    await chooseTemplate();
    await fireEvent.changeText(screen.getByTestId('audit-schedule-form-title'), 'Sunday walk');
    await fireEvent.press(screen.getByRole('radio', { name: 'Weekly' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Sunday' }));
    await fireEvent.press(screen.getByTestId('audit-schedule-form-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_schedule')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_schedule')[0].body).toMatchObject({ day_of_week: 0, frequency: 'weekly' });
  });

  it('puts a 422 on the title and does not save', async () => {
    const { server, manage } = await openManage(<SchedulesScreen />, { seed: { schedules: [] } });
    await screen.findByText('No schedules yet');
    await fireEvent.press(screen.getByTestId('audit-schedules-new'));
    await chooseTemplate();
    await fireEvent.changeText(screen.getByTestId('audit-schedule-form-title'), 'Morning walk');
    await fireEvent.press(screen.getByRole('radio', { name: 'Weekly' }));
    manage.refuse.save_schedule = validationFailed({ title: ['The title is too long.'] });
    await fireEvent.press(screen.getByTestId('audit-schedule-form-save'));
    expect(await screen.findByText('The title is too long.')).toBeTruthy();
    expect(manage.schedules).toHaveLength(0);
    expect(server.requests('POST /audit/write/save_schedule')).toHaveLength(1);
  });

  it('keeps a 422 under frequency, the weekday, the day, the assignee, the location and Active', async () => {
    const { server, manage } = await openManage(<SchedulesScreen />, { seed: { schedules: [] } });
    await screen.findByText('No schedules yet');
    await fireEvent.press(screen.getByTestId('audit-schedules-new'));
    await chooseTemplate();
    await fireEvent.changeText(screen.getByTestId('audit-schedule-form-title'), 'Morning walk');
    await fireEvent.press(screen.getByRole('radio', { name: 'Weekly' }));
    manage.refuse.save_schedule = validationFailed({
      frequency: ['Pick a frequency.'],
      day_of_week: ['Pick a weekday.'],
      day_of_month: ['Pick a day of the month.'],
      assigned_to: ['Pick a person.'],
      location_id: ['Pick a place.'],
      is_active: ['Say if it is active.'],
    });
    await fireEvent.press(screen.getByTestId('audit-schedule-form-save'));
    expect(await screen.findByText('Pick a frequency.')).toBeTruthy();
    expect(screen.getByText('Pick a weekday.')).toBeTruthy();
    expect(screen.getByText('Pick a day of the month.')).toBeTruthy();
    expect(screen.getByText('Pick a person.')).toBeTruthy();
    expect(screen.getByText('Pick a place.')).toBeTruthy();
    expect(screen.getByText('Say if it is active.')).toBeTruthy();
    expect(manage.schedules).toHaveLength(0);
    expect(server.requests('POST /audit/write/save_schedule')).toHaveLength(1);
  });

  it('labels a weekly schedule with no day as Day not set', async () => {
    await openManage(<SchedulesScreen />, { seed: { schedules: [rawSchedule(1, { title: 'Weekly walk', frequency: 'weekly', day_of_week: null, assigned_to: null })] } });
    const row = await screen.findByTestId('audit-schedule-1');
    expect(within(row).getByText(/Day not set/)).toBeTruthy();
    expect(within(row).queryByText(/Every a weekday/)).toBeNull();
    expect(within(row).queryByText(/Every Day not set/)).toBeNull();
  });

  it('says nothing matches for a template search, and nothing to choose only when the list is empty', async () => {
    await openManage(<SchedulesScreen />, { seed: { schedules: [] } });
    await screen.findByText('No schedules yet');
    await fireEvent.press(screen.getByTestId('audit-schedules-new'));
    await fireEvent.press(await screen.findByTestId('audit-schedule-form-template'));
    await fireEvent.changeText(await screen.findByTestId('audit-schedule-form-templates-search'), 'zzzz');
    expect(await screen.findByText('Nothing matches.')).toBeTruthy();
    expect(screen.queryByText('Nothing to choose yet.')).toBeNull();
    expect(screen.queryByTestId('audit-schedule-form-templates-option-1')).toBeNull();
    await fireEvent.press(screen.getByTestId('audit-schedule-form-back'));
    await fireEvent.press(await screen.findByTestId('audit-schedule-form-location'));
    await fireEvent.changeText(await screen.findByTestId('audit-schedule-form-locations-search'), 'zzzz');
    expect(await screen.findByText('Nothing matches.')).toBeTruthy();
    expect(screen.queryByText('Nothing to choose yet.')).toBeNull();
    expect(screen.getByTestId('audit-schedule-form-locations-option-none')).toBeTruthy();
    await cleanup();

    await openManage(<SchedulesScreen />, { seed: { schedules: [] }, templates: [] });
    await screen.findByText('No schedules yet');
    await fireEvent.press(screen.getByTestId('audit-schedules-new'));
    await fireEvent.press(await screen.findByTestId('audit-schedule-form-template'));
    expect(await screen.findByText('Nothing to choose yet.')).toBeTruthy();
    expect(screen.queryByText('Nothing matches.')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('audit-schedule-form-templates-search'), 'zzzz');
    expect(await screen.findByText('Nothing matches.')).toBeTruthy();
    expect(screen.queryByText('Nothing to choose yet.')).toBeNull();
  });

  it('hands the row to the sheet as its opener, so focus goes back to the row', async () => {
    const spy = jest.spyOn(scheduleSheet, 'ScheduleFormSheet');
    await openManage(<SchedulesScreen />, { seed: { schedules: [rawSchedule(1, { title: 'Morning walk', assigned_to: null })] } });
    const row = await screen.findByTestId('audit-schedule-1');
    await fireEvent.press(row);
    expect(await screen.findByTestId('audit-schedule-form-title')).toBeTruthy();
    const props = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(props.visible).toBe(true);
    const opener = props.opener as { current: unknown } | undefined;
    // Compared by testID: a failed match on the instance itself would print the whole React tree.
    const current = opener?.current as { props?: { testID?: string } } | null | undefined;
    expect(current).toBeTruthy();
    expect(current?.props?.testID).toBe('audit-schedule-1');
  });

  it('deletes a schedule after confirm', async () => {
    const { server, manage } = await openManage(<SchedulesScreen />, { seed: { schedules: [rawSchedule(1, { title: 'Morning walk', assigned_to: null })] } });
    await fireEvent.press(await screen.findByTestId('audit-schedule-1'));
    await fireEvent.press(await screen.findByTestId('audit-schedule-form-delete'));
    expect(await screen.findByText('Delete this schedule?')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.requests('POST /audit/write/delete_schedule')).toHaveLength(1));
    expect(server.requests('POST /audit/write/delete_schedule')[0].body).toEqual({ id: 1 });
    await waitFor(() => expect(manage.schedules).toEqual([]));
    await waitFor(() => expect(screen.queryByTestId('audit-schedule-1')).toBeNull());
  });

  it('shows Try again when the list fails', async () => {
    const failed = await openManage(<SchedulesScreen />, { seed: { schedules: [rawSchedule(1, { title: 'Morning walk' })], refuse: { get_schedules: apiError('server_error', 'The schedules could not be loaded.', 500) } } });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    delete failed.manage.refuse.get_schedules;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('audit-schedule-1')).toBeTruthy();
  });

  it('keeps the rows and shows the offline banner when the phone goes offline', async () => {
    // One render per test. A second renderWithApp in the same test keeps the first NetInfo monitor, so setOnline would not reach useIsOnline.
    const { app } = await openManage(<SchedulesScreen />, { seed: { schedules: [rawSchedule(2, { title: 'Evening walk', assigned_to: null })] } });
    expect(await screen.findByTestId('audit-schedule-2')).toBeTruthy();
    await app.setOnline(false);
    expect(await screen.findByTestId('audit-offline')).toBeTruthy();
    expect(screen.getByTestId('audit-schedule-2')).toBeTruthy();
  });
});

describe('assets', () => {
  const today = maldivesYmd(Date.now());

  it('lists an overdue asset, searches on the server, and saves one', async () => {
    const { server } = await openManage(<AssetsScreen />, {
      seed: {
        assets: [
          rawAsset(1, { name: 'Pool ladder', next_inspection_due: addCalendarDays(today, -1) }),
          rawAsset(2, { name: 'Beach cart', category: 'vehicle', next_inspection_due: addCalendarDays(today, 10) }),
        ],
      },
    });
    const ladder = await screen.findByTestId('audit-asset-1');
    expect(within(ladder).getByText('Overdue')).toBeTruthy();
    expect(within(ladder).getByText('Active')).toBeTruthy();
    expect(screen.getByTestId('audit-asset-2')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('audit-assets-search'), 'ladder');
    await waitFor(() => {
      const calls = server.requests('GET /audit/read/get_assets');
      expect(calls[calls.length - 1].query).toEqual({ search: 'ladder' });
    });
    await waitFor(() => expect(screen.queryByTestId('audit-asset-2')).toBeNull());
    expect(screen.getByTestId('audit-asset-1')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('audit-assets-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-asset-form-name'), 'Pool pump');
    await fireEvent.press(screen.getByTestId('audit-asset-form-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_asset')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_asset')[0].body).toEqual({
      name: 'Pool pump',
      category: 'equipment',
      location_id: null,
      serial_number: '',
      status: 'active',
      next_inspection_due: null,
      notes: '',
    });
    expect(server.requests('POST /audit/write/save_asset')[0].idempotencyKey).toBeTruthy();
  });

  it('retires an asset on delete, so it leaves the list', async () => {
    const { server, manage } = await openManage(<AssetsScreen />, { seed: { assets: [rawAsset(1, { name: 'Pool ladder' })] } });
    await fireEvent.press(await screen.findByTestId('audit-asset-1'));
    await fireEvent.press(await screen.findByTestId('audit-asset-form-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.requests('POST /audit/write/delete_asset')).toHaveLength(1));
    expect(manage.assets[0].status).toBe('retired');
    await waitFor(() => expect(screen.queryByTestId('audit-asset-1')).toBeNull());
  });

  it('offers no Add asset without audit.assets', async () => {
    await openManage(<AssetsScreen />, { caps: VIEWER_CAPS, seed: { assets: [rawAsset(1)] } });
    expect(await screen.findByTestId('audit-asset-1')).toBeTruthy();
    expect(screen.queryByTestId('audit-assets-new')).toBeNull();
  });

  it('does not download assets without audit.access', async () => {
    const hidden = await openManage(<AssetsScreen />, { caps: [] });
    expect(await screen.findByTestId('audit-assets-forbidden')).toBeTruthy();
    expect(reads(hidden.server, 'get_assets')).toBe(0);
  });

  it('keeps a 422 under category, status and location', async () => {
    const { server, manage } = await openManage(<AssetsScreen />, { seed: { assets: [] } });
    await screen.findByText('No assets yet');
    await fireEvent.press(screen.getByTestId('audit-assets-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-asset-form-name'), 'Pool pump');
    manage.refuse.save_asset = validationFailed({
      category: ['Pick a category.'],
      status: ['Pick a status.'],
      location_id: ['Pick a place.'],
    });
    await fireEvent.press(screen.getByTestId('audit-asset-form-save'));
    expect(await screen.findByText('Pick a category.')).toBeTruthy();
    expect(screen.getByText('Pick a status.')).toBeTruthy();
    expect(screen.getByText('Pick a place.')).toBeTruthy();
    expect(manage.assets).toHaveLength(0);
    expect(server.requests('POST /audit/write/save_asset')).toHaveLength(1);
  });
});

describe('training', () => {
  const today = maldivesYmd(Date.now());

  it('deletes a programme and its sessions after confirm', async () => {
    const { server, manage } = await openManage(<TrainingScreen />, {
      seed: {
        programs: [rawProgram(1, { name: 'Pool safety' })],
        sessions: [rawSession(2, { program_id: 1 })],
        attendance: [rawAttendance(3, { session_id: 2 })],
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-program-1'));
    await fireEvent.press(await screen.findByTestId('audit-program-form-delete'));
    expect(await screen.findByText('Delete this programme?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(server.requests('POST /audit/write/delete_program')).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('audit-program-form-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.requests('POST /audit/write/delete_program')).toHaveLength(1));
    expect(server.requests('POST /audit/write/delete_program')[0].body).toEqual({ id: 1 });
    await waitFor(() => expect(manage.programs).toEqual([]));
    expect(manage.sessions).toEqual([]);
    expect(manage.attendance).toEqual([]);
    await waitFor(() => expect(screen.queryByTestId('audit-program-1')).toBeNull());
  });

  it('keeps a 422 under the programme category', async () => {
    const { server, manage } = await openManage(<TrainingScreen />, { seed: { programs: [] } });
    await screen.findByText('No programmes yet');
    await fireEvent.press(screen.getByTestId('audit-training-program-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-program-form-name'), 'Pool safety');
    manage.refuse.save_program = validationFailed({ category: ['Pick a category.'], is_mandatory: ['Say if it is mandatory.'] });
    await fireEvent.press(screen.getByTestId('audit-program-form-save'));
    expect(await screen.findByText('Pick a category.')).toBeTruthy();
    expect(screen.getByText('Say if it is mandatory.')).toBeTruthy();
    expect(manage.programs).toHaveLength(0);
    expect(server.requests('POST /audit/write/save_program')).toHaveLength(1);
  });

  it('schedules a session and edits it from the session screen', async () => {
    const { server, app } = await openManage(<TrainingScreen />, {
      seed: { programs: [rawProgram(1, { name: 'Pool safety' })], sessions: [rawSession(3, { program_id: 1, program_name: 'Pool safety' })] },
    });
    await screen.findByTestId('audit-program-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'Sessions' }));
    await fireEvent.press(await screen.findByTestId('audit-session-3'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/training/session/3');

    await fireEvent.press(screen.getByTestId('audit-training-session-new'));
    await fireEvent.press(await screen.findByTestId('audit-session-form-program'));
    await fireEvent.press(await screen.findByTestId('audit-session-form-programs-option-1'));
    await fireEvent.changeText(screen.getByTestId('audit-session-form-trainer'), 'Test Trainer');
    await fireEvent.changeText(screen.getByTestId('audit-session-form-location'), 'Training room');
    await fireEvent.press(screen.getByTestId('audit-session-form-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_session')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_session')[0].body).toEqual({
      program_id: 1,
      instructor: 'Test Trainer',
      scheduled_date: null,
      location: 'Training room',
      notes: '',
    });
    expect(server.requests('POST /audit/write/save_session')[0].idempotencyKey).toBeTruthy();
  });

  it('marks certifications Valid, Expiring and Expired, and hides an absence', async () => {
    await openManage(<TrainingScreen />, {
      seed: {
        programs: [rawProgram(1, { name: 'Pool safety' })],
        sessions: [rawSession(3, { program_id: 1 })],
        attendance: [
          rawAttendance(11, { session_id: 3, user_id: 7, user_name: 'Test Person 7', certified_until: addCalendarDays(today, -1) }),
          rawAttendance(12, { session_id: 3, user_id: 8, user_name: 'Test Person 8', certified_until: addCalendarDays(today, 10) }),
          rawAttendance(13, { session_id: 3, user_id: 9, user_name: 'Test Person 9', certified_until: addCalendarDays(today, 45) }),
          rawAttendance(14, { session_id: 3, user_id: 4, user_name: 'Test Person 4', certified_until: null, score: null }),
          rawAttendance(15, { session_id: 3, user_id: 5, user_name: 'Test Person 5', status: 'absent', certified_until: addCalendarDays(today, -3) }),
        ],
      },
    });
    await screen.findByTestId('audit-program-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'Certifications' }));
    expect(await screen.findByTestId('audit-cert-11')).toBeTruthy();
    expect(screen.getAllByTestId(/^audit-cert-\d+$/).map((node) => node.props.testID)).toEqual(['audit-cert-11', 'audit-cert-12', 'audit-cert-13', 'audit-cert-14']);
    expect(within(screen.getByTestId('audit-cert-11')).getByText('Expired')).toBeTruthy();
    expect(within(screen.getByTestId('audit-cert-12')).getByText('Expiring')).toBeTruthy();
    expect(within(screen.getByTestId('audit-cert-13')).getByText('Valid')).toBeTruthy();
    expect(within(screen.getByTestId('audit-cert-14')).getByText('Valid')).toBeTruthy();
    expect(screen.queryByTestId('audit-cert-15')).toBeNull();
    expect(screen.queryByTestId('audit-training-program-new')).toBeNull();
  });

  it('saves only the changed rows, one person at a time, and leaves an untouched row alone', async () => {
    const { server } = await openManage(<SessionScreen id={3} />, {
      seed: {
        programs: [rawProgram(1, { name: 'Pool safety' })],
        sessions: [rawSession(3, { program_id: 1, program_name: 'Pool safety' })],
        attendance: [
          rawAttendance(11, { session_id: 3, user_id: 7, user_name: 'Test Person 7', score: 80, certified_until: '2027-01-01' }),
          rawAttendance(12, { session_id: 3, user_id: 8, user_name: 'Test Person 8', score: 50, certified_until: '2027-06-01' }),
        ],
      },
    });
    expect(await screen.findByText('2 of 2 attended')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-attendance-8'));
    await fireEvent.press(screen.getByTestId('audit-attendance-add'));
    await fireEvent.press(await screen.findByTestId('audit-attendance-picker-row-9'));
    await fireEvent.press(screen.getByTestId('audit-attendance-picker-done'));
    expect(await screen.findByTestId('audit-attendance-9')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(server.requests('POST /audit/write/save_attendance')).toHaveLength(2));
    expect(await screen.findByText('Attendance saved')).toBeTruthy();
    const bodies = server.requests('POST /audit/write/save_attendance').map((call) => call.body);
    // Person 7 was not touched, so nothing is sent for that row.
    expect(bodies).toEqual([
      { session_id: 3, user_id: 8, status: 'absent', score: 50, certified_until: '2027-06-01' },
      { session_id: 3, user_id: 9, status: 'attended', score: null, certified_until: null },
    ]);
    expect(server.requests('POST /audit/write/save_attendance').every((call) => call.idempotencyKey)).toBe(true);
  });

  it('sends nothing when no row has changed', async () => {
    const { server } = await openManage(<SessionScreen id={3} />, {
      seed: {
        programs: [rawProgram(1, { name: 'Pool safety' })],
        sessions: [rawSession(3, { program_id: 1, program_name: 'Pool safety' })],
        attendance: [rawAttendance(11, { session_id: 3, user_id: 7, user_name: 'Test Person 7', score: 80, certified_until: '2027-01-01' })],
      },
    });
    expect(await screen.findByText('1 of 1 attended')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-attendance-7'));
    await fireEvent.press(screen.getByTestId('audit-attendance-7'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Nothing has changed, so there is nothing to save.')).toBeTruthy();
    expect(server.requests('POST /audit/write/save_attendance')).toHaveLength(0);
  });

  it('sends a shared score only to attended rows it changes, and refuses a score above 100', async () => {
    const { server } = await openManage(<SessionScreen id={3} />, {
      seed: {
        programs: [rawProgram(1, { name: 'Pool safety' })],
        sessions: [rawSession(3, { program_id: 1, program_name: 'Pool safety' })],
        attendance: [
          rawAttendance(11, { session_id: 3, user_id: 7, user_name: 'Test Person 7', score: 80, certified_until: '2027-01-01' }),
          rawAttendance(12, { session_id: 3, user_id: 8, user_name: 'Test Person 8', score: 90, certified_until: '2027-01-01' }),
          rawAttendance(13, { session_id: 3, user_id: 9, user_name: 'Test Person 9', status: 'absent', score: null, certified_until: null }),
        ],
      },
    });
    expect(await screen.findByText('2 of 3 attended')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('audit-attendance-score'), '1000');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a score from 0 to 100.')).toBeTruthy();
    expect(server.requests('POST /audit/write/save_attendance')).toHaveLength(0);

    await fireEvent.changeText(screen.getByTestId('audit-attendance-score'), '90');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(server.requests('POST /audit/write/save_attendance')).toHaveLength(1));
    expect(screen.queryByText('Enter a score from 0 to 100.')).toBeNull();
    // Person 8 already has 90 and person 9 is absent: only person 7 changes.
    expect(server.requests('POST /audit/write/save_attendance')[0].body).toEqual({ session_id: 3, user_id: 7, status: 'attended', score: 90, certified_until: '2027-01-01' });
  });

  it('keeps the attendance and certification lists off the disk', async () => {
    const { app } = await openManage(<SessionScreen id={3} />, {
      seed: {
        programs: [rawProgram(1, { name: 'Pool safety' })],
        sessions: [rawSession(3, { program_id: 1, program_name: 'Pool safety' })],
        attendance: [rawAttendance(11, { session_id: 3, user_id: 7, user_name: 'Test Person 7' })],
      },
    });
    expect(await screen.findByTestId('audit-attendance-7')).toBeTruthy();
    expect(app.client.getQueryCache().find({ queryKey: auditKeys.training('attendance', { session_id: 3 }) })?.meta).toMatchObject({ persist: false });
    await cleanup();

    const second = await openManage(<TrainingScreen />, {
      seed: { programs: [rawProgram(1, { name: 'Pool safety' })], sessions: [rawSession(3, { program_id: 1 })], attendance: [rawAttendance(11, { session_id: 3, user_id: 7, user_name: 'Test Person 7' })] },
    });
    await screen.findByTestId('audit-program-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'Certifications' }));
    expect(await screen.findByTestId('audit-cert-11')).toBeTruthy();
    expect(second.app.client.getQueryCache().find({ queryKey: auditKeys.training('certifications') })?.meta).toMatchObject({ persist: false });
  });

  it('edits the trainer on the session', async () => {
    const { server } = await openManage(<SessionScreen id={3} />, {
      seed: {
        programs: [rawProgram(1, { name: 'Pool safety' })],
        sessions: [rawSession(3, { program_id: 1, instructor: 'Test Trainer', location: 'Training room', notes: null })],
        attendance: [],
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-session-edit'));
    await fireEvent.changeText(await screen.findByTestId('audit-session-form-trainer'), 'Test Trainer 2');
    await fireEvent.press(screen.getByTestId('audit-session-form-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_session')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_session')[0].body).toEqual({
      id: 3,
      program_id: 1,
      instructor: 'Test Trainer 2',
      scheduled_date: '2026-12-01T09:00',
      location: 'Training room',
      notes: '',
    });
  });

  it('is read-only without audit.training', async () => {
    await openManage(<TrainingScreen />, { caps: VIEWER_CAPS, seed: { programs: [rawProgram(1, { name: 'Pool safety' })] } });
    expect(await screen.findByTestId('audit-program-1')).toBeTruthy();
    expect(screen.queryByTestId('audit-training-program-new')).toBeNull();
    await cleanup();

    await openManage(<SessionScreen id={3} />, {
      caps: VIEWER_CAPS,
      seed: {
        sessions: [rawSession(3, { program_id: 1, program_name: 'Pool safety' })],
        attendance: [rawAttendance(11, { session_id: 3, user_id: 7, user_name: 'Test Person 7' })],
      },
    });
    expect(await screen.findByTestId('audit-attendance-7')).toBeTruthy();
    expect(screen.getByTestId('audit-attendance-7')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByTestId('audit-attendance-add')).toBeNull();
    expect(screen.queryByTestId('audit-session-edit')).toBeNull();
  });
});

describe('notices', () => {
  it('reads schedules again when a schedule notice arrives', async () => {
    const { server, manage, socket } = await openLive(<SchedulesScreen />, { schedules: [rawSchedule(1, { title: 'Morning walk', assigned_to: null })] });
    await screen.findByTestId('audit-schedule-1');
    const before = reads(server, 'get_schedules');
    manage.schedules[0].title = 'Evening walk';
    socket.emit([fakeNotice('audit', 'schedule', 1, 'updated')]);
    expect(await screen.findByText('Evening walk')).toBeTruthy();
    await waitFor(() => expect(reads(server, 'get_schedules')).toBe(before + 1));
  });

  it('reads assets again when an asset notice arrives', async () => {
    const { server, manage, socket } = await openLive(<AssetsScreen />, { assets: [rawAsset(1, { name: 'Pool ladder' })] });
    await screen.findByTestId('audit-asset-1');
    const before = reads(server, 'get_assets');
    manage.assets[0].name = 'Pool pump';
    socket.emit([fakeNotice('audit', 'asset', 1, 'updated')]);
    expect(await screen.findByText('Pool pump')).toBeTruthy();
    await waitFor(() => expect(reads(server, 'get_assets')).toBe(before + 1));
  });

  it('reads programmes again when a training notice arrives', async () => {
    const { server, manage, socket } = await openLive(<TrainingScreen />, { programs: [rawProgram(1, { name: 'Pool safety' })] });
    await screen.findByTestId('audit-program-1');
    const before = reads(server, 'get_programs');
    manage.programs[0].name = 'Kitchen safety';
    socket.emit([fakeNotice('audit', 'training', 1, 'updated')]);
    expect(await screen.findByText('Kitchen safety')).toBeTruthy();
    await waitFor(() => expect(reads(server, 'get_programs')).toBe(before + 1));
  });
});
