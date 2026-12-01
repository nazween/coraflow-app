import React, { useState } from 'react';
import { View } from 'react-native';

import { StatGrid } from '@/features/opskit';
import { formatLong } from '@/features/datetime';

import { Banner, Card, EmptyState, Group, NavBar, Pill, Row, Section, Segmented, SkeletonRow, useTheme } from '@/ui';

import { AdminBoard, BACK, BoardWaiting } from '../components/AdminScreen';
import { DayStepper } from '../components/DayStepper';
import { logStateLook } from '../components/StatusPills';
import { useAdminAllowed, useLogStatus } from '../hooks';
import { dayOf, open, visitRoute } from '../navigation';
import { logRoomTitle, logStatusSentence, roomsToLog, type LogAttendant, type LogRoom, type LogStatus, type Slot } from '../schemas';

export interface LogStatusScreenProps {
  /** `?date=YYYY-MM-DD`: the day. Anything else, or nothing, is the service day. */
  date?: string | string[] | null;
  /** `?slot=morning|evening`: the service. Anything else, or nothing, is the one whose cut-off has not passed. */
  slot?: string | string[] | null;
}

const SLOT_LABEL: Record<Slot, string> = { morning: 'Morning', evening: 'Evening' };

function first(value: string | string[] | null | undefined): string | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/** One attendant of the board: who it is, how many rooms are logged, and the rooms still to log. */
function AttendantCard({ attendant, index, cutoff }: { attendant: LogAttendant; index: number; cutoff: string }) {
  const rooms = roomsToLog(attendant);
  const name = `${attendant.name}${attendant.id === null ? ' (not a portal user)' : ''}`;
  return (
    <Card testID={`hk-admin-log-attendant-${index}`}>
      <Row
        icon="people"
        title={attendant.name}
        subtitle={attendant.id === null ? 'Not a portal user' : undefined}
        value={`${attendant.logged} of ${attendant.total} logged`}
        accessibilityLabel={`${name}, ${attendant.logged} of ${attendant.total} rooms logged, ${rooms.length} still to log.`}
      />
      {rooms.map((room: LogRoom) => {
        const look = logStateLook(room.state);
        // "Never logged" is the pill's own word; the other two say when.
        const title = room.state === 'never' ? null : logRoomTitle(room, cutoff);
        const visitId = room.visit_id;
        return (
          <Row
            key={room.room_no}
            testID={`hk-admin-log-room-${room.room_no}`}
            icon="bed"
            title={`Room ${room.room_no}`}
            subtitle={title ?? undefined}
            trailing={<Pill label={look.label} icon={look.icon} tone={look.tone} />}
            onPress={visitId !== null ? () => open(visitRoute(visitId)) : undefined}
            accessibilityLabel={`Room ${room.room_no}, ${look.label}.${title ? ` ${title}.` : ''}${visitId !== null ? ' Opens the visit.' : ''}`}
          />
        );
      })}
    </Card>
  );
}

/**
 * `/m/hk/admin/log-status` (HK-22): who has logged their rooms for one date and service, with the cut-off and whether it is final. The
 * log notices and summaries of the portal open it with `?date=&slot=`; without them the server picks the service day and the service
 * whose cut-off has not passed. The attendants with the most rooms not logged come first; a room that has a visit opens it in the editor.
 *
 * The day and the service stay on screen while another answer is on its way, so a step never moves the controls under the finger.
 *
 * States: a skeleton with the footprint of the cards; "Every room is logged"; a day whose room list is missing; the error with "Try
 * again"; offline (the figures stay); and forbidden without `hk.admin` or on a 403.
 */
export function LogStatusScreen({ date, slot }: LogStatusScreenProps = {}) {
  const { space } = useTheme();
  const allowed = useAdminAllowed();
  const [pickedDate, setPickedDate] = useState<string | null>(() => dayOf(first(date)));
  const [pickedSlot, setPickedSlot] = useState<Slot | null>(() => {
    const value = first(slot);
    return value === 'morning' || value === 'evening' ? value : null;
  });
  const query = useLogStatus(pickedDate, pickedSlot, allowed);
  // The day and the service on screen: the ones that were picked, else the ones the server answered.
  const shownDate = pickedDate ?? query.data?.date ?? null;
  const shownSlot: Slot = pickedSlot ?? query.data?.slot ?? 'morning';
  const picked = pickedDate !== null || pickedSlot !== null;
  const backToNow = () => {
    setPickedDate(null);
    setPickedSlot(null);
  };
  const navBar = <NavBar testID="hk-admin-log-nav" title="Log status" largeTitle leading={BACK} />;

  // The controls always sit at the same place in the tree: a step never unmounts them under the finger.
  const controls = (
    <Group>
      <DayStepper testID="hk-admin-log-date" value={shownDate} onChange={setPickedDate} onReset={picked ? backToNow : undefined} resetLabel="Now" />
      <View style={{ height: space.md }} />
      <Segmented
        testID="hk-admin-log-slot"
        accessibilityLabel="Service"
        options={[
          { value: 'morning', label: SLOT_LABEL.morning },
          { value: 'evening', label: SLOT_LABEL.evening },
        ]}
        value={shownSlot}
        onChange={(value) => setPickedSlot(value as Slot)}
      />
    </Group>
  );

  return (
    <AdminBoard
      testID="hk-admin-log"
      navBar={navBar}
      allowed={allowed}
      query={query}
      errorTitle="Couldn't load the log status"
      controls={controls}
      waiting={(mode) => (
        <BoardWaiting
          query={query}
          testID="hk-admin-log"
          title="Couldn't load the log status"
          mode={mode}
          skeleton={<SkeletonRow count={4} card lines={2} accessibilityLabel="Loading the attendants" />}
        />
      )}
    >
      {(status: LogStatus) => {
        const board = status.status;
        const behind = board ? board.attendants.filter((attendant) => attendant.logged < attendant.total) : [];
        const done = board ? board.attendants.filter((attendant) => attendant.total > 0 && attendant.logged === attendant.total) : [];
        const counts = board?.counts;
        const day = status.date ? formatLong(status.date) : '';
        return (
          <View>
            <Group>
              <Banner
                testID="hk-admin-log-sentence"
                tone={status.is_final ? 'ok' : 'warn'}
                icon={status.is_final ? 'check-circle' : 'clock'}
                title={`${SLOT_LABEL[status.slot]} service${day ? `, ${day}` : ''}`}
                message={logStatusSentence(status)}
              />
            </Group>

            {board === null || counts === undefined ? (
              <Group>
                <Banner testID="hk-admin-log-missing" tone="warn" icon="alert" title="The room list for this day is not available." message="It comes from the TV board, and is kept from the day's first reminder." />
              </Group>
            ) : (
              <>
                <Group>
                  <StatGrid
                    testID="hk-admin-log-counts"
                    items={[
                      { label: 'Logged', value: counts.logged, caption: `of ${counts.total} rooms` },
                      { label: 'In progress', value: counts.open },
                      { label: 'Never logged', value: counts.never },
                      { label: 'Closed automatically', value: counts.auto },
                    ]}
                  />
                </Group>
                {behind.length === 0 ? (
                  <Group>
                    <EmptyState testID="hk-admin-log-done" icon="check-circle" title="Every room is logged" message={`Every room of the ${status.slot} service is logged.`} />
                  </Group>
                ) : (
                  <Group>
                    <Section title="Still to log" aside={`${behind.length} of ${board.attendants.length} attendants`}>
                      {behind.map((attendant, index) => (
                        <AttendantCard key={`${attendant.name}-${index}`} attendant={attendant} index={index} cutoff={status.cutoff} />
                      ))}
                    </Section>
                  </Group>
                )}
                {done.length > 0 ? (
                  <Group>
                    <Section title="Logged every room" aside={`${done.length} ${done.length === 1 ? 'attendant' : 'attendants'}`}>
                      <Card testID="hk-admin-log-complete">
                        {done.map((attendant, index) => (
                          <Row
                            key={`${attendant.name}-${index}`}
                            icon="check-circle"
                            iconTone="teal"
                            title={attendant.name}
                            value={`${attendant.logged} of ${attendant.total} logged`}
                            accessibilityLabel={`${attendant.name}, every room logged, ${attendant.total} of ${attendant.total}.`}
                          />
                        ))}
                      </Card>
                    </Section>
                  </Group>
                ) : null}
              </>
            )}
          </View>
        );
      }}
    </AdminBoard>
  );
}
