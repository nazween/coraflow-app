import React, { useCallback, useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import { isApiError } from '@/lib/api';
import { discardPicked, isCanceled, isDenied, pickImage } from '@/lib/files';
import { ActionSheet, Icon, PressableScale, haptic, toast, useTheme } from '@/ui';

import { updateAvatar } from '../api';
import { describeFailure, fieldMessage } from './format';
import { useAfterWrite, useMountedRef, whenOnline } from './hooks';

/** The server takes 5 MB; a photo of 800 pixels is a few hundred kilobytes, so this is only a stop for a freak file. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
/** 800 pixels on the long edge is plenty for a 76 pt avatar at three times the density. */
export const AVATAR_MAX_EDGE = 800;

export type PhotoSource = 'camera' | 'library';

export interface AvatarUpload {
  /** True while a photo is on its way to the server. */
  uploading: boolean;
  /** Picks a photo from the camera or the library, sends it, and reads the profile and `me` again. */
  choose: (source: PhotoSource) => Promise<void>;
}

/** The sentence for a photo the server refused or could not take. */
export function avatarFailure(error: unknown): string {
  if (isApiError(error)) {
    const field = fieldMessage(error, 'avatar');
    if (field) return field;
    if (error.status === 413 || error.reason === 'too_large') return 'That photo is too large. Choose a smaller one.';
  }
  return describeFailure(error);
}

/**
 * Takes or chooses a photo (PROF-01), shrinks it to 800 pixels, and sends it as the `avatar` part of `PATCH /me/profile`. What a
 * person does is not an error: closing the picker does nothing, and a refused permission says what to switch on in Settings.
 * The picked copy is deleted when the upload is over, whatever the outcome.
 */
export function useAvatarUpload(): AvatarUpload {
  const [uploading, setUploading] = useState(false);
  const busy = useRef(false);
  const mounted = useMountedRef();
  const afterWrite = useAfterWrite();

  const choose = useCallback(
    async (source: PhotoSource) => {
      if (busy.current) return;
      busy.current = true;
      let pickedUri: string | null = null;
      try {
        const result = await pickImage({
          source,
          maxEdge: AVATAR_MAX_EDGE,
          maxBytes: AVATAR_MAX_BYTES,
          tooLargeMessage: 'That photo is too large. Choose a smaller one.',
        });
        if (isCanceled(result)) return;
        if (isDenied(result)) {
          toast({
            message: result.permission === 'camera' ? 'Allow camera access in Settings to take a photo.' : 'Allow photo access in Settings to choose one.',
            tone: 'info',
            action: { label: 'Settings', onPress: () => void Linking.openSettings().catch(() => undefined) },
          });
          return;
        }
        pickedUri = result.uri;
        if (mounted.current) setUploading(true);
        await updateAvatar(result);
        await afterWrite();
        haptic('success');
        toast({ message: 'Photo updated' });
      } catch (error) {
        toast({ message: avatarFailure(error), tone: 'danger' });
      } finally {
        if (pickedUri) discardPicked(pickedUri);
        busy.current = false;
        if (mounted.current) setUploading(false);
      }
    },
    [afterWrite, mounted],
  );

  return { uploading, choose };
}

export interface PhotoActionProps {
  /** A photo is on its way: the button waits. */
  uploading: boolean;
  /** Offline: the button is dimmed and says "Needs a connection" when pressed. */
  disabled?: boolean;
  onChoose: (source: PhotoSource) => void;
  testID?: string;
}

/**
 * The camera button on the avatar (mockup phone 13): a 30 pt circle in lagoon with a white camera, in a 44 x 44 touch area at the
 * bottom right of the photo. It opens an action sheet: Take photo, Choose from library, Cancel. It must sit in a parent that
 * leaves 7 pt around it free of clipping (Android does not deliver touches outside a parent's bounds).
 */
export function PhotoAction({ uploading, disabled = false, onChoose, testID = 'photo-action' }: PhotoActionProps) {
  const { color, solidInk, space } = useTheme();
  const [open, setOpen] = useState(false);
  const opener = useRef<View>(null);

  const press = () => {
    if (uploading) return;
    whenOnline(() => setOpen(true));
  };

  return (
    <>
      <PressableScale
        ref={opener}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel="Change photo"
        accessibilityState={{ disabled, busy: uploading }}
        inert={uploading}
        onPress={press}
        style={{ width: space.hit, height: space.hit, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
      >
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 15,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color.lagoon,
            borderWidth: 2,
            borderColor: color.card,
          }}
        >
          <Icon name="camera" size={16} color={solidInk} />
        </View>
      </PressableScale>
      <ActionSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Profile photo"
        opener={opener}
        actions={[
          { label: 'Take photo', icon: 'camera', onPress: () => onChoose('camera') },
          { label: 'Choose from library', onPress: () => onChoose('library') },
        ]}
      />
    </>
  );
}
