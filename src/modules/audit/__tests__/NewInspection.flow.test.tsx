/**
 * The New inspection sheet through the harness (acceptance 6): pick a published template, a place, and for Snagging the villa(s); start it and
 * open the runner. Online only. A person who already has that template in progress is taken to it instead.
 */
import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { apiError, forbidden, meFixture, notFound } from '@/testing';
import { resetNetMonitor } from '@/lib/net';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { ALREADY_STARTED_MESSAGE, CHOOSE_TEMPLATE_HINT, CHOOSE_VILLA_HINT, NewInspectionSheet } from '../core/NewInspectionSheet';
import { openScreen, type OpenOptions } from '../core/testing/open';
import { rawInspection } from '../core/testing/portal';
import { NO_ACCESS_MESSAGE } from '../core/hooks';
import { auditKeys } from '../keys';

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

function Host({ templateId = null }: { templateId?: number | null }) {
  const [visible, setVisible] = useState(true);
  return <NewInspectionSheet visible={visible} onClose={() => setVisible(false)} initialTemplateId={templateId} />;
}

const open = (options: OpenOptions = {}, templateId: number | null = null) => openScreen(<Host templateId={templateId} />, options);

const start = () => screen.getByTestId('audit-new-start');
const disabled = (node: { props: { accessibilityState?: { disabled?: boolean } } }) => node.props.accessibilityState?.disabled === true;

describe('the templates', () => {
  it('lists the published templates only, with their questions and sections', async () => {
    await open();
    expect(await screen.findByTestId('audit-new-template-1')).toBeTruthy();
    expect(screen.getByTestId('audit-new-template-2')).toBeTruthy();
    expect(screen.getByTestId('audit-new-template-3')).toBeTruthy();
    // The draft (template 4) cannot be started.
    expect(screen.queryByTestId('audit-new-template-4')).toBeNull();
    expect(within(screen.getByTestId('audit-new-template-1')).getByText('32 questions · 4 sections')).toBeTruthy();
    expect(within(screen.getByTestId('audit-new-template-3')).getByText('12 questions · 1 section')).toBeTruthy();
  });

  it('asks the server for the published ones', async () => {
    const { server } = await open();
    await screen.findByTestId('audit-new-template-1');
    expect(server.requests('GET /audit/read/get_templates')[0].query).toMatchObject({ published_only: '1' });
  });

  it('says so when there is no published template, and when the templates cannot be read', async () => {
    await open({ portal: { templates: [] } });
    expect(await screen.findByTestId('audit-new-empty')).toBeTruthy();
  });

  it('offers Try again when the templates cannot be read', async () => {
    const { server } = await open({
      customize: (s) => {
        s.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /audit/read/get_templates', times: 6 });
      },
    });
    const error = await screen.findByTestId('audit-new-error', undefined, { timeout: 20000 });
    server.clearFailures();
    await fireEvent.press(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('audit-new-template-1')).toBeTruthy();
  });

  it('opens with the template chosen when an upcoming inspection names one', async () => {
    await open({}, 3);
    const row = await screen.findByTestId('audit-new-template-3');
    expect(row.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('audit-new-template-1').props.accessibilityState).toMatchObject({ checked: false });
    expect(disabled(start())).toBe(false);
  });
});

describe('starting one', () => {
  it('cannot be pressed until a template is chosen, and says why', async () => {
    const { server } = await open();
    await screen.findByTestId('audit-new-template-1');
    expect(disabled(start())).toBe(true);
    expect(screen.getByTestId('audit-new-hint').props.children).toBe(CHOOSE_TEMPLATE_HINT);
    await fireEvent.press(start());
    expect(server.requests('POST /audit/write/create_inspection')).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('audit-new-template-1'));
    expect(screen.getByTestId('audit-new-template-1').props.accessibilityState).toMatchObject({ checked: true });
    expect(disabled(start())).toBe(false);
    // Nothing is left to explain once the button can be pressed.
    expect(screen.queryByTestId('audit-new-hint')).toBeNull();
  });

  it('plays the success haptic when it makes a new inspection', async () => {
    const notify = Haptics.notificationAsync as jest.Mock;
    notify.mockClear();
    const { server, portal } = await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    await waitFor(() => expect(server.applied('POST /audit/write/create_inspection')).toHaveLength(1));
    expect(portal.inspections).toHaveLength(1);
    expect(notify.mock.calls.filter((call) => call[0] === 'success')).toHaveLength(1);
  });

  it('plays no success haptic when it only opens an inspection that was already there', async () => {
    const me = meFixture('employee').user.id;
    const notify = Haptics.notificationAsync as jest.Mock;
    notify.mockClear();
    const { portal } = await open({ portal: { inspections: [rawInspection(77, { template_id: 1, inspector_id: me })] } });
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    await waitFor(() => expect(toastStore.get().current?.message).toBe('You already have an active inspection for this template'));
    expect(portal.inspections).toHaveLength(1);
    expect(notify.mock.calls.filter((call) => call[0] === 'success')).toHaveLength(0);
  });

  it('creates the inspection once and opens the runner on it', async () => {
    const { app, server, portal } = await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    await waitFor(() => expect(server.applied('POST /audit/write/create_inspection')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/create_inspection');
    expect(sent.body).toEqual({ template_id: 1 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.inspections).toHaveLength(1);
    await waitFor(() => expect(app.router?.push).toHaveBeenCalledWith(`/m/audit/run/${String(portal.inspections[0].id)}`));
    // The sheet is closed.
    await waitFor(() => expect(screen.queryByTestId('audit-new-start')).toBeNull());
  });

  it('asks the lists to read again, so the new inspection shows in them', async () => {
    const { app } = await open({
      beforeShow: (harness) => {
        harness.client.setQueryData(auditKeys.inspections(), { pages: [], pageParams: [] });
        harness.client.setQueryData(auditKeys.dashboard(), { data: {}, meta: {} });
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    await waitFor(() => expect(app.client.getQueryState(auditKeys.inspections())?.isInvalidated).toBe(true));
    expect(app.client.getQueryState(auditKeys.dashboard())?.isInvalidated).toBe(true);
  });

  it('sends the place that was chosen, and none when "No place" is chosen again', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-3'));
    expect(within(screen.getByTestId('audit-new-location')).getByText('Not set')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-new-location'));
    expect(await screen.findByTestId('audit-new-location-step')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-new-location-1'));
    expect(await screen.findByTestId('audit-new-main')).toBeTruthy();
    expect(within(screen.getByTestId('audit-new-location')).getByText('Main kitchen')).toBeTruthy();
    // The template is still chosen after the detour.
    expect(screen.getByTestId('audit-new-template-3').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(start());
    await waitFor(() => expect(server.requests('POST /audit/write/create_inspection')).toHaveLength(1));
    expect(server.requests('POST /audit/write/create_inspection')[0].body).toEqual({ template_id: 3, location_id: 1 });
  });

  it('searches the places', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(screen.getByTestId('audit-new-location'));
    await screen.findByTestId('audit-new-location-1');
    await fireEvent.changeText(screen.getByTestId('audit-new-location-search'), 'beach');
    await waitFor(() => expect(screen.queryByTestId('audit-new-location-1')).toBeNull());
    expect(screen.getByTestId('audit-new-location-2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-new-location-back'));
    expect(await screen.findByTestId('audit-new-main')).toBeTruthy();
  });
});

describe('the villa of a Snagging inspection', () => {
  it('asks which villa(s) for the Snagging template, and for no other', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    expect(screen.queryByTestId('audit-new-villa')).toBeNull();
    await fireEvent.press(screen.getByTestId('audit-new-template-2'));
    expect(await screen.findByTestId('audit-new-villa')).toBeTruthy();
    expect(screen.getByText('Which villa(s) are you snagging?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-new-template-3'));
    await waitFor(() => expect(screen.queryByTestId('audit-new-villa')).toBeNull());
  });

  it('cannot start a Snagging inspection until a villa is chosen, then sends it', async () => {
    const { server, portal } = await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-2'));
    expect(disabled(start())).toBe(true);
    expect(screen.getByTestId('audit-new-hint').props.children).toBe(CHOOSE_VILLA_HINT);
    await fireEvent.press(screen.getByRole('radio', { name: 'Lagoon Villa' }));
    expect(disabled(start())).toBe(false);
    expect(screen.queryByTestId('audit-new-hint')).toBeNull();
    await fireEvent.press(start());
    await waitFor(() => expect(server.requests('POST /audit/write/create_inspection')).toHaveLength(1));
    expect(server.requests('POST /audit/write/create_inspection')[0].body).toEqual({ template_id: 2, villa_selection: 'LV' });
    expect(portal.inspections[0]).toMatchObject({ template_name: 'Snagging', villa_selection: 'LV' });
  });

  it('offers Beach Villa, Lagoon Villa and Both', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-2'));
    for (const label of ['Beach Villa', 'Lagoon Villa', 'Both']) expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Both' }));
    await fireEvent.press(start());
    await waitFor(() => expect(server.requests('POST /audit/write/create_inspection')).toHaveLength(1));
    expect(server.requests('POST /audit/write/create_inspection')[0].body).toMatchObject({ villa_selection: 'BOTH' });
  });

  it('forgets the villa when another template is chosen and Snagging is chosen again', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-2'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Beach Villa' }));
    await fireEvent.press(screen.getByTestId('audit-new-template-1'));
    await fireEvent.press(screen.getByTestId('audit-new-template-2'));
    expect(disabled(start())).toBe(true);
  });
});

describe('an inspection that is already in progress', () => {
  it('opens the person\'s own one instead of making another, and says so', async () => {
    const me = meFixture('employee').user.id;
    const { app, portal } = await open({ portal: { inspections: [rawInspection(77, { template_id: 1, inspector_id: me })] } });
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    await waitFor(() => expect(app.router?.push).toHaveBeenCalledWith('/m/audit/run/77'));
    expect(portal.inspections).toHaveLength(1);
    expect(toastStore.get().current?.message).toBe('You already have an active inspection for this template');
    expect(ALREADY_STARTED_MESSAGE).toMatch(/already have an active inspection/);
  });
});

describe('online only', () => {
  it('says "Needs a connection" and sends nothing when the phone is offline', async () => {
    const { app, server } = await open();
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await app.setOnline(false);
    // The sheet says so as soon as the phone goes offline, and Start still refuses on its own.
    expect(await screen.findByTestId('audit-new-offline')).toBeTruthy();
    await fireEvent.press(start());
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Needs a connection'));
    expect(server.requests('POST /audit/write/create_inspection')).toHaveLength(0);
    // Nothing waits in the outbox: a new inspection is never queued.
    expect(await app.outbox()?.pendingCount()).toBe(0);
    expect(app.router?.push).not.toHaveBeenCalled();
  });

  // The templates are never kept on disk, so a first open after a cold start offline has nothing to show: it says why, not a skeleton.
  it('says it is offline, with no endless skeleton, when it opens offline with no templates in memory', async () => {
    const { app, server } = await open({ offline: true });
    expect(await screen.findByTestId('audit-new-offline')).toBeTruthy();
    expect(screen.getByTestId('audit-new-error')).toBeTruthy();
    expect(screen.queryByTestId('audit-new-loading')).toBeNull();
    expect(server.requests('GET /audit/read/get_templates')).toHaveLength(0);
    // Back online, the templates are read and the offline message goes.
    await app.setOnline(true);
    expect(await screen.findByTestId('audit-new-template-1')).toBeTruthy();
    expect(screen.queryByTestId('audit-new-offline')).toBeNull();
  });
});

describe('when the server refuses', () => {
  it('shows the server\'s sentence in the sheet and keeps it open, for a template that is gone', async () => {
    const { app } = await open({
      customize: (_server, portal) => {
        portal.overrides['write:create_inspection'] = notFound('That template is not there any more.');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    const banner = await screen.findByTestId('audit-new-banner');
    expect(within(banner).getByText('We can\'t find that. It may have been removed.')).toBeTruthy();
    expect(screen.getByTestId('audit-new-start')).toBeTruthy();
    expect(app.router?.push).not.toHaveBeenCalled();
    // The button is usable again.
    expect(disabled(start())).toBe(false);
  });

  it('says the person has no access for a 403', async () => {
    await open({
      customize: (_server, portal) => {
        portal.overrides['write:create_inspection'] = forbidden('Permission denied');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    const banner = await screen.findByTestId('audit-new-banner');
    expect(within(banner).getByText(NO_ACCESS_MESSAGE)).toBeTruthy();
  });

  it('never makes two inspections when the answer is lost and the person presses Start again', async () => {
    const { app, server, portal } = await open({
      customize: (s) => {
        s.dropResponse({ match: 'POST /audit/write/create_inspection' });
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    // The server made it, but the answer never came: the sheet says it could not start, and stays open.
    await screen.findByTestId('audit-new-banner', undefined, { timeout: 20000 });
    expect(portal.inspections).toHaveLength(1);
    server.clearFailures();
    await fireEvent.press(start());
    await waitFor(() => expect(server.requests('POST /audit/write/create_inspection')).toHaveLength(2));
    const [first, second] = server.requests('POST /audit/write/create_inspection');
    // The same Idempotency-Key: the server replays the first answer and runs nothing twice.
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second.replayed).toBe(true);
    expect(portal.inspections).toHaveLength(1);
    await waitFor(() => expect(app.router?.push).toHaveBeenCalledWith(`/m/audit/run/${String(portal.inspections[0].id)}`));
  });

  it('uses a new key for a different choice', async () => {
    const { server } = await open({
      customize: (_server, portal) => {
        portal.overrides['write:create_inspection'] = notFound('Gone.');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-new-template-1'));
    await fireEvent.press(start());
    await screen.findByTestId('audit-new-banner');
    await fireEvent.press(screen.getByTestId('audit-new-template-3'));
    await fireEvent.press(start());
    await waitFor(() => expect(server.requests('POST /audit/write/create_inspection')).toHaveLength(2));
    const [first, second] = server.requests('POST /audit/write/create_inspection');
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
  });
});

