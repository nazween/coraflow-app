/**
 * useWifi() and what the module exports for the Home WiFi sheet (task A-APP-11): the code is read, kept and wiped by this module's
 * rules, the hook does not poll unless it is asked to, and the barrel names what the sheet needs.
 */
import { act, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Text, View } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { secure } from '@/lib/storage';
import { createFakeServer, renderWithApp, staffIdOf } from '@/testing';

import * as barrel from '..';
import manifest from '../module';
import { installWifiRoutes } from '../testing/portal';
import { useWifi } from '../useWifi';

jest.mock('../copy', () => ({ copyText: jest.fn() }));

beforeEach(() => resetNetMonitor());

/** What Home's sheet does: read the state, and draw only what it is given. */
function Probe() {
  const { state, codeView, saved, query } = useWifi();
  return (
    <View>
      <Text testID="status">{state ? state.status : query.isError ? 'error' : 'loading'}</Text>
      <Text testID="source">{codeView ? codeView.source : 'none'}</Text>
      <Text testID="parts">{codeView ? codeView.parts.join('|') : ''}</Text>
      <Text testID="saved">{saved === undefined ? 'unknown' : saved === null ? 'none' : 'some'}</Text>
    </View>
  );
}

async function openProbe(options: { portal?: Parameters<typeof installWifiRoutes>[1]; shared?: boolean } = {}) {
  const server = createFakeServer();
  const portal = installWifiRoutes(server, options.portal);
  const app = await renderWithApp(<Probe />, { session: 'employee', caps: ['wifi.access'], server, manifests: [manifest], shared: options.shared });
  return { app, server, portal };
}

describe('useWifi', () => {
  it('reads the state and gives the code to draw, from the server', async () => {
    const { server } = await openProbe();

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('active'));
    expect(screen.getByTestId('source').props.children).toBe('live');
    expect(screen.getByTestId('parts').props.children).toBe('coral|moon|47');
    expect(server.requests('GET /wifi')).toHaveLength(1);
  });

  it('gives no code for a person without one, and does not invent one from the copy it removed', async () => {
    await secure.set(`wifi.code.${staffIdOf('employee')}`, JSON.stringify({ v: 1, code: 'reefshell61', parts: ['reef', 'shell', '61'], rotatedAt: null, savedAt: 1 }));
    await openProbe({ portal: { status: 'none', code: null, devices: [] } });

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('none'));
    expect(screen.getByTestId('source').props.children).toBe('none');
    await waitFor(() => expect(screen.getByTestId('saved').props.children).toBe('none'));
  });

  it('keeps the copy for the offline screen by itself, on a personal phone', async () => {
    await openProbe();

    await waitFor(async () => expect(await secure.get(`wifi.code.${staffIdOf('employee')}`)).toContain('coralmoon47'));
    await waitFor(() => expect(screen.getByTestId('saved').props.children).toBe('some'));
  });

  it('keeps nothing on a shared phone', async () => {
    await openProbe({ shared: true });

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('active'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(await secure.get(`wifi.code.${staffIdOf('employee')}`)).toBeNull();
    expect(screen.getByTestId('saved').props.children).toBe('none');
  });

  it('does not ask again by itself: only the screen asks for polling', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'], advanceTimers: true });
    try {
      const { server } = await openProbe();
      await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('active'));

      await act(async () => {
        await jest.advanceTimersByTimeAsync(3 * 60_000);
      });

      expect(server.requests('GET /wifi')).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('has the query under ["wifi", "detail"], off the disk', async () => {
    const { app } = await openProbe();
    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('active'));

    const query = app.client.getQueryCache().find({ queryKey: barrel.wifiDetailKey() });
    expect(barrel.wifiDetailKey()).toEqual(['wifi', 'detail']);
    expect(query?.meta).toEqual({ persist: false });
  });
});

describe('what the module exports for Home', () => {
  it('names the hook, the keys, the one constant for "starts hidden", the dots and the spoken label', () => {
    expect(barrel.useWifi).toBe(useWifi);
    expect(barrel.WIFI_CODE_STARTS_HIDDEN).toBe(true);
    expect(barrel.MASKED_CODE).toBe('•'.repeat(10));
    expect(barrel.wifiKeys.module).toBe('wifi');
    expect(barrel.wifiKeys.custom('detail')).toEqual(['wifi', 'detail']);
    expect(barrel.wifiRequestsKey()).toEqual(['wifi', 'requests']);
    expect(barrel.spokenCode(['coral', 'moon', '47'])).toBe('Your WiFi code: coral moon 4 7, typed as one word');
    expect(typeof barrel.copyText).toBe('function');
  });
});
