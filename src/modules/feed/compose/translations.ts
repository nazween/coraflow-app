/**
 * Translate (FEED-08): what the phone knows about the translation of each entry, kept in memory by the entry's key.
 *
 * It is a store outside React on purpose. FlashList hands a card's view to another entry when it recycles it, so a state held
 * by the card would show one entry's translation under another's text. Each entry's state lives here, and the link under the
 * text reads it by key (`useTranslation`). The translation of an entry is kept until the app closes or the person signs out;
 * asking again for the same text never calls the server a second time, and "Show original" only hides it.
 *
 * Translating needs the connection (`requireOnline` in the link); showing a translation that is already in memory does not.
 */
import { useSyncExternalStore } from 'react';

import { registerWipeHook } from '@/lib/storage';

import { translate } from './api';

export const TRANSLATION_UNAVAILABLE = 'Translation is not available right now.';

export type TranslationStatus = 'idle' | 'loading' | 'shown' | 'hidden' | 'failed';

export interface TranslationState {
  status: TranslationStatus;
  /** The English text, once the server has answered. Kept while hidden. */
  translated: string | null;
}

interface Entry extends TranslationState {
  /** The original it was made for: an entry whose text changed (an edit) starts again. */
  forText: string;
}

const IDLE: TranslationState = { status: 'idle', translated: null };

/** The most entries kept; the oldest go first. The feed shows a few hundred entries at the most. */
const MAX_ENTRIES = 150;

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function put(key: string, entry: Entry): void {
  entries.delete(key);
  entries.set(key, entry);
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
  emit();
}

function read(key: string, text: string): TranslationState {
  const entry = entries.get(key);
  return entry !== undefined && entry.forText === text ? entry : IDLE;
}

/** What the phone knows about the translation of an entry whose text is `text`. A different text is "idle". */
export function translationOf(key: string, text: string): TranslationState {
  return read(key, text);
}

/** The same, for a component: it renders again when the entry's state changes. */
export function useTranslation(key: string, text: string): TranslationState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => read(key, text),
    () => read(key, text),
  );
}

/** Whether showing the translation needs a request: it does until the server has answered once for this text. */
export function needsRequest(key: string, text: string): boolean {
  return read(key, text).translated === null;
}

/**
 * Shows the translation of an entry. From memory when the server has answered for this text already; otherwise one request,
 * `POST /feed/translate`, while the link shows "Translating". A request already on its way for the entry is not repeated.
 * It never rejects: a failure (or an answer with no text) is the state `failed`, and asking again tries again.
 */
export async function showTranslation(key: string, text: string): Promise<void> {
  const known = read(key, text);
  if (known.status === 'loading') return;
  if (known.translated !== null) {
    put(key, { forText: text, status: 'shown', translated: known.translated });
    return;
  }
  put(key, { forText: text, status: 'loading', translated: null });
  let translated: string | null = null;
  try {
    translated = (await translate(text))?.text ?? null;
  } catch {
    translated = null;
  }
  // The entry was dropped meanwhile (sign-out), or its text changed: this answer is not for it any more.
  if (entries.get(key)?.forText !== text || entries.get(key)?.status !== 'loading') return;
  put(key, translated === null ? { forText: text, status: 'failed', translated: null } : { forText: text, status: 'shown', translated });
}

/** "Show original": hides the translation and keeps it for the next time. */
export function hideTranslation(key: string, text: string): void {
  const known = read(key, text);
  if (known.status !== 'shown') return;
  put(key, { forText: text, status: 'hidden', translated: known.translated });
}

/** Forgets every translation. Sign-out and "End shift" run it (the next person must not see them), and tests run it between cases. */
export function forgetTranslations(): void {
  entries.clear();
  emit();
}

registerWipeHook('feed.translations', () => forgetTranslations());
