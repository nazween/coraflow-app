import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { ApiError, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { FileError, downloadAndShare } from '@/lib/files';
import { resetNetMonitor, setNetMonitor } from '@/lib/net';
import { createFakeNetMonitor } from '@/lib/net/testing';
import { SCHEMES, flat } from '@/ui/primitives/testing';
import { renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';

import { EXPORT_FAILED_MESSAGE, EXPORT_NO_SHARE_MESSAGE, ExportButton, exportFailure, exportUrl } from '../ExportButton';

jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  downloadAndShare: jest.fn(),
}));
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;

const PROPS = {
  label: 'Share as PDF',
  path: '/attendance-sheets/12/export',
  query: { format: 'pdf' },
  fileName: 'Attendance sheet.pdf',
  mime: 'application/pdf',
} as const;

beforeEach(() => {
  resetNetMonitor();
  download.mockReset();
  download.mockResolvedValue({ shared: true, fileName: 'Attendance sheet.pdf' });
  configureApi({ getToken: () => 'test-token-1' });
});
afterEach(async () => {
  resetNetMonitor();
  resetApiConfig();
  await act(async () => {
    resetAllOverlays();
  });
});

const button = () => screen.getByRole('button', { name: 'Share as PDF' });

describe('exportUrl', () => {
  it('adds the query the way the API client writes one', () => {
    expect(exportUrl('/attendance-sheets/12/export', { format: 'pdf' })).toBe('/attendance-sheets/12/export?format=pdf');
    expect(exportUrl('/hr/export', { format: 'xlsx', department: 'Front Office', closed: true, ids: [1, 2], skip: undefined })).toBe(
      '/hr/export?format=xlsx&department=Front%20Office&closed=1&ids[]=1&ids[]=2',
    );
  });

  it('roots a path and leaves a path without a query alone', () => {
    expect(exportUrl('fsms/export')).toBe('/fsms/export');
    expect(exportUrl('/fsms/export', {})).toBe('/fsms/export');
    expect(exportUrl('/fsms/export?outlet_id=3', { month: '2026-11' })).toBe('/fsms/export?outlet_id=3&month=2026-11');
  });
});

describe('exportFailure', () => {
  it('uses the server\'s own sentence', () => {
    expect(exportFailure(new FileError({ status: 422, code: 'validation_failed', message: 'One PDF can hold up to 40 sheets.' }))).toBe(
      'One PDF can hold up to 40 sheets.',
    );
    expect(exportFailure(new ApiError({ status: 403, code: 'forbidden', message: "You can't export this." }))).toBe("You can't export this.");
  });

  it('has a plain sentence for an error with none, and says nothing for a cancel', () => {
    expect(exportFailure(new Error(''))).toBe(EXPORT_FAILED_MESSAGE);
    expect(exportFailure('boom')).toBe(EXPORT_FAILED_MESSAGE);
    expect(exportFailure(new FileError({ status: 0, code: 'aborted', message: 'The download was cancelled.' }))).toBeNull();
  });
});

describe.each(SCHEMES)('ExportButton in %s', (scheme, colors) => {
  it('is a labelled button of at least 44 pt, with the share icon', async () => {
    await renderWithHosts(<ExportButton {...PROPS} />, { scheme });
    expect(flat(button().props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(button().props.accessibilityRole).toBe('button');
    expect(screen.getAllByTestId('icon-share', { includeHiddenElements: true })).toHaveLength(1);
  });

  it('can be the primary action: coral with black ink', async () => {
    await renderWithHosts(<ExportButton {...PROPS} tone="primary" size="md" />, { scheme });
    expect(flat(button().props.style).backgroundColor).toBe(colors.coral);
  });
});

describe('ExportButton downloading', () => {
  it('downloads path and query with the person\'s own token, and names the file and its type', async () => {
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const options = download.mock.calls[0][0];
    expect(options.url).toBe('/attendance-sheets/12/export?format=pdf');
    expect(options.fileName).toBe('Attendance sheet.pdf');
    expect(options.mime).toBe('application/pdf');
    expect(options.title).toBe('Share as PDF');
    // The bearer comes from the API client's own accessor, read at the moment of the download.
    await expect(Promise.resolve(options.getToken())).resolves.toBe('test-token-1');
  });

  it('plays the success haptic and tells the screen once the share sheet has been shown', async () => {
    const onShared = jest.fn();
    await renderWithHosts(<ExportButton {...PROPS} onShared={onShared} />);
    await fireEvent.press(button());
    await waitFor(() => expect(onShared).toHaveBeenCalledTimes(1));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success);
  });

  it('shows a spinner and "Preparing..." while it works, and ignores a second press until it is done', async () => {
    let finish: (value: { shared: boolean; fileName: string }) => void = () => {};
    download.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());

    const busy = await screen.findByRole('button', { name: /Preparing/ });
    expect(busy.props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(busy);
    await fireEvent.press(busy);
    expect(download).toHaveBeenCalledTimes(1);

    await act(async () => finish({ shared: true, fileName: 'x.pdf' }));
    expect(await screen.findByRole('button', { name: 'Share as PDF' })).toBeTruthy();
    expect(screen.queryByText('Preparing...')).toBeNull();
  });

  it('fills a progress bar when the server says how large the file is', async () => {
    let report: (progress: { bytesWritten: number; totalBytes: number; fraction: number | null }) => void = () => {};
    let finish: (value: { shared: boolean; fileName: string }) => void = () => {};
    download.mockImplementationOnce((options) => {
      report = options.onProgress as typeof report;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());
    await screen.findByText('Preparing...');
    // Size not known yet: no bar, only the spinner.
    expect(screen.queryByTestId('export-button-progress')).toBeNull();

    await act(async () => report({ bytesWritten: 25, totalBytes: 100, fraction: 0.25 }));
    const bar = screen.getByTestId('export-button-progress');
    expect(bar.props.accessibilityValue).toMatchObject({ now: 25, text: '25 percent' });

    await act(async () => report({ bytesWritten: 0, totalBytes: -1, fraction: null }));
    expect(screen.queryByTestId('export-button-progress')).toBeNull();

    await act(async () => finish({ shared: true, fileName: 'x.pdf' }));
    await waitFor(() => expect(screen.queryByText('Preparing...')).toBeNull());
  });

  it('can be pressed again after it finished', async () => {
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Preparing...')).toBeNull());
    await fireEvent.press(button());
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
  });

  it('says so in a toast when the phone has no share sheet', async () => {
    download.mockResolvedValueOnce({ shared: false, fileName: 'x.pdf' });
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());
    expect(await screen.findByText(EXPORT_NO_SHARE_MESSAGE)).toBeTruthy();
    expect(Haptics.notificationAsync).not.toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success);
  });
});

describe('ExportButton failing', () => {
  it('shows the server\'s own message in a toast, and an error haptic', async () => {
    download.mockRejectedValueOnce(
      new FileError({ status: 422, code: 'validation_failed', message: 'One PDF can hold up to 40 sheets. Pick a department, or use Excel.' }),
    );
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());

    expect(await screen.findByText('One PDF can hold up to 40 sheets. Pick a department, or use Excel.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    // The button is back, ready for another try; it did not retry by itself.
    expect(await screen.findByRole('button', { name: 'Share as PDF' })).toBeTruthy();
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('shows a plain sentence when the error says nothing', async () => {
    download.mockRejectedValueOnce(new Error(''));
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());
    expect(await screen.findByText(EXPORT_FAILED_MESSAGE)).toBeTruthy();
  });

  it('shows nothing when the download was cancelled by a sign-out', async () => {
    download.mockRejectedValueOnce(new FileError({ status: 0, code: 'aborted', message: 'The download was cancelled.' }));
    await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());
    await waitFor(() => expect(screen.queryByText('Preparing...')).toBeNull());
    expect(screen.queryByText('The download was cancelled.')).toBeNull();
  });

  it('survives the screen going away while the download runs', async () => {
    let finish: (value: { shared: boolean; fileName: string }) => void = () => {};
    download.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());
    await screen.findByText('Preparing...');
    await view.unmount();
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => finish({ shared: true, fileName: 'x.pdf' }));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('cancels the download when the button leaves the screen, so no share sheet or toast follows the person', async () => {
    let signal: AbortSignal | undefined;
    download.mockImplementationOnce(
      (options) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.signal?.addEventListener('abort', () =>
            reject(new FileError({ status: 0, code: 'aborted', message: 'The download was cancelled.' })),
          );
        }),
    );
    const view = await renderWithHosts(<ExportButton {...PROPS} />);
    await fireEvent.press(button());
    await screen.findByText('Preparing...');
    expect(signal?.aborted).toBe(false);
    await view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => {});
    expect(screen.queryByText('The download was cancelled.')).toBeNull();
  });
});

describe('ExportButton offline and disabled', () => {
  it('is dimmed while the phone is offline, says why, and does not download', async () => {
    const net = createFakeNetMonitor(false);
    setNetMonitor(net.monitor);
    await renderWithHosts(<ExportButton {...PROPS} />);

    expect(button().props.accessibilityState).toMatchObject({ disabled: true });
    expect(button().props.accessibilityHint).toBe('Needs a connection');
    await fireEvent.press(button());
    expect(download).not.toHaveBeenCalled();

    await act(async () => net.set(true));
    expect(button().props.accessibilityState).toMatchObject({ disabled: false });
    expect(button().props.accessibilityHint).toBeUndefined();
    await fireEvent.press(button());
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });

  it('shows the "Needs a connection" toast when the connection went just before the press', async () => {
    // The screen still thinks it is online (no re-render yet), but the monitor already knows better.
    const net = createFakeNetMonitor(true);
    setNetMonitor(net.monitor);
    await renderWithHosts(<ExportButton {...PROPS} />);
    const monitor = { ...net.monitor, isOnline: () => false };
    // Replace what the press asks, without telling the component's subscription.
    setNetMonitor({ ...monitor, subscribe: net.monitor.subscribe });
    await fireEvent.press(button());
    expect(download).not.toHaveBeenCalled();
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
  });

  it('is dimmed when the screen says so, and does not download', async () => {
    await renderWithHosts(<ExportButton {...PROPS} disabled />);
    expect(button().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button());
    expect(download).not.toHaveBeenCalled();
  });
});
