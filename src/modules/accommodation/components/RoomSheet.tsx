import React, { useRef } from 'react';
import { View } from 'react-native';

import { PhotoStrip, type StripPhoto } from '@/features/opskit';
import { usePortalPhotos } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import type { PickedImage } from '@/lib/files';
import { Button, Card, Pill, Section, Sheet, Text, useTheme, type SheetProps } from '@/ui';

import { bedsText, isFull, photoCaption, photoTooLargeSentence, roomLong } from '../format';
import type { LocalPhoto } from '../hooks';
import { MAX_PHOTO_BYTES, type Occupant, type Room, type RoomPhoto } from '../schemas';
import { BedDots } from './RoomCard';
import { OccupantRow } from './OccupantRow';

/** A pressed control, handed to the question that follows so that screen reader focus returns to it when the question closes. */
export type ControlRef = NonNullable<SheetProps['opener']>;

/** What the sheet asks the screen to do. Every one of them is a write that needs a connection, or opens another sheet. */
export interface RoomSheetActions {
  onAddStaff: (room: Room, opener: ControlRef) => void;
  onAddGuest: (room: Room) => void;
  onRemove: (room: Room, occupant: Occupant, opener: ControlRef) => void;
  onMakeCaptain: (room: Room, occupant: Occupant, opener: ControlRef) => void;
  onRemoveCaptain: (room: Room, occupant: Occupant, opener: ControlRef) => void;
  onFlag: (room: Room) => void;
  onEdit: (room: Room) => void;
  onDelete: (room: Room, opener: ControlRef) => void;
  onPhotoAdd: (room: Room, image: PickedImage) => void;
  onPhotoRemove: (room: Room, photo: RoomPhoto) => void;
  onPhotoRetry: (room: Room, localId: string) => void;
  onPhotoDrop: (localId: string) => void;
}

export interface RoomSheetProps {
  visible: boolean;
  /** The room as it is in the cache right now (null: none open, or the room was deleted). */
  room: Room | null;
  /** The photos of this phone that are still on their way to this room, or failed. */
  localPhotos: readonly LocalPhoto[];
  /** A write is running: every button that writes is grey. */
  busy: boolean;
  /** The person closed the sheet. It is not called when another sheet takes the place on purpose. */
  onClose: () => void;
  actions: RoomSheetActions;
  opener?: SheetProps['opener'];
}

/** The strip's photos: the server's, each with who sent it, when, and when it expires, then this phone's own. */
function stripPhotos(room: Room, local: readonly LocalPhoto[]): StripPhoto[] {
  const server: StripPhoto[] = room.photos.map((photo, index) => ({
    id: `photo-${photo.id}`,
    uri: photo.url,
    label: `Photo ${index + 1}`,
    caption: photoCaption(photo),
  }));
  const mine: StripPhoto[] = local.map((photo) => ({ id: photo.id, uri: photo.image.uri, state: photo.state, label: 'New photo' }));
  return [...mine, ...server];
}

/**
 * A room opened large: who lives in it (with Remove, and the captain controls where the room has captains), Add occupant (a staff
 * member from the picker, or an external guest by name), the flag, Edit and Delete room, and the room's photos with who sent them
 * and in how many days they expire. Nothing here writes by itself: each control asks the screen, which sends the write, shows the
 * server's sentence and puts the room from the answer back into the list this sheet reads.
 */
export function RoomSheet({ visible, room, localPhotos, busy, onClose, actions, opener }: RoomSheetProps) {
  // Lives here, not in the body: the host draws a new body every time the sheet comes back after the picker, and this ref must
  // be the same one for all of them.
  const addStaffRef = useRef<View>(null);
  return (
    <Sheet
      visible={visible && room !== null}
      onClose={onClose}
      title={room ? `Room ${room.room_number}` : 'Room'}
      subtitle={room ? `Block ${room.block} · ${bedsText(room)}` : undefined}
      detents={['large']}
      opener={opener}
    >
      {room ? <RoomBody room={room} localPhotos={localPhotos} busy={busy} actions={actions} addStaffRef={addStaffRef} /> : null}
    </Sheet>
  );
}

function RoomBody({
  room,
  localPhotos,
  busy,
  actions,
  addStaffRef,
}: {
  room: Room;
  localPhotos: readonly LocalPhoto[];
  busy: boolean;
  actions: RoomSheetActions;
  /** The "Add occupant" button: the question about the person picked for the room returns screen reader focus to it. */
  addStaffRef: React.RefObject<View | null>;
}) {
  const { space } = useTheme();
  const online = useIsOnline();
  const deleteRef = useRef<View>(null);
  const blocked = busy || !online;
  const full = isFull(room);
  const occupied = room.occupants.length > 0;
  const mine = localPhotos.filter((photo) => photo.roomId === room.id);
  // The room's photos are files on the portal, which serves them to signed-in people only: each gets the person's headers.
  const photos = usePortalPhotos(stripPhotos(room, mine));

  return (
    <View testID="accommodation-room-sheet" style={{ gap: space.xl, paddingBottom: space.xl }}>
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <BedDots filled={room.occupants.length} capacity={room.capacity} />
          <Text role="subhead" tone="muted" style={{ flex: 1 }} accessibilityLabel={`${roomLong(room)}, ${bedsText(room)}`}>
            {full ? 'Full' : `${room.capacity - room.occupants.length} free`}
          </Text>
        </View>
        {room.flag_label ? <Pill testID="accommodation-sheet-flag" icon="alert" tone="danger" label={room.flag_label} style={{ alignSelf: 'flex-start' }} /> : null}
        {!room.captain_enabled ? (
          <Text role="caption" tone="muted">
            {room.captain_exempt ? 'This room is exempt from the captain rotation.' : 'Rooms for one or two people have no captain.'}
          </Text>
        ) : null}
        {room.notes ? (
          <Text role="subhead" tone="muted" testID="accommodation-sheet-notes">
            {room.notes}
          </Text>
        ) : null}
      </View>

      <Section title="Occupants" aside={`${room.occupants.length} of ${room.capacity}`}>
        {occupied ? (
          <Card testID="accommodation-occupants" separatorInset={16}>
            {room.occupants.map((occupant) => (
              <OccupantRow
                key={occupant.assignment_id}
                occupant={occupant}
                captainsEnabled={room.captain_enabled}
                disabled={blocked}
                onRemove={(who, opener) => actions.onRemove(room, who, opener)}
                onMakeCaptain={(who, opener) => actions.onMakeCaptain(room, who, opener)}
                onRemoveCaptain={(who, opener) => actions.onRemoveCaptain(room, who, opener)}
              />
            ))}
          </Card>
        ) : (
          <Text role="subhead" tone="muted" testID="accommodation-empty-room">
            Empty room. Nobody lives here yet.
          </Text>
        )}
        {full ? (
          <Text role="caption" tone="muted" style={{ marginTop: space.sm }} testID="accommodation-full-note">
            This room is full. Remove someone to make space.
          </Text>
        ) : (
          <View style={{ gap: space.sm, marginTop: space.md }}>
            <Button
              ref={addStaffRef}
              testID="accommodation-add-staff"
              label="Add occupant"
              icon="plus"
              block
              disabled={blocked}
              onPress={() => actions.onAddStaff(room, addStaffRef)}
            />
            <Button
              testID="accommodation-add-guest"
              label="Add an external guest"
              variant="secondary"
              block
              disabled={blocked}
              onPress={() => actions.onAddGuest(room)}
            />
          </View>
        )}
      </Section>

      <Section title="Photos" aside="Visible for a week">
        <PhotoStrip
          testID="accommodation-photos"
          photos={photos}
          maxBytes={MAX_PHOTO_BYTES}
          tooLargeMessage={photoTooLargeSentence()}
          onAdd={blocked ? undefined : (image) => actions.onPhotoAdd(room, image)}
          onRemove={(photo) => {
            if (photo.id.startsWith('local-')) actions.onPhotoDrop(photo.id);
            else {
              const found = room.photos.find((item) => `photo-${item.id}` === photo.id);
              if (found) actions.onPhotoRemove(room, found);
            }
          }}
          onRetry={(photo) => actions.onPhotoRetry(room, photo.id)}
          readOnly={false}
        />
        {!online ? (
          <Text role="caption" tone="muted">
            Photos need a connection.
          </Text>
        ) : null}
      </Section>

      <View style={{ gap: space.sm }}>
        <Button
          testID="accommodation-flag"
          label={room.flag_label ? 'Edit or remove the flag' : 'Flag this room'}
          icon="alert"
          variant="secondary"
          block
          disabled={blocked}
          onPress={() => actions.onFlag(room)}
        />
        <Button testID="accommodation-edit" label="Edit room" icon="pencil" variant="secondary" block disabled={blocked} onPress={() => actions.onEdit(room)} />
        <Button
          ref={deleteRef}
          testID="accommodation-delete"
          label="Delete room"
          variant="danger"
          block
          disabled={blocked || occupied}
          onPress={() => actions.onDelete(room, deleteRef)}
        />
        {occupied ? (
          <Text role="caption" tone="muted">
            Move the occupants out before deleting this room.
          </Text>
        ) : null}
      </View>
    </View>
  );
}
