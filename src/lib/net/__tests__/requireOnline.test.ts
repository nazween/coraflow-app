import type { toast as uiToast } from '@/ui/overlays/toast';

import { resetNetMonitor, setNetMonitor } from '../monitor';
import { NEEDS_CONNECTION_MESSAGE, requireOnline, type RequireOnlineOptions } from '../requireOnline';
import { createFakeNetMonitor } from '../testing';

beforeEach(() => {
  resetNetMonitor();
});

afterAll(() => {
  resetNetMonitor();
});

describe('requireOnline', () => {
  it('runs the function and says so when the phone is online', () => {
    const net = createFakeNetMonitor(true);
    setNetMonitor(net.monitor);
    const run = jest.fn();
    const toast = jest.fn();

    expect(requireOnline(run, { toast })).toBe(true);

    expect(run).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('shows "Needs a connection" and does not run the function when the phone is offline', () => {
    const net = createFakeNetMonitor(false);
    setNetMonitor(net.monitor);
    const run = jest.fn();
    const toast = jest.fn();

    expect(requireOnline(run, { toast })).toBe(false);

    expect(run).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({ message: 'Needs a connection', tone: 'info' });
    expect(NEEDS_CONNECTION_MESSAGE).toBe('Needs a connection');
  });

  it('asks again on every call, so it follows the phone going offline and coming back', () => {
    const net = createFakeNetMonitor(true);
    setNetMonitor(net.monitor);
    const run = jest.fn();
    const toast = jest.fn();

    expect(requireOnline(run, { toast })).toBe(true);
    net.set(false);
    expect(requireOnline(run, { toast })).toBe(false);
    expect(requireOnline(run, { toast })).toBe(false);
    net.set(true);
    expect(requireOnline(run, { toast })).toBe(true);

    expect(run).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('can be told the connection state instead of asking the monitor', () => {
    setNetMonitor(createFakeNetMonitor(true).monitor);
    const run = jest.fn();
    const toast = jest.fn();

    expect(requireOnline(run, { toast, isOnline: () => false })).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);

    setNetMonitor(createFakeNetMonitor(false).monitor);
    expect(requireOnline(run, { toast, isOnline: () => true })).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('can use another sentence', () => {
    setNetMonitor(createFakeNetMonitor(false).monitor);
    const toast = jest.fn();

    requireOnline(jest.fn(), { toast, message: 'Connect to send this' });

    expect(toast).toHaveBeenCalledWith({ message: 'Connect to send this', tone: 'info' });
  });

  it('starts an async function without waiting for it', async () => {
    setNetMonitor(createFakeNetMonitor(true).monitor);
    let finished = false;
    const run = jest.fn(async () => {
      await Promise.resolve();
      finished = true;
    });

    expect(requireOnline(run, { toast: jest.fn() })).toBe(true);
    expect(finished).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(finished).toBe(true);
  });

  it('lets an error thrown by the function reach the caller', () => {
    setNetMonitor(createFakeNetMonitor(true).monitor);
    expect(() =>
      requireOnline(
        () => {
          throw new Error('boom');
        },
        { toast: jest.fn() },
      ),
    ).toThrow('boom');
  });

  it('accepts the UI kit toast function as its toast option (checked by the compiler)', () => {
    const accepted: RequireOnlineOptions['toast'] = null as unknown as typeof uiToast;
    expect(accepted).toBeNull();
  });
});
