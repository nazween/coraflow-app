/**
 * The Google connection's return handling, without a screen: reading the link, choosing what to say from the link's hint and the
 * server's state, opening the browser, and letting one report through per trip.
 */
import * as WebBrowser from 'expo-web-browser';

import {
  GOOGLE_CONNECT_RETURN,
  RETURN_DEDUP_MS,
  ReturnGate,
  browseToGoogleConnect,
  googleReport,
  googleStatusFromUrl,
  readGoogleStatus,
} from '../googleConnect';

const openAuthSession = WebBrowser.openAuthSessionAsync as jest.Mock;

describe('reading the return link', () => {
  it.each([
    ['connected', 'connected'],
    ['taken', 'taken'],
    ['failed', 'failed'],
    ['expired', 'expired'],
    [' Taken ', 'taken'],
    ['nonsense', null],
    ['', null],
    [undefined, null],
    [42, null],
  ])('status %p reads as %p', (value, expected) => {
    expect(readGoogleStatus(value)).toBe(expected);
  });

  it('takes the first value when the router gives a list', () => {
    expect(readGoogleStatus(['taken', 'failed'])).toBe('taken');
  });

  it.each([
    [`${GOOGLE_CONNECT_RETURN}?social=google&status=connected`, 'connected'],
    [`${GOOGLE_CONNECT_RETURN}/?status=taken&social=google`, 'taken'],
    [`${GOOGLE_CONNECT_RETURN}?social=google&status=expired#fragment`, 'expired'],
    [`${GOOGLE_CONNECT_RETURN}?social=google&status=weird`, null],
    [`${GOOGLE_CONNECT_RETURN}?social=apple&status=connected`, null],
    [`${GOOGLE_CONNECT_RETURN}?status=connected`, null],
    [`${GOOGLE_CONNECT_RETURN}`, null],
    ['coraflow://m/profile/password?social=google&status=connected', null],
    ['coraflow://signin?social=google&status=connected', null],
    ['https://example.test/m/profile/security?social=google&status=connected', null],
    [undefined, null],
  ])('%p gives %p', (url, expected) => {
    expect(googleStatusFromUrl(url)).toBe(expected);
  });
});

describe('what to say', () => {
  it('says "Google connected" whenever the server shows it, whatever the link said', () => {
    for (const status of [null, 'connected', 'taken', 'failed', 'expired'] as const) {
      expect(googleReport({ status, connected: true })).toEqual({ tone: 'success', message: 'Google connected' });
    }
  });

  it('chooses the failure sentence from the hint when the server shows nothing connected', () => {
    expect(googleReport({ status: 'taken', connected: false })?.message).toBe('That Google account is already connected to another staff member.');
    expect(googleReport({ status: 'expired', connected: false })?.message).toBe('That took too long. Try connecting Google again.');
    expect(googleReport({ status: 'failed', connected: false })?.message).toBe("Google couldn't be connected. Try again.");
    // A hint of success that the server does not back up is a failure.
    expect(googleReport({ status: 'connected', connected: false })).toEqual({ tone: 'danger', message: "Google couldn't be connected. Try again." });
  });

  it('says nothing for a closed browser when nothing is connected', () => {
    expect(googleReport({ status: null, connected: false })).toBeNull();
    expect(googleReport({ status: null, connected: null })).toBeNull();
  });

  it('says it could not check when the server could not be read after a link came back', () => {
    expect(googleReport({ status: 'connected', connected: null })).toEqual({
      tone: 'danger',
      message: "We couldn't check your Google connection. Pull down to refresh.",
    });
  });
});

describe('the browser', () => {
  beforeEach(() => {
    openAuthSession.mockReset();
  });

  it('opens the address with the return address of this screen and answers the hint of the link', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: `${GOOGLE_CONNECT_RETURN}?social=google&status=taken` });

    await expect(browseToGoogleConnect('https://portal.example.test/start')).resolves.toEqual({ returned: true, status: 'taken' });
    expect(openAuthSession).toHaveBeenCalledWith('https://portal.example.test/start', 'coraflow://m/profile/security');
  });

  it('answers "returned" with no hint when the link has none', async () => {
    openAuthSession.mockResolvedValue({ type: 'success', url: GOOGLE_CONNECT_RETURN });

    await expect(browseToGoogleConnect('https://portal.example.test/start')).resolves.toEqual({ returned: true, status: null });
  });

  it.each(['cancel', 'dismiss', 'locked'])('answers "closed" when the browser reports %s', async (type) => {
    openAuthSession.mockResolvedValue({ type });

    await expect(browseToGoogleConnect('https://portal.example.test/start')).resolves.toEqual({ returned: false });
  });

  it('answers "closed", and does not throw, when the browser cannot open', async () => {
    openAuthSession.mockRejectedValue(new Error('no browser'));

    await expect(browseToGoogleConnect('https://portal.example.test/start')).resolves.toEqual({ returned: false });
  });
});

describe('ReturnGate', () => {
  /** A clock the test moves by hand. */
  function clockAt(start: number) {
    const clock = { now: start };
    return { clock, read: () => clock.now };
  }

  /** A report that waits until the test lets it finish, and answers `told`. */
  function heldReport(told: boolean) {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const hints: (string | null)[] = [];
    const report = jest.fn(async (hint: () => string | null) => {
      await held;
      hints.push(hint());
      return told;
    });
    return { report, release, hints };
  }

  it('lets the first report through, and drops a second within the window', async () => {
    const { clock, read } = clockAt(1_000);
    const gate = new ReturnGate(read);
    const report = jest.fn(async () => true);

    await gate.run('connected', report);
    clock.now = 1_000 + RETURN_DEDUP_MS - 1;
    await gate.run('connected', report);
    expect(report).toHaveBeenCalledTimes(1);

    clock.now = 1_000 + RETURN_DEDUP_MS;
    await gate.run('connected', report);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('does not close for a trip that reported nothing', async () => {
    const gate = new ReturnGate(clockAt(1_000).read);
    const report = jest.fn(async () => false);

    await gate.run(null, report);
    await gate.run('taken', report);

    expect(report).toHaveBeenCalledTimes(2);
  });

  it('makes two returns that arrive together one report, using the hint of the second when the first had none', async () => {
    const gate = new ReturnGate(clockAt(1_000).read);
    const { report, release, hints } = heldReport(true);

    const first = gate.run(null, report);
    const second = gate.run('taken', report);
    release();
    await Promise.all([first, second]);

    expect(report).toHaveBeenCalledTimes(1);
    expect(hints).toEqual(['taken']);
  });

  it('keeps the hint of the first return when both have one', async () => {
    const gate = new ReturnGate(clockAt(1_000).read);
    const { report, release, hints } = heldReport(true);

    const first = gate.run('expired', report);
    const second = gate.run('failed', report);
    release();
    await Promise.all([first, second]);

    expect(hints).toEqual(['expired']);
  });

  it('opens again after a report that failed, and passes the failure to every caller of that trip', async () => {
    const gate = new ReturnGate(clockAt(1_000).read);
    const broken = jest.fn(async () => {
      throw new Error('read failed');
    });

    await expect(Promise.all([gate.run(null, broken), gate.run('taken', broken)])).rejects.toThrow('read failed');
    expect(broken).toHaveBeenCalledTimes(1);

    const report = jest.fn(async () => true);
    await gate.run('taken', report);
    expect(report).toHaveBeenCalledTimes(1);
  });
});
