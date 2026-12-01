/**
 * The state machine of the WhatsApp card as a table: for each state, what each event does, and what the card then draws.
 * No React here; the card's own tests (WhatsAppCard.test.tsx and the screen flow) draw the same states.
 */
import {
  MESSAGES,
  PILLS,
  QR_LIFETIME_MS,
  QR_POLL_MS,
  RATE_LIMIT_NOTICE,
  canPair,
  initialWaState,
  kindOfStatus,
  statusIsConnected,
  waControls,
  waMessage,
  waPill,
  waReducer,
  type WaEvent,
  type WaKind,
  type WaState,
} from '../waState';

const QR = 'data:image/png;base64,AAAAAAAAAAAAAAAAAAAA';

const status = (state: string, overrides: Partial<{ enabled: boolean; connected: boolean }> = {}) => ({
  enabled: true,
  connected: false,
  state,
  ...overrides,
});

/** A state with a code on screen, `ago` ms old at time `now`. */
function withCode(partial: Partial<WaState> = {}): WaState {
  return { ...initialWaState, kind: 'waiting', qr: QR, panelOpen: true, qrAt: 1_000, ...partial };
}

function run(start: WaState, ...events: WaEvent[]): WaState {
  return events.reduce(waReducer, start);
}

const at = (kind: WaKind): WaState => ({ ...initialWaState, kind });

describe('timings', () => {
  it('asks every 5 seconds and lets a code live for 60', () => {
    expect(QR_POLL_MS).toBe(5_000);
    expect(QR_LIFETIME_MS).toBe(60_000);
  });
});

describe('kindOfStatus: what the server said', () => {
  it.each([
    [status('open', { connected: true }), 'connected'],
    [status('open'), 'connected'],
    [status('close', { connected: true }), 'connected'],
    [status('close'), 'disconnected'],
    [status('connecting'), 'disconnected'],
    [status('something-new'), 'disconnected'],
    [status('offline'), 'offline'],
    [status('unknown'), 'notChecked'],
    [status('disabled', { enabled: false }), 'off'],
    [status('close', { enabled: false }), 'off'],
  ] as const)('%j is %s', (answer, kind) => {
    expect(kindOfStatus(answer)).toBe(kind);
  });

  it('knows when a test message may go out', () => {
    expect(statusIsConnected(status('open', { connected: true }))).toBe(true);
    expect(statusIsConnected(status('close'))).toBe(false);
    expect(statusIsConnected(undefined)).toBe(false);
  });
});

describe('the card starts in Checking', () => {
  it('has no code and nothing to go back to', () => {
    expect(initialWaState).toEqual({
      kind: 'checking',
      qr: null,
      panelOpen: false,
      qrAt: null,
      expired: false,
      before: null,
      notice: null,
    });
  });
});

describe('answer (the server’s state, from the cache, a check or the poll)', () => {
  it.each([
    ['checking', status('close'), 'disconnected'],
    ['checking', status('open', { connected: true }), 'connected'],
    ['checking', status('offline'), 'offline'],
    ['checking', status('unknown'), 'notChecked'],
    ['checking', status('disabled', { enabled: false }), 'off'],
    ['disconnected', status('open', { connected: true }), 'connected'],
    ['connected', status('close'), 'disconnected'],
    ['offline', status('close'), 'disconnected'],
    ['notChecked', status('offline'), 'offline'],
  ] as const)('from %s, %j gives %s', (from, answer, to) => {
    expect(waReducer(at(from), { type: 'answer', status: answer }).kind).toBe(to);
  });

  it('is ignored while a pairing request is out', () => {
    const generating = at('generating');
    expect(waReducer(generating, { type: 'answer', status: status('open', { connected: true }) })).toBe(generating);
  });

  it('turns Connected by itself while a code is shown, and folds the panel', () => {
    const next = waReducer(withCode(), { type: 'answer', status: status('open', { connected: true }) });
    expect(next).toMatchObject({ kind: 'connected', qr: null, panelOpen: false, qrAt: null, expired: false });
  });

  it('keeps waiting when the poll says the phone is not connected yet', () => {
    const next = waReducer(withCode(), { type: 'answer', status: status('close') });
    expect(next).toMatchObject({ kind: 'waiting', panelOpen: true, qr: QR });
  });

  it('keeps an expired code expired when the poll says not connected', () => {
    const next = waReducer(withCode({ kind: 'expired', expired: true }), { type: 'answer', status: status('connecting') });
    expect(next.kind).toBe('expired');
  });

  it('does not drop a code because one poll could not reach the gateway', () => {
    const next = waReducer(withCode(), { type: 'answer', status: status('offline') });
    expect(next).toMatchObject({ kind: 'waiting', panelOpen: true, qr: QR });
  });

  it('shows Gateway offline when the person asked and the gateway is down, and takes the code away', () => {
    const next = waReducer(withCode(), { type: 'answer', status: status('offline'), asked: true });
    expect(next).toMatchObject({ kind: 'offline', qr: null, panelOpen: false });
  });

  it('shows Turned off and takes the code away when WhatsApp is switched off meanwhile', () => {
    const next = waReducer(withCode(), { type: 'answer', status: status('disabled', { enabled: false }) });
    expect(next).toMatchObject({ kind: 'off', qr: null, panelOpen: false });
  });
});

describe('check ("Check status")', () => {
  it.each(['disconnected', 'connected', 'offline', 'notChecked', 'off', 'waiting', 'expired'] as const)(
    'from %s shows Checking and remembers where it was',
    (from) => {
      const next = waReducer(at(from), { type: 'check' });
      expect(next.kind).toBe('checking');
      expect(next.before).toBe(from);
    },
  );

  it('does nothing while a pairing request is out', () => {
    const generating = at('generating');
    expect(waReducer(generating, { type: 'check' })).toBe(generating);
  });

  it('keeps the code on screen: the answer brings the card back to waiting', () => {
    const state = run(withCode(), { type: 'check' });
    expect(state).toMatchObject({ kind: 'checking', panelOpen: true, qr: QR });
    expect(waReducer(state, { type: 'answer', status: status('close'), asked: true }).kind).toBe('waiting');
  });
});

describe('offline (the check request failed)', () => {
  it('shows Gateway offline and closes the panel', () => {
    expect(waReducer(withCode(), { type: 'offline' })).toMatchObject({ kind: 'offline', qr: null, panelOpen: false });
    expect(waReducer(at('checking'), { type: 'offline' }).kind).toBe('offline');
  });
});

describe('pair ("Show QR code" and "Refresh QR code")', () => {
  it.each(['disconnected', 'notChecked', 'waiting', 'expired'] as const)('from %s shows Generating', (from) => {
    const next = waReducer(at(from), { type: 'pair' });
    expect(next.kind).toBe('generating');
    expect(next.before).toBe(from);
  });

  it.each(['checking', 'generating', 'connected', 'offline', 'off'] as const)('is ignored from %s', (from) => {
    const state = at(from);
    expect(waReducer(state, { type: 'pair' })).toBe(state);
  });

  it('opens the panel with the gateway’s picture and starts the 60 seconds', () => {
    const state = run(at('disconnected'), { type: 'pair' }, { type: 'paired', image: QR, at: 5_000 });
    expect(state).toEqual({ kind: 'waiting', qr: QR, panelOpen: true, qrAt: 5_000, expired: false, before: null, notice: null });
  });

  it('a refresh replaces the picture and the clock', () => {
    const state = run(
      withCode({ kind: 'expired', expired: true }),
      { type: 'pair' },
      { type: 'paired', image: `${QR}2`, at: 90_000 },
    );
    expect(state).toMatchObject({ kind: 'waiting', qr: `${QR}2`, qrAt: 90_000, expired: false });
  });

  it('turns Connected at once when the gateway says the phone is linked already', () => {
    const state = run(at('disconnected'), { type: 'pair' }, { type: 'paired', image: null, at: 1 });
    expect(state).toMatchObject({ kind: 'connected', qr: null, panelOpen: false });
  });

  it('ignores a code that arrives when no pairing is out', () => {
    const state = at('offline');
    expect(waReducer(state, { type: 'paired', image: QR, at: 1 })).toBe(state);
  });

  it('a refused request (429) goes back to where it was and says to wait a minute', () => {
    const state = run(at('disconnected'), { type: 'pair' }, { type: 'pairRefused', notice: RATE_LIMIT_NOTICE });
    expect(state).toMatchObject({ kind: 'disconnected', notice: RATE_LIMIT_NOTICE });
    expect(waMessage(state)).toBe('Wait a minute before asking for another code');
  });

  it('a refused refresh keeps the old code on screen', () => {
    const state = run(withCode(), { type: 'pair' }, { type: 'pairRefused', notice: RATE_LIMIT_NOTICE });
    expect(state).toMatchObject({ kind: 'waiting', qr: QR, panelOpen: true });
  });

  it('a refused refresh of an expired code stays expired', () => {
    const state = run(withCode({ kind: 'expired', expired: true }), { type: 'pair' }, { type: 'pairRefused' });
    expect(state.kind).toBe('expired');
  });

  it("the notice goes at the person's next action", () => {
    const refused = run(at('disconnected'), { type: 'pair' }, { type: 'pairRefused', notice: RATE_LIMIT_NOTICE });
    expect(waReducer(refused, { type: 'check' }).notice).toBeNull();
    expect(waReducer(refused, { type: 'pair' }).notice).toBeNull();
  });

  it('a poll answer that changes nothing keeps the notice while a code is shown (waiting and expired)', () => {
    const refused = run(withCode(), { type: 'pair' }, { type: 'pairRefused', notice: RATE_LIMIT_NOTICE });
    const polled = run(refused, { type: 'answer', status: status('close') }, { type: 'answer', status: status('connecting') });
    expect(polled).toMatchObject({ kind: 'waiting', notice: RATE_LIMIT_NOTICE });
    expect(waMessage(polled)).toBe(RATE_LIMIT_NOTICE);

    const expired = run(polled, { type: 'expire' }, { type: 'answer', status: status('close') });
    expect(expired).toMatchObject({ kind: 'expired', notice: RATE_LIMIT_NOTICE });
    expect(waMessage(expired)).toBe(RATE_LIMIT_NOTICE);
  });

  it('the same state again keeps the notice when no code is shown; a new state replaces it', () => {
    const refused = run(at('disconnected'), { type: 'pair' }, { type: 'pairRefused', notice: RATE_LIMIT_NOTICE });
    expect(waReducer(refused, { type: 'answer', status: status('close') }).notice).toBe(RATE_LIMIT_NOTICE);
    expect(waReducer(refused, { type: 'answer', status: status('unknown') }).notice).toBeNull();
  });

  it.each([
    ['Connected', { type: 'answer', status: status('open', { connected: true }) }],
    ['Off', { type: 'answer', status: status('disabled', { enabled: false }) }],
    ['Offline after a check', { type: 'answer', status: status('offline'), asked: true }],
    ['the Offline event', { type: 'offline' }],
    ['clearNotice', { type: 'clearNotice' }],
  ] as [string, WaEvent][])('the notice goes on %s', (_name, event) => {
    const refused = run(withCode(), { type: 'pair' }, { type: 'pairRefused', notice: RATE_LIMIT_NOTICE });
    expect(waReducer(refused, event).notice).toBeNull();
  });

  it('clearNotice without a notice changes nothing', () => {
    const state = withCode();
    expect(waReducer(state, { type: 'clearNotice' })).toBe(state);
  });

  it('a gateway failure (502) is the Offline event', () => {
    const state = run(at('disconnected'), { type: 'pair' }, { type: 'offline' });
    expect(state).toMatchObject({ kind: 'offline', qr: null, panelOpen: false });
  });
});

describe('tick and expire', () => {
  it('a code is marked expired once it is 60 seconds old', () => {
    const shown = withCode({ qrAt: 10_000 });
    expect(waReducer(shown, { type: 'tick', now: 10_000 + QR_LIFETIME_MS - 1 })).toBe(shown);
    expect(waReducer(shown, { type: 'tick', now: 10_000 + QR_LIFETIME_MS })).toMatchObject({
      kind: 'expired',
      expired: true,
      qr: QR,
      panelOpen: true,
    });
  });

  it('a tick changes nothing where there is no code', () => {
    const state = at('disconnected');
    expect(waReducer(state, { type: 'tick', now: 999_999 })).toBe(state);
  });

  it('expire marks a waiting code expired', () => {
    expect(waReducer(withCode(), { type: 'expire' })).toMatchObject({ kind: 'expired', expired: true });
  });

  it('expire during a check is remembered and shown when the check ends', () => {
    const checking = run(withCode(), { type: 'check' }, { type: 'expire' });
    expect(checking).toMatchObject({ kind: 'checking', expired: true });
    expect(waReducer(checking, { type: 'answer', status: status('close'), asked: true }).kind).toBe('expired');
  });

  it('expire means nothing without a code', () => {
    const state = at('connected');
    expect(waReducer(state, { type: 'expire' })).toBe(state);
  });
});

describe('connected', () => {
  it.each(['waiting', 'expired', 'generating', 'checking', 'disconnected'] as const)('from %s folds the panel', (from) => {
    const state = waReducer(withCode({ kind: from }), { type: 'connected' });
    expect(state).toMatchObject({ kind: 'connected', qr: null, panelOpen: false, qrAt: null, expired: false });
  });
});

describe('what the card draws', () => {
  const kinds = Object.keys(PILLS) as WaKind[];

  it('has an icon and a word for every state (a status is never colour alone)', () => {
    expect(kinds).toHaveLength(9);
    for (const kind of kinds) {
      expect(PILLS[kind].label.length).toBeGreaterThan(0);
      expect(PILLS[kind].icon.length).toBeGreaterThan(0);
      expect(MESSAGES[kind].length).toBeGreaterThan(0);
    }
  });

  it('uses the mockup’s words for the eight states', () => {
    expect(PILLS.checking.label).toBe('Checking');
    expect(PILLS.disconnected).toMatchObject({ label: 'Disconnected', icon: 'slash', tone: 'coral' });
    expect(PILLS.generating.label).toBe('Generating');
    expect(PILLS.waiting).toMatchObject({ label: 'Waiting for scan', icon: 'clock', tone: 'sky' });
    expect(PILLS.expired.label).toBe('Expired');
    expect(PILLS.connected).toMatchObject({ label: 'Connected', icon: 'check-circle', tone: 'teal' });
    expect(PILLS.offline).toMatchObject({ label: 'Gateway offline', icon: 'cloud-off', tone: 'danger' });
    expect(PILLS.notChecked).toMatchObject({ label: 'Not checked', icon: 'circle-dash', tone: 'grey' });

    expect(MESSAGES.checking).toBe('Checking the gateway…');
    expect(MESSAGES.disconnected).toBe('WhatsApp is disconnected.');
    expect(MESSAGES.generating).toBe('Generating a fresh QR code…');
    expect(MESSAGES.waiting).toBe('Scan the QR code now. This screen notices the connection on its own.');
    expect(MESSAGES.expired).toBe('This QR code has expired. Refresh it to get a new one.');
    expect(MESSAGES.connected).toBe('WhatsApp is connected.');
    expect(MESSAGES.offline).toBe('Could not check the gateway. Check your connection and try again.');
    expect(MESSAGES.notChecked).toBe('Not checked yet.');
  });

  it('picks the pill and the line of a state', () => {
    expect(waPill(at('connected')).label).toBe('Connected');
    expect(waMessage(at('connected'))).toBe('WhatsApp is connected.');
    expect(waMessage({ kind: 'connected', notice: 'Something else' })).toBe('Something else');
  });

  it.each([
    ['checking', true, { checkBusy: true, checkDisabled: true, qrLabel: 'Show QR code', qrBusy: false, qrDisabled: true }],
    ['disconnected', true, { checkBusy: false, checkDisabled: false, qrLabel: 'Show QR code', qrBusy: false, qrDisabled: false }],
    ['generating', true, { checkBusy: false, checkDisabled: true, qrLabel: 'Generating…', qrBusy: true, qrDisabled: true }],
    ['waiting', true, { checkBusy: false, checkDisabled: false, qrLabel: 'Refresh QR code', qrBusy: false, qrDisabled: false }],
    ['expired', true, { checkBusy: false, checkDisabled: false, qrLabel: 'Refresh QR code', qrBusy: false, qrDisabled: false }],
    ['connected', true, { checkBusy: false, checkDisabled: false, qrLabel: 'Show QR code', qrBusy: false, qrDisabled: true }],
    ['offline', true, { checkBusy: false, checkDisabled: false, qrLabel: 'Show QR code', qrBusy: false, qrDisabled: true }],
    ['notChecked', true, { checkBusy: false, checkDisabled: false, qrLabel: 'Show QR code', qrBusy: false, qrDisabled: false }],
    ['off', true, { checkBusy: false, checkDisabled: false, qrLabel: 'Show QR code', qrBusy: false, qrDisabled: true }],
  ] as const)('the buttons in %s (online=%s)', (kind, online, expected) => {
    expect(waControls(at(kind), online)).toEqual(expected);
  });

  it('disables both buttons without a connection, in every state', () => {
    for (const kind of kinds) {
      const controls = waControls(at(kind), false);
      expect(controls.checkDisabled).toBe(true);
      expect(controls.qrDisabled).toBe(true);
    }
  });

  it('can start a pairing only from the four states that have an enabled button', () => {
    expect(kinds.filter(canPair).sort()).toEqual(['disconnected', 'expired', 'notChecked', 'waiting']);
    for (const kind of kinds) expect(waControls(at(kind), true).qrDisabled).toBe(!canPair(kind));
  });
});
