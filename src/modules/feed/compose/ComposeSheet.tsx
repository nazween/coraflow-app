import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError, newIdempotencyKey } from '@/lib/api';
import { discardPicked, type PickedImage } from '@/lib/files';
import { requireOnline } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { Button, Field, Icon, Sheet, Spinner, Text, TextArea, toast, useSheet, useTheme } from '@/ui';

import { HOME_SUMMARY_ROOT } from '../keys';

import { buildPostForm, createPost } from './api';
import { insertAtTop } from './cache';
import { readDraft, saveDraft, clearDraft, signatureOf } from './draft';
import { PhotoPicker } from './PhotoPicker';
import {
  LINK_WITH_PHOTOS_HINT,
  MAX_BODY,
  MAX_PHOTOS,
  charactersLeft,
  composeFieldErrors,
  composeSchema,
  counterText,
  type ComposeValues,
} from './schemas';

export const POSTED_MESSAGE = 'Posted';
/** The answer never arrived: the post may or may not be there. The same key makes a second try safe, and the sheet says so. */
export const LOST_ANSWER_MESSAGE = "We couldn't confirm that your post was sent. Tap Post to try again. It won't be posted twice.";
export const GENERIC_FAILURE_MESSAGE = "We couldn't send your post. Try again.";
export const CHANGED_MESSAGE = 'Something changed. Tap Post to try again.';

export interface ComposeSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The post was created and is at the top of the cached list. The screen scrolls to the top. */
  onPosted?: () => void;
  /** The control that opened the sheet; screen reader focus returns to it when the sheet closes. */
  opener?: React.ComponentProps<typeof Sheet>['opener'];
}

/**
 * New post (FEED-03): a large sheet with the text (5000 characters, a counter near the limit), "Add photos" (up to 10), "Add a
 * YouTube link" and "Post". The rule "text, or a photo, or a link" is checked before anything is sent. The post is sent straight
 * away as one multipart `POST /feed/posts`, never queued (the photos are files in the cache folder that may be gone when the
 * phone is back online), with ONE Idempotency-Key for the compose session: a retry after a lost answer is replayed by the
 * server and cannot post twice. Offline, "Post" says "Needs a connection" and nothing is lost: the text and the link stay as a
 * draft when the sheet is closed. The server's own field errors (422) show under the fields.
 */
export function ComposeSheet({ visible, onClose, onPosted, opener }: ComposeSheetProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet visible={visible} onClose={onClose} title="New post" detents={['large']} dismissible={!busy} opener={opener}>
      <ComposeForm onBusy={setBusy} onPosted={onPosted} />
    </Sheet>
  );
}

interface ComposeFormProps {
  onBusy: (busy: boolean) => void;
  onPosted?: () => void;
}

function ComposeForm({ onBusy, onPosted }: ComposeFormProps) {
  const { color, space } = useTheme();
  const client = useQueryClient();
  const sheet = useSheet();
  const draft = readDraft();
  const form = useForm<ComposeValues>({
    resolver: zodResolver(composeSchema),
    defaultValues: { body: draft.body, youtube: draft.youtube, photos: [] },
  });
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const alive = useRef(true);
  const posted = useRef(false);
  // Set from the first line of send(): a second press that arrives before `uploading` re-renders the button returns at once.
  const sending = useRef(false);

  const photos = useWatch({ control: form.control, name: 'photos' });
  const photosRef = useRef<PickedImage[]>([]);
  const photoError = form.formState.errors.photos?.message;

  // The newest photos, for the cleanup that runs when the sheet goes away.
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Closed without posting: the text and the link stay as the draft; the photos are files in the cache and go.
      if (!posted.current) for (const photo of photosRef.current) discardPicked(photo.uri);
    };
  }, []);

  // After a refused press, a change of photos checks the photos and the link again: the "photos or a link" sentence sits
  // under the link and goes as soon as the photos are removed.
  const recheck = useCallback(() => {
    if (form.formState.isSubmitted) void form.trigger(['photos', 'youtube']);
  }, [form]);

  const addPhoto = useCallback(
    (image: PickedImage) => {
      const current = form.getValues('photos');
      if (current.length >= MAX_PHOTOS) {
        discardPicked(image.uri);
        return;
      }
      form.setValue('photos', [...current, image]);
      recheck();
      setFailure(null);
    },
    [form, recheck],
  );

  const removePhoto = useCallback(
    (index: number) => {
      const current = form.getValues('photos');
      const gone = current[index];
      if (gone === undefined) return;
      discardPicked(gone.uri);
      form.setValue(
        'photos',
        current.filter((_, at) => at !== index),
      );
      recheck();
    },
    [form, recheck],
  );

  const send = async (values: ComposeValues) => {
    if (sending.current) return;
    sending.current = true;
    setUploading(true);
    onBusy(true);
    setFailure(null);
    // One key per compose session, bound to the exact content: the same content is the same request, so a retry is replayed.
    const signature = signatureOf(values);
    const known = readDraft().attempt;
    const attempt = known !== null && known.signature === signature ? known : { key: newIdempotencyKey(), signature };
    saveDraft({ attempt });
    try {
      const item = await createPost(buildPostForm(values), attempt.key);
      posted.current = true;
      clearDraft();
      for (const photo of values.photos) discardPicked(photo.uri);
      if (item !== null) insertAtTop(client, item);
      void invalidateForNotice(client, [[...HOME_SUMMARY_ROOT]]);
      toast({ message: POSTED_MESSAGE, tone: 'success' });
      onPosted?.();
      sheet.dismiss();
    } catch (error) {
      if (!alive.current) return;
      if (isApiError(error)) {
        if (error.code === 'idempotency_key_reused') {
          // The server saw this key with other content (a send from before the change was answered after all): start again.
          saveDraft({ attempt: null });
          setFailure(CHANGED_MESSAGE);
        } else if (error.isNetwork()) {
          setFailure(LOST_ANSWER_MESSAGE);
        } else {
          const fields = composeFieldErrors(error.fields);
          if (fields.body) form.setError('body', { message: fields.body });
          if (fields.youtube) form.setError('youtube', { message: fields.youtube });
          if (fields.photos) form.setError('photos', { message: fields.photos });
          const named = fields.body || fields.youtube || fields.photos;
          setFailure(fields.form ?? (named ? null : error.message?.trim() || GENERIC_FAILURE_MESSAGE));
        }
      } else {
        setFailure(GENERIC_FAILURE_MESSAGE);
      }
    } finally {
      sending.current = false;
      // The sheet's own state: cleared even when this form was unmounted mid-upload (another sheet took its place), or the
      // next opening would stay undismissable.
      onBusy(false);
      if (alive.current) setUploading(false);
    }
  };

  // The press checks the rule, then asks for the connection: offline, the answer is the toast "Needs a connection" and the draft stays.
  const onPost = () => {
    void form.handleSubmit((values) => {
      requireOnline(() => void send(values), { toast });
    })();
  };

  return (
    <View testID="feed-compose-form" style={{ paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md }}>
      <Controller
        control={form.control}
        name="body"
        render={({ field, fieldState }) => {
          const left = charactersLeft(field.value);
          return (
            <TextArea
              testID="feed-compose-text"
              label="Your post"
              placeholder="What would you like to share?"
              value={field.value}
              onChange={(text) => {
                field.onChange(text);
                saveDraft({ body: text });
              }}
              onBlur={field.onBlur}
              minHeight={140}
              maxHeight={280}
              maxLength={MAX_BODY}
              autoFocus
              disabled={uploading}
              error={fieldState.error?.message}
              hint={left !== null ? counterText(left) : undefined}
            />
          );
        }}
      />

      <PhotoPicker photos={photos} onAdd={addPhoto} onRemove={removePhoto} max={MAX_PHOTOS} uploading={uploading} />
      {photoError ? (
        <View testID="feed-compose-photos-error" accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Icon name="alert" size={18} color={color.danger} />
          <Text role="caption" tone="danger" style={{ flexShrink: 1 }}>
            {photoError}
          </Text>
        </View>
      ) : null}

      <Controller
        control={form.control}
        name="youtube"
        render={({ field, fieldState }) => (
          <Field
            testID="feed-compose-youtube"
            label="Add a YouTube link"
            placeholder="Paste the link here"
            value={field.value}
            onChange={(text) => {
              field.onChange(text);
              saveDraft({ youtube: text });
            }}
            onBlur={field.onBlur}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="URL"
            returnKeyType="done"
            disabled={uploading}
            error={fieldState.error?.message}
            hint={photos.length > 0 ? LINK_WITH_PHOTOS_HINT : undefined}
          />
        )}
      />

      {failure !== null ? (
        <View testID="feed-compose-failure" accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Icon name="alert" size={18} color={color.danger} />
          <Text role="subhead" tone="danger" style={{ flexShrink: 1 }}>
            {failure}
          </Text>
        </View>
      ) : null}

      {uploading ? (
        <View
          testID="feed-compose-progress"
          accessible
          accessibilityLabel={photos.length > 0 ? `Uploading ${photos.length === 1 ? '1 photo' : `${photos.length} photos`}` : 'Posting'}
          accessibilityState={{ busy: true }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}
        >
          <Spinner size={18} color={color.muted} />
          <Text role="subhead" tone="muted">
            {photos.length > 0 ? (photos.length === 1 ? 'Uploading 1 photo' : `Uploading ${photos.length} photos`) : 'Posting'}
          </Text>
        </View>
      ) : null}

      <Button
        testID="feed-compose-post"
        label="Post"
        block
        loading={uploading}
        loadingLabel="Posting"
        onPress={onPost}
      />
    </View>
  );
}
