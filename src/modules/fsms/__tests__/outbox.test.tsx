/**
 * The outbox side of food safety: the sentence of a refused line (in memory and in the store, so it is still said after a restart),
 * which entries of the outbox are lines of this module and which of them belong to a tile, what the handler does when the server
 * answers (a toast for the saved line, the sentence kept for the tile, the boards marked stale). Throwing a refused line away is
 * asked for by the screens; the flow tests of the board and of the record answer the question.
 */
import React from 'react';
import { Text } from 'react-native';
import { screen, waitFor } from '@testing-library/react-native';
import { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry } from '@/lib/outbox';
import { kv, wipeUserData } from '@/lib/storage';
import { renderWithApp } from '@/testing';
import { toast } from '@/ui';

import { stepDay } from '../board/dates';
import { TODAY, tileOf } from '../board/testing/fixtures';
import {
  ENTRY_SAVE_KIND,
  REFUSED_FALLBACK,
  bindFsmsClient,
  dismissEntry,
  entrySaveHandler,
  linesOfTile,
  queuedLines,
  refusalFor,
  refusalSentence,
  resetOutboxState,
  useRefusals,
  type QueuedLine,
} from '../outbox';

jest.mock('@/ui', () => ({
  ...jest.requireActual('@/ui'),
  toast: jest.fn(),
}));
const mockToast = toast as unknown as jest.Mock;

const entry = (overrides: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: 'e-1',
  userId: '9004',
  module: 'fsms',
  kind: ENTRY_SAVE_KIND,
  method: 'POST',
  path: '/fsms/write/save_entry',
  body: { form: 'temp_log', outlet_id: 2, unit_id: 7, date: '2026-11-22', data: { actual_temp: '4.5' } },
  files: [],
  dependsOn: null,
  notBefore: null,
  createdAt: 1,
  attempts: 0,
  nextAt: null,
  state: 'pending',
  lastError: null,
  ...overrides,
});

/** A refused line as a screen lists it, for `useRefusals`. */
const refusedLine = (id: string): QueuedLine => ({ entry: entry({ id, state: 'dead' }), body: { form: 'temp_log', outlet_id: 2, date: '2026-11-22', data: {} }, waiting: false, refused: true });

/** What a screen does with a refused line: keep up with its sentence, and say it. */
function RefusedTile({ id }: { id: string }) {
  useRefusals([refusedLine(id)]);
  return <Text testID="sentence">{refusalFor(id) ?? REFUSED_FALLBACK}</Text>;
}

const stored = (id: string) => kv.get<string>(`fsms.refusal.${id}`);

beforeEach(() => {
  mockToast.mockClear();
  resetOutboxState();
});

afterEach(async () => {
  for (const id of ['e-4', 'e-5', 'e-6', 'e-7']) await kv.remove(`fsms.refusal.${id}`).catch(() => undefined);
});

describe('the sentence of a refused line', () => {
  it("is the website's own sentence, as it came", () => {
    expect(refusalSentence({ status: 422, code: 'validation_failed', message: 'Corrective action required: Actual 9°C is above the operational limit of 8°C' })).toBe(
      'Corrective action required: Actual 9°C is above the operational limit of 8°C',
    );
    expect(refusalSentence({ status: 403, code: 'forbidden', message: '  You are not set up to fill in this form. Ask an FSMS admin.  ' })).toBe(
      'You are not set up to fill in this form. Ask an FSMS admin.',
    );
  });

  it('falls back to a field message, then to words made from the status', () => {
    expect(refusalSentence({ status: 422, fields: { data: ['Temperature must be a number'] } })).toBe('Temperature must be a number');
    expect(refusalSentence({ status: 403 })).toBe("You can't save this entry.");
    expect(refusalSentence({ status: 422 })).toBe(REFUSED_FALLBACK);
    expect(refusalSentence({})).toBe(REFUSED_FALLBACK);
  });
});

describe('which entries are lines of this module', () => {
  it('keeps the lines that wait and the lines that were refused, and drops everything else', () => {
    const lines = queuedLines([
      entry({ id: 'a', state: 'pending' }),
      entry({ id: 'b', state: 'sending' }),
      entry({ id: 'c', state: 'dead' }),
      entry({ id: 'd', state: 'done' }),
      entry({ id: 'e', module: 'buggy' }),
      entry({ id: 'f', kind: 'other.kind' }),
      entry({ id: 'g', body: null }),
      entry({ id: 'h', body: { form: 'temp_log' } }),
    ]);
    expect(lines.map((line) => [line.entry.id, line.waiting, line.refused])).toEqual([
      ['a', true, false],
      ['b', true, false],
      ['c', false, true],
    ]);
    expect(lines[0].body).toMatchObject({ form: 'temp_log', outlet_id: 2, unit_id: 7 });
  });
});

describe('which lines belong to a tile', () => {
  const tile = tileOf();
  const of = (overrides: Record<string, unknown>) =>
    queuedLines([entry({ body: { form: 'temp_log', outlet_id: 2, unit_id: 7, date: TODAY, data: { actual_temp: '4.5' }, ...overrides } })]);

  it('are the lines of its outlet, form, unit and service, saved for a day of its period', () => {
    expect(linesOfTile(of({}), tile, 2)).toHaveLength(1);
    // Another outlet, another day, other equipment, another service or another form: the line is not this tile's.
    expect(linesOfTile(of({ outlet_id: 3 }), tile, 2)).toHaveLength(0);
    expect(linesOfTile(of({ date: stepDay(TODAY, -1) }), tile, 2)).toHaveLength(0);
    expect(linesOfTile(of({ unit_id: 8 }), tile, 2)).toHaveLength(0);
    expect(linesOfTile(of({ service: 'lunch' }), tile, 2)).toHaveLength(0);
    expect(linesOfTile(of({ form: 'cooking' }), tile, 2)).toHaveLength(0);
    // The outlet is not known yet: nothing is said to be the tile's.
    expect(linesOfTile(of({}), tile, null)).toHaveLength(0);
  });

  it('are the lines of every day of the period for a weekly form', () => {
    const week = tileOf({ cadence: 'week', date: '2026-11-16' });
    for (const date of ['2026-11-16', '2026-11-18', '2026-11-22']) expect(linesOfTile(of({ date }), week, 2)).toHaveLength(1);
    expect(linesOfTile(of({ date: '2026-11-23' }), week, 2)).toHaveLength(0);
  });
});

describe('the sentence of a refused line after a restart', () => {
  it('is kept in the store, and is read back when the app no longer holds it', async () => {
    entrySaveHandler.onRejected?.(entry({ id: 'e-5', state: 'dead' }), { status: 422, message: 'That day has not come yet' });
    await waitFor(async () => expect(await stored('e-5')).toBe('That day has not come yet'));

    // The app was restarted since the server refused the line: nothing is in memory, and the outbox itself keeps only the status and the code.
    resetOutboxState();
    expect(refusalFor('e-5')).toBeNull();
    await renderWithApp(<RefusedTile id="e-5" />, { session: 'employee' });
    expect(await screen.findByText('That day has not come yet')).toBeTruthy();
  });

  it('is only the fallback when nothing was ever kept for the line', async () => {
    await renderWithApp(<RefusedTile id="e-4" />, { session: 'employee' });
    expect(await screen.findByText(REFUSED_FALLBACK)).toBeTruthy();
  });

  it('goes with the line: when it is thrown away, and when it is sent', async () => {
    entrySaveHandler.onRejected?.(entry({ id: 'e-5', state: 'dead' }), { status: 422, message: 'Choose an outlet' });
    await waitFor(async () => expect(await stored('e-5')).toBe('Choose an outlet'));
    await dismissEntry('e-5');
    expect(await stored('e-5')).toBeNull();
    expect(refusalFor('e-5')).toBeNull();

    entrySaveHandler.onRejected?.(entry({ id: 'e-6', state: 'dead' }), { status: 422, message: 'Choose a service' });
    await waitFor(async () => expect(await stored('e-6')).toBe('Choose a service'));
    entrySaveHandler.onDone?.(entry({ id: 'e-6' }), { entry_id: 1, record_id: 1, flag: 'ok' });
    await waitFor(async () => expect(await stored('e-6')).toBeNull());
  });

  it('does not reach the next person on the phone: a sign-out forgets it', async () => {
    entrySaveHandler.onRejected?.(entry({ id: 'e-7', state: 'dead' }), { status: 422, message: 'Choose an outlet' });
    await waitFor(async () => expect(await stored('e-7')).toBe('Choose an outlet'));
    await wipeUserData({ keepDeviceSecrets: true });
    expect(await stored('e-7')).toBeNull();
    expect(refusalFor('e-7')).toBeNull();
  });
});

describe('the handler of entry.save', () => {
  it('says "Saved" when the server saved the line, and marks the boards, records and day logs stale', async () => {
    const client = new QueryClient();
    const invalidate = jest.spyOn(client, 'invalidateQueries').mockResolvedValue();
    bindFsmsClient(client);
    entrySaveHandler.onDone?.(entry(), { entry_id: 12, record_id: 501, flag: 'ok', messages: [] });
    expect(mockToast).toHaveBeenCalledWith({ message: 'Saved', tone: 'success' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(invalidate).toHaveBeenCalled();
  });

  it('says so when the line is a deviation, or changed nothing', () => {
    entrySaveHandler.onDone?.(entry(), { entry_id: 12, record_id: 501, flag: 'deviation', messages: ['Too warm'] });
    expect(mockToast).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Saved as a deviation with its corrective action' }));
    entrySaveHandler.onDone?.(entry(), { entry_id: 12, record_id: 501, flag: 'ok', unchanged: true });
    expect(mockToast).toHaveBeenLastCalledWith({ message: 'Nothing changed', tone: 'info' });
  });

  it('keeps the sentence of a refusal for the tile, and says it', () => {
    entrySaveHandler.onRejected?.(entry({ id: 'e-9', state: 'dead' }), { status: 422, code: 'validation_failed', message: 'That day has not come yet' });
    expect(refusalFor('e-9')).toBe('That day has not come yet');
    expect(mockToast).toHaveBeenCalledWith({ message: 'That day has not come yet', tone: 'danger' });
  });

  it('forgets the sentence once the line is sent', () => {
    entrySaveHandler.onRejected?.(entry({ id: 'e-9', state: 'dead' }), { status: 422, message: 'Choose an outlet' });
    expect(refusalFor('e-9')).toBe('Choose an outlet');
    entrySaveHandler.onDone?.(entry({ id: 'e-9' }), { entry_id: 1, record_id: 1, flag: 'ok' });
    expect(refusalFor('e-9')).toBeNull();
  });
});
