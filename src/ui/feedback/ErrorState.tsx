import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { EmptyState } from './EmptyState';

/**
 * The shape of the client's ApiError that this file needs. It is spelled out here so that the feedback components
 * import nothing from src/lib: an ApiError (or any object with these fields) can be passed as it is.
 */
export interface ErrorLike {
  code?: string | null;
  message?: string | null;
  status?: number | null;
}

/** The sentence shown when nothing better is known. The mockup's own: "Check your connection and try again." */
export const GENERIC_ERROR_SENTENCE = 'Check your connection and try again.';

const NO_ACCESS = "You don't have access to this.";
const NOT_FOUND = "We can't find that. It may have been removed.";
const TOO_MANY = 'That was a lot of tries in a row. Wait a moment and try again.';
const BUSY = 'CoraFlow is busy right now. Try again in a moment.';
const SERVER = 'Something went wrong on our side. Try again in a moment.';

/**
 * One plain sentence for an error. The codes the app has its own words for (plan section 5.2) are mapped here; for
 * the rest the server's `message` is used, because the API writes it "for the user". That is only trusted when the
 * object looks like an API error (a code, or an HTTP status): a plain Error, such as a TypeError thrown by a mapper and
 * passed on by react-query, gets the generic sentence, never its technical message. Never returns an empty string.
 */
export function errorSentence(error: ErrorLike | null | undefined): string {
  if (!error) return GENERIC_ERROR_SENTENCE;
  const code = (error.code ?? '').toLowerCase();
  const status = typeof error.status === 'number' ? error.status : 0;
  switch (code) {
    case 'network':
    case 'timeout':
      return GENERIC_ERROR_SENTENCE;
    case 'forbidden':
      return NO_ACCESS;
    case 'not_found':
      return NOT_FOUND;
    case 'rate_limited':
      return TOO_MANY;
    case 'busy':
    case 'maintenance':
      return BUSY;
    case 'server_error':
      return SERVER;
    case 'upgrade_required':
      return 'Update CoraFlow to keep using this.';
    case 'unauthenticated':
    case 'account_inactive':
    case 'password_changed':
    case 'token_idle':
      return 'Your session has ended. Sign in again.';
    default:
      break;
  }
  // No known code: the server's own sentence, or one chosen by the status.
  const fromApi = code !== '' || status > 0;
  if (!fromApi) return GENERIC_ERROR_SENTENCE;
  const message = typeof error.message === 'string' ? error.message.trim() : '';
  if (message) return message;
  if (status === 403) return NO_ACCESS;
  if (status === 404) return NOT_FOUND;
  if (status === 429) return TOO_MANY;
  if (status === 503) return BUSY;
  if (status >= 500) return SERVER;
  return GENERIC_ERROR_SENTENCE;
}

export interface ErrorStateProps {
  /** The error that stopped the load: an ApiError, or anything shaped like {code, message}. Optional. */
  error?: ErrorLike | null;
  /** The headline. Default "Couldn't load this"; name the thing: "Couldn't load WiFi access". */
  title?: string;
  /** Replaces the sentence worked out from `error`. */
  message?: string;
  /** Shows the "Try again" button. Leave it out where retrying makes no sense. */
  onRetry?: () => void;
  /** A retry is running: the button shows its spinner and ignores presses. */
  retrying?: boolean;
  /** Default "Try again". */
  retryLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * What a list or detail screen shows when its load failed: the sand alert circle, a headline, one sentence for the
 * error and a "Try again" button (the mockup's error state). Cached content stays visible elsewhere; this replaces
 * only the content that could not be loaded at all.
 */
export function ErrorState({
  error,
  title = "Couldn't load this",
  message,
  onRetry,
  retrying = false,
  retryLabel = 'Try again',
  style,
  testID = 'error-state',
}: ErrorStateProps) {
  return (
    <EmptyState
      testID={testID}
      icon="alert"
      tone="sand"
      title={title}
      message={message ?? errorSentence(error)}
      announce
      action={onRetry ? { label: retryLabel, onPress: onRetry, loading: retrying } : undefined}
      style={style}
    />
  );
}
