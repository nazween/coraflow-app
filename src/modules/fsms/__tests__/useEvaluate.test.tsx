/**
 * The live check of an entry form: the server is asked 400 ms after the last change, once for the same values, an answer that arrives
 * after the values changed again is dropped, and a blocking sentence or an error is passed on. (The limits are the server's: nothing
 * here knows one.)
 */
import { act, renderHook } from '@testing-library/react-native';

import { EVALUATE_DELAY_MS, useEvaluate, type EvaluateInput } from '../board/hooks';
import type { Evaluation } from '../schemas';

jest.mock('../api', () => ({
  ...jest.requireActual('../api'),
  evaluateValues: jest.fn(),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const evaluateValues = require('../api').evaluateValues as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  evaluateValues.mockReset();
});
afterEach(() => jest.useRealTimers());

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const input = (values: EvaluateInput['values'], overrides: Partial<EvaluateInput> = {}): EvaluateInput => ({
  form: 'temp_log',
  outletId: 2,
  unitId: 7,
  date: '2026-11-22',
  recordId: null,
  values,
  enabled: true,
  ...overrides,
});

const verdict = (overrides: Partial<Evaluation> = {}): Evaluation => ({ flag: 'ok', messages: [], blocking: null, ...overrides });

/** A call that the test settles by hand. */
function deferred() {
  let resolve: (value: Evaluation) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<Evaluation>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('the 400 ms debounce', () => {
  it('asks nothing before 400 ms of quiet, then once, with the form, the outlet, the unit, the day and the values', async () => {
    evaluateValues.mockResolvedValue(verdict());
    await renderHook(() => useEvaluate(input({ actual_temp: '4.5' })));

    expect(EVALUATE_DELAY_MS).toBe(400);
    await advance(399);
    expect(evaluateValues).not.toHaveBeenCalled();
    await advance(1);
    expect(evaluateValues).toHaveBeenCalledTimes(1);
    expect(evaluateValues.mock.calls[0][0]).toEqual({
      form: 'temp_log',
      outlet_id: 2,
      unit_id: 7,
      date: '2026-11-22',
      record_id: null,
      data: { actual_temp: '4.5' },
    });
  });

  it('starts the wait again with every change, and asks once for the last values', async () => {
    evaluateValues.mockResolvedValue(verdict());
    const { rerender } = await renderHook((props: EvaluateInput) => useEvaluate(props), { initialProps: input({ actual_temp: '4' }) });

    await advance(300);
    await rerender(input({ actual_temp: '4.' }));
    await advance(300);
    await rerender(input({ actual_temp: '4.5' }));
    await advance(399);
    expect(evaluateValues).not.toHaveBeenCalled();
    await advance(1);
    expect(evaluateValues).toHaveBeenCalledTimes(1);
    expect(evaluateValues.mock.calls[0][0].data).toEqual({ actual_temp: '4.5' });
  });

  it('does not ask again for values it has already asked about', async () => {
    evaluateValues.mockResolvedValue(verdict());
    const values = { actual_temp: '4.5' };
    const { rerender } = await renderHook((props: EvaluateInput) => useEvaluate(props), { initialProps: input(values) });
    await advance(400);
    await rerender(input(values));
    await advance(1000);
    expect(evaluateValues).toHaveBeenCalledTimes(1);
  });

  it('asks nothing while it is switched off (offline, or the person may not save)', async () => {
    await renderHook(() => useEvaluate(input({ actual_temp: '9' }, { enabled: false })));
    await advance(2000);
    expect(evaluateValues).not.toHaveBeenCalled();
  });

  it('cancels a call on its way when the form is gone', async () => {
    evaluateValues.mockReturnValue(deferred().promise);
    const { unmount } = await renderHook(() => useEvaluate(input({ actual_temp: '4' })));
    await advance(400);
    const signal = evaluateValues.mock.calls[0][1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    await unmount();
    expect(signal.aborted).toBe(true);
  });

  it('asks nothing when the form is gone before the wait is over', async () => {
    const { unmount } = await renderHook(() => useEvaluate(input({ actual_temp: '6' })));
    await advance(300);
    await unmount();
    await advance(1000);
    expect(evaluateValues).not.toHaveBeenCalled();
  });
});

describe('the verdict and the blocking state', () => {
  it('is checking until the answer for the values on screen arrives, then current', async () => {
    const call = deferred();
    evaluateValues.mockReturnValue(call.promise);
    const { result } = await renderHook(() => useEvaluate(input({ actual_temp: '9' })));

    expect(result.current).toMatchObject({ verdict: null, current: false, checking: true });
    await advance(400);
    expect(result.current.checking).toBe(true);
    await act(async () => call.resolve(verdict({ flag: 'deviation', messages: ['Actual 9°C is above the operational limit of 8°C'] })));
    expect(result.current).toMatchObject({ current: true, checking: false, error: null });
    expect(result.current.verdict).toEqual({ flag: 'deviation', messages: ['Actual 9°C is above the operational limit of 8°C'], blocking: null });
  });

  it('passes a blocking sentence on, which stands until the values change', async () => {
    evaluateValues.mockResolvedValueOnce(verdict({ blocking: 'Enter the ice point reading.' })).mockResolvedValue(verdict());
    const { result, rerender } = await renderHook((props: EvaluateInput) => useEvaluate(props), { initialProps: input({ method: 'both' }) });
    await advance(400);
    expect(result.current.verdict?.blocking).toBe('Enter the ice point reading.');
    expect(result.current.current).toBe(true);

    await rerender(input({ method: 'both', ip_reading: '0' }));
    // New values: the old verdict is not about them, so a Save must not rest on it.
    expect(result.current.current).toBe(false);
    expect(result.current.checking).toBe(true);
    await advance(400);
    expect(result.current.verdict?.blocking).toBeNull();
    expect(result.current.current).toBe(true);
  });

  it('drops an answer that comes after the values changed again', async () => {
    const first = deferred();
    const second = deferred();
    evaluateValues.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, rerender } = await renderHook((props: EvaluateInput) => useEvaluate(props), { initialProps: input({ actual_temp: '9' }) });
    await advance(400);
    await rerender(input({ actual_temp: '4' }));
    await advance(400);
    expect(evaluateValues).toHaveBeenCalledTimes(2);

    // The answer about 9 °C arrives late, after the call was cancelled: it is not shown for 4 °C.
    await act(async () => first.resolve(verdict({ flag: 'deviation', messages: ['too warm'] })));
    expect(result.current.verdict).toBeNull();
    expect(result.current.current).toBe(false);

    await act(async () => second.resolve(verdict()));
    expect(result.current.verdict?.flag).toBe('ok');
    expect(result.current.current).toBe(true);
  });

  it('passes an error on for the values it was about, and asks again when they change', async () => {
    const failure = Object.assign(new Error('Choose an outlet'), { status: 422, code: 'validation_failed' });
    evaluateValues.mockRejectedValueOnce(failure).mockResolvedValue(verdict());
    const { result, rerender } = await renderHook((props: EvaluateInput) => useEvaluate(props), { initialProps: input({ actual_temp: '9' }) });
    await advance(400);
    expect(result.current.error).toBe(failure);
    expect(result.current.current).toBe(false);
    expect(result.current.checking).toBe(false);

    await rerender(input({ actual_temp: '4' }));
    expect(result.current.error).toBeNull();
    await advance(400);
    expect(result.current).toMatchObject({ current: true, error: null });
  });
});
