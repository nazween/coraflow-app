import React from 'react';
import { View } from 'react-native';

import { requireOnline } from '@/lib/net';
import { Icon, LinkButton, Spinner, Text, toast, useTheme } from '@/ui';

import type { FeedItem } from '../types';

import {
  TRANSLATION_UNAVAILABLE,
  hideTranslation,
  needsRequest,
  showTranslation,
  useTranslation,
} from './translations';

export interface TranslateLinkProps {
  item: FeedItem;
  testID?: string;
}

/**
 * "Translate" under the text of an entry whose words are not Latin script (FEED-08; the screens offer it where
 * `isNonLatin(text)` is true). A press asks the server for the English text and shows it under the original, in a quiet box
 * with its own small heading so it is never mistaken for the post; "Show original" hides it again. The answer is kept in
 * memory for the entry, so the next "Translate" shows it at once, offline too. A request needs the connection ("Needs a
 * connection" otherwise) and a failure says "Translation is not available right now." with the link left to try again.
 *
 * The state belongs to the entry's key (`translations.ts`), not to this view: FlashList reuses the view for other entries.
 */
export function TranslateLink({ item, testID }: TranslateLinkProps) {
  const { color, radius, space } = useTheme();
  const text = item.text ?? '';
  const id = testID ?? `feed-translate-${item.key}`;
  const state = useTranslation(item.key, text);

  const translateNow = () => {
    const start = () => void showTranslation(item.key, text);
    // Showing a translation the phone already holds needs no connection; asking for a new one does.
    if (needsRequest(item.key, text)) requireOnline(start, { toast });
    else start();
  };

  const shown = state.status === 'shown' && state.translated !== null;
  return (
    <View testID={id} style={{ gap: space.xs }}>
      {shown ? (
        <View
          testID={`${id}-result`}
          style={{ gap: space.xs, padding: space.md, borderRadius: radius.field, backgroundColor: color.fill }}
        >
          <Text role="caption" tone="muted">
            Translated to English
          </Text>
          <Text role="body" light selectable testID={`${id}-text`}>
            {state.translated}
          </Text>
        </View>
      ) : null}
      {state.status === 'failed' ? (
        <View
          testID={`${id}-failed`}
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}
        >
          <Icon name="info" size={18} color={color.muted} />
          <Text role="caption" tone="muted" style={{ flexShrink: 1 }}>
            {TRANSLATION_UNAVAILABLE}
          </Text>
        </View>
      ) : null}
      {state.status === 'loading' ? (
        <View
          testID={`${id}-loading`}
          accessible
          accessibilityLabel="Translating"
          accessibilityState={{ busy: true }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: space.hit }}
        >
          <Spinner size={18} color={color.muted} />
          <Text role="subhead" tone="muted">
            Translating
          </Text>
        </View>
      ) : (
        <LinkButton
          testID={`${id}-link`}
          size="sm"
          label={shown ? 'Show original' : 'Translate'}
          accessibilityHint={shown ? 'Hides the translation' : 'Shows the post in English'}
          onPress={shown ? () => hideTranslation(item.key, text) : translateNow}
          style={{ alignSelf: 'flex-start', marginLeft: -space.md }}
        />
      )}
    </View>
  );
}
