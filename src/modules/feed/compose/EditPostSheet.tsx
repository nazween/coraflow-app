import React from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Button, Sheet, TextArea, useSheet, useTheme } from '@/ui';

import type { FeedItem } from '../types';

import { MAX_BODY, charactersLeft, counterText, editSchema, type EditValues } from './schemas';

export interface EditPostSheetProps {
  /** The entry being edited. Null closes the sheet. */
  item: FeedItem | null;
  onClose: () => void;
  /** The new text, trimmed and checked. The screen shows it at once and sends it through the outbox. */
  onSave: (item: FeedItem, text: string) => void;
}

/**
 * Edit a post (FEED-04): a large sheet with the post's text. Saving shows the new text in the card at once and queues the
 * change (the outbox, kind `post_update`), so it works offline too; if the server refuses it, the old text comes back with the
 * server's sentence. Only the text can change, as on the website's rule. Saving the text unchanged just closes the sheet.
 */
export function EditPostSheet({ item, onClose, onSave }: EditPostSheetProps) {
  return (
    <Sheet visible={item !== null} onClose={onClose} title="Edit post" detents={['large']}>
      {item !== null ? <EditForm item={item} onSave={onSave} /> : null}
    </Sheet>
  );
}

function EditForm({ item, onSave }: { item: FeedItem; onSave: EditPostSheetProps['onSave'] }) {
  const { space } = useTheme();
  const sheet = useSheet();
  const original = (item.text ?? '').trim();
  const form = useForm<EditValues>({ resolver: zodResolver(editSchema), defaultValues: { body: item.text ?? '' } });

  const save = form.handleSubmit((values) => {
    if (values.body !== original) onSave(item, values.body);
    sheet.dismiss();
  });

  return (
    <View testID="feed-edit-form" style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md }}>
      <Controller
        control={form.control}
        name="body"
        render={({ field, fieldState }) => {
          const left = charactersLeft(field.value);
          return (
            <TextArea
              testID="feed-edit-text"
              label="Your post"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              minHeight={140}
              maxHeight={320}
              maxLength={MAX_BODY}
              autoFocus
              error={fieldState.error?.message}
              hint={left !== null ? counterText(left) : undefined}
            />
          );
        }}
      />
      <Button testID="feed-edit-save" label="Save" block onPress={() => void save()} />
    </View>
  );
}
