import { parseAppSettings, type AppSettings } from '@/lib/auth';

import { SETTINGS_TTL_MS, getSettings, getSettingsState, refreshSettings, resetSettingsForTests } from '../useSettings';

const settings = (over: Record<string, unknown> = {}): AppSettings =>
  parseAppSettings({ min_supported: { ios: '3.0.0', android: '3.0.0' }, mode: 'native', ...over }) as AppSettings;

beforeEach(() => resetSettingsForTests());

describe('the settings cache', () => {
  it('reads once and reuses the answer for 5 minutes', async () => {
    const fetcher = jest.fn(async () => settings());
    let now = 1_000;
    await refreshSettings({ fetcher, now: () => now });
    now += SETTINGS_TTL_MS - 1;
    await refreshSettings({ fetcher, now: () => now });
    expect(fetcher).toHaveBeenCalledTimes(1);

    now += 2;
    await refreshSettings({ fetcher, now: () => now });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('reads again at once when forced', async () => {
    const fetcher = jest.fn(async () => settings());
    await refreshSettings({ fetcher });
    await refreshSettings({ fetcher, force: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('shares one read between calls made together', async () => {
    let release: (value: AppSettings) => void = () => undefined;
    const fetcher = jest.fn(() => new Promise<AppSettings>((resolve) => (release = resolve)));
    const first = refreshSettings({ fetcher });
    const second = refreshSettings({ fetcher });
    release(settings({ mode: 'web' }));
    expect(await first).toBe(await second);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(getSettings()?.mode).toBe('web');
  });

  it('keeps what was known when a read fails, and still counts as settled', async () => {
    await refreshSettings({ fetcher: async () => settings({ mode: 'web' }) });
    const failing = jest.fn(async () => {
      throw new Error('offline');
    });
    const answer = await refreshSettings({ fetcher: failing, force: true });
    expect(answer?.mode).toBe('web');
    expect(getSettingsState()).toMatchObject({ status: 'ready', settled: true });
  });

  it('with nothing known, a failed read is "failed" but settled (the shell runs on defaults)', async () => {
    const answer = await refreshSettings({
      fetcher: async () => {
        throw new Error('offline');
      },
    });
    expect(answer).toBeNull();
    expect(getSettingsState()).toMatchObject({ settings: null, status: 'failed', settled: true });
  });

  it('is not settled before the first read ends', () => {
    expect(getSettingsState().settled).toBe(false);
  });
});
