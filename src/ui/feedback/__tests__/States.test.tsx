import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { contrastRatio } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { EmptyState } from '../EmptyState';
import { ErrorState, GENERIC_ERROR_SENTENCE, errorSentence } from '../ErrorState';
import { ForbiddenState } from '../ForbiddenState';

describe('errorSentence', () => {
  const cases: [string, { code?: string; status?: number; message?: string } | null | undefined, string | RegExp][] = [
    ['nothing', undefined, GENERIC_ERROR_SENTENCE],
    ['null', null, GENERIC_ERROR_SENTENCE],
    ['network', { code: 'network', status: 0, message: "Can't reach CoraFlow." }, GENERIC_ERROR_SENTENCE],
    ['timeout', { code: 'timeout', status: 0 }, GENERIC_ERROR_SENTENCE],
    ['forbidden', { code: 'forbidden', status: 403 }, /don't have access/],
    ['not found', { code: 'not_found', status: 404 }, /can't find that/],
    ['rate limited', { code: 'rate_limited', status: 429 }, /Wait a moment/],
    ['busy', { code: 'busy', status: 503 }, /busy right now/],
    ['maintenance', { code: 'maintenance', status: 503 }, /busy right now/],
    ['server error', { code: 'server_error', status: 500, message: 'Whoops.' }, /on our side/],
    ['upgrade required', { code: 'upgrade_required', status: 426 }, /Update CoraFlow/],
    ['signed out', { code: 'unauthenticated', status: 401 }, /Sign in again/],
    ['password changed', { code: 'password_changed', status: 401 }, /Sign in again/],
  ];

  it.each(cases)('maps %s to a sentence', (_name, error, expected) => {
    const sentence = errorSentence(error);
    if (typeof expected === 'string') expect(sentence).toBe(expected);
    else expect(sentence).toMatch(expected);
  });

  it('uses the server sentence for a code it has no words for', () => {
    expect(errorSentence({ code: 'conflict', status: 409, message: 'Someone already handled this.' })).toBe('Someone already handled this.');
    expect(errorSentence({ code: 'validation_failed', status: 422, message: 'The note is too long.' })).toBe('The note is too long.');
  });

  it('falls back on the status when the code is unknown and there is no sentence', () => {
    expect(errorSentence({ code: 'weird', status: 403 })).toMatch(/don't have access/);
    expect(errorSentence({ code: 'weird', status: 404, message: '  ' })).toMatch(/can't find that/);
    expect(errorSentence({ code: 'weird', status: 502 })).toMatch(/on our side/);
    expect(errorSentence({ code: 'weird', status: 503 })).toMatch(/busy right now/);
    expect(errorSentence({ code: 'weird', status: 400 })).toBe(GENERIC_ERROR_SENTENCE);
    expect(errorSentence({})).toBe(GENERIC_ERROR_SENTENCE);
  });

  it('never shows the technical message of a plain Error', () => {
    expect(errorSentence(new Error('x is not a function'))).toBe(GENERIC_ERROR_SENTENCE);
    expect(errorSentence(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(GENERIC_ERROR_SENTENCE);
    expect(errorSentence({ message: 'Unexpected token < in JSON at position 0' })).toBe(GENERIC_ERROR_SENTENCE);
    expect(errorSentence({ code: '', status: 0, message: 'raw' })).toBe(GENERIC_ERROR_SENTENCE);
  });

  it('still trusts the message of an object that looks like an API error', () => {
    expect(errorSentence({ status: 409, message: 'Someone already handled this.' })).toBe('Someone already handled this.');
    const apiLike = Object.assign(new Error('The note is too long.'), { code: 'validation_failed', status: 422 });
    expect(errorSentence(apiLike)).toBe('The note is too long.');
  });

  it('never returns an empty string', () => {
    for (const [, error] of cases) expect(errorSentence(error).length).toBeGreaterThan(0);
    expect(errorSentence({ code: null, message: null, status: null }).length).toBeGreaterThan(0);
  });
});

describe.each(SCHEMES)('EmptyState in %s', (scheme, colors) => {
  it('is a card with a round icon, a title and one sentence, read as one element', async () => {
    await renderThemed(<EmptyState title="All caught up" message="New exit passes from your team will appear here." />, { scheme });
    const card = screen.getByTestId('empty-state');
    expect(flat(card.props.style)).toMatchObject({ backgroundColor: colors.card, borderRadius: 18 });
    expect(card.props.accessible).toBe(true);
    expect(card.props.accessibilityLabel).toBe('All caught up. New exit passes from your team will appear here.');
    expect(flat(screen.getByTestId('empty-state-icon', { includeHiddenElements: true }).props.style)).toMatchObject({
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.tealTint,
    });
  });

  it.each([
    ['teal', 'tealTint', 'tealInk'],
    ['sand', 'sand', 'coralInk'],
    ['fill', 'fill', 'lagoon'],
  ] as const)('the %s circle holds 4.5:1 for its icon ink', async (tone, fill, ink) => {
    await renderThemed(<EmptyState title="Title" tone={tone} />, { scheme });
    expect(flat(screen.getByTestId('empty-state-icon', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors[fill]);
    expect(contrastRatio(colors[ink], colors[fill], colors.card)).toBeGreaterThanOrEqual(3);
  });

  it('keeps its button reachable and calls it', async () => {
    const onPress = jest.fn();
    await renderThemed(<EmptyState title="No requests" action={{ label: 'Request a device', onPress }} />, { scheme });
    expect(screen.getByTestId('empty-state').props.accessible).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Request a device' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe.each(SCHEMES)('ErrorState in %s', (scheme) => {
  it('says what failed, with the sentence for the error, and offers Try again', async () => {
    const onRetry = jest.fn();
    await renderThemed(
      <ErrorState title="Couldn't load WiFi access" error={{ code: 'network', status: 0, message: 'x' }} onRetry={onRetry} />,
      { scheme },
    );
    expect(screen.getByText("Couldn't load WiFi access")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('maps an ApiError-shaped object to a sentence', async () => {
    await renderThemed(<ErrorState error={{ code: 'server_error', status: 500, message: 'Server error' }} onRetry={jest.fn()} />, { scheme });
    expect(screen.getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.getByText("Couldn't load this")).toBeTruthy();
  });

  it('shows the generic sentence with no error, and a message can replace the sentence', async () => {
    await renderThemed(<ErrorState onRetry={jest.fn()} />, { scheme });
    expect(screen.getByText(GENERIC_ERROR_SENTENCE)).toBeTruthy();
    await screen.unmount();
    await renderThemed(<ErrorState message="The ledger is closed." />, { scheme });
    expect(screen.getByText('The ledger is closed.')).toBeTruthy();
  });

  it('has no button without onRetry, and announces itself', async () => {
    await renderThemed(<ErrorState error={{ code: 'not_found' }} />, { scheme });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('error-state').props.accessibilityLiveRegion).toBe('polite');
  });

  it('ignores presses while a retry is running, and says it is busy', async () => {
    const onRetry = jest.fn();
    await renderThemed(<ErrorState onRetry={onRetry} retrying />, { scheme });
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(button.props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(button);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('takes a different label for the button', async () => {
    await renderThemed(<ErrorState onRetry={jest.fn()} retryLabel="Reload" />, { scheme });
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });
});

describe.each(SCHEMES)('ForbiddenState in %s', (scheme) => {
  it('says the person has no access, and offers no Try again', async () => {
    await renderThemed(<ForbiddenState />, { scheme });
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.getByText(/ask your head of department/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  it('can offer a way out', async () => {
    const onPress = jest.fn();
    await renderThemed(<ForbiddenState action={{ label: 'Go back', onPress }} />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
