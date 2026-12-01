import React from 'react';
import { View } from 'react-native';

import { Card, ErrorState, Row, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { MISSING, stayText } from '../format';
import { useAppActive, useBlockScreenCapture } from '../hooks';
import { vipLabel, type PhotoIndex, type RoomGroup } from '../schemas';
import { GuestPhoto } from './GuestPhoto';
import { PrivacyCover } from './PrivacyCover';

/** How the photo records are doing: the sheet shows each guest's photo only once they are in. */
export type PhotosState = 'loading' | 'ready' | 'failed';

export interface GuestSheetProps {
  visible: boolean;
  /** The room that was opened; null when none. */
  room: RoomGroup | null;
  /** The day of the list, for the photo lookup. */
  date: string;
  photos: PhotosState;
  index: PhotoIndex | null;
  staffId: string | null;
  /** The control that opened the sheet; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  onClose: () => void;
  /** Ask for the photo records again. */
  onRetryPhotos: () => void;
}

/**
 * A room of the list opened large: the stay facts and, for each guest, the name and the ID photo. The body blocks screenshots
 * and covers itself when the app is not active, and the header then shows a neutral title and no subtitle, because the sheet
 * is drawn by the app's sheet host, above the screen that opened it and above that screen's own cover.
 */
export function GuestSheet({ visible, room, date, photos, index, staffId, opener, onClose, onRetryPhotos }: GuestSheetProps) {
  // The sheet host draws the title and subtitle above the body, outside the body's cover, so while the app is not active
  // (the app switcher takes its snapshot then) they say nothing about the guest.
  const active = useAppActive();
  const vip = room ? vipLabel(room.vip) : null;
  const title = !active ? 'Guest ID' : room ? `Room ${room.room ?? MISSING}` : 'Guest';
  const subtitle = active && room ? [room.nationality, vip].filter(Boolean).join(' · ') || undefined : undefined;
  return (
    <Sheet
      visible={visible && room !== null}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      detents={['large']}
      opener={opener}
    >
      {room ? (
        <GuestSheetBody room={room} date={date} photos={photos} index={index} staffId={staffId} onRetryPhotos={onRetryPhotos} />
      ) : null}
    </Sheet>
  );
}

interface BodyProps {
  room: RoomGroup;
  date: string;
  photos: PhotosState;
  index: PhotoIndex | null;
  staffId: string | null;
  onRetryPhotos: () => void;
}

function Fact({ title, value }: { title: string; value: string | null }) {
  return <Row title={title} value={value ?? MISSING} />;
}

function GuestSheetBody({ room, date, photos, index, staffId, onRetryPhotos }: BodyProps) {
  const { space } = useTheme();
  const active = useAppActive();
  useBlockScreenCapture();

  return (
    <View testID="guest-sheet" style={{ gap: space.lg, paddingBottom: space.xl }}>
      <Card>
        <Fact title="Stay" value={stayText(room.arrival, room.departure)} />
        <Fact title="Booking" value={room.booking} />
        <Fact title="Tour operator" value={room.tour} />
        <Fact title="Freedom coach" value={room.coach} />
      </Card>

      {room.guests.length === 0 ? (
        <Text role="subhead" tone="muted">
          No guests are listed for this room.
        </Text>
      ) : null}

      {photos === 'failed' ? (
        <ErrorState
          testID="guest-sheet-photos-error"
          title="Couldn't load the photos"
          message="The ID photos could not be loaded."
          onRetry={onRetryPhotos}
        />
      ) : null}

      {room.guests.map((guest, position) => (
        <View key={`${guest.name}-${position}`} testID={`guest-sheet-guest-${position}`} style={{ gap: space.sm }}>
          <Text role="section" tone="lagoon" accessibilityRole="header">
            {guest.name || MISSING}
          </Text>
          {photos === 'failed' ? null : photos === 'loading' || index === null ? (
            <GuestPhoto staffId={staffId} filepath={null} name={guest.name} pending testID={`guest-photo-${position}`} />
          ) : (
            <GuestPhoto
              staffId={staffId}
              filepath={index.find(date, guest.room, guest.name)}
              name={guest.name}
              testID={`guest-photo-${position}`}
            />
          )}
        </View>
      ))}

      <PrivacyCover covered={!active} testID="guest-sheet-cover" />
    </View>
  );
}
