import React from 'react';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Card, EmptyState, ErrorState, ForbiddenState, Group, NavBar, OfflineBanner, Screen, SkeletonRow, type ErrorLike } from '@/ui';

import { useBlockScreenCapture, useGo, useGoBack } from '../../shared';
import { BirthdayRow } from '../components/BirthdayRow';
import { useHodBirthdays } from '../hooks';
import { HOD_HOME, hodProfileRoute } from '../routes';
import { BIRTHDAYS_EMPTY_MESSAGE, BIRTHDAYS_EMPTY_TITLE } from '../schemas';

function statusOf(error: unknown): number {
  return typeof error === 'object' && error !== null ? ((error as ErrorLike).status ?? 0) : 0;
}

/**
 * `/m/employee/hod/birthdays` (EMP-11): the department's birthdays this month and next, soonest first. Each row has the photo,
 * the name, the position, "turns 31" (when the server could read the year) and the date with the days left. A push of type
 * `birthday_reminder` opens this screen. Pressing a row opens that person's profile.
 */
export function BirthdaysScreen() {
  useBlockScreenCapture();
  const go = useGo();
  const goBack = useGoBack(HOD_HOME);
  const online = useIsOnline();
  const hod = useCan('employee.hod');
  const query = useHodBirthdays(hod);
  const birthdays = query.data;

  const back = { icon: 'chev-l' as const, label: 'Back', onPress: goBack };

  const body = (() => {
    if (!hod || (query.isError && birthdays === undefined && statusOf(query.error) === 403)) {
      return <ForbiddenState testID="hod-forbidden" />;
    }
    if (birthdays === undefined) {
      if (query.isError) {
        return (
          <ErrorState
            testID="birthdays-error"
            title="Couldn't load birthdays"
            error={query.error as ErrorLike}
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
          />
        );
      }
      return <SkeletonRow testID="birthdays-skeleton" count={5} leading="circle" card />;
    }
    if (birthdays.length === 0) {
      return <EmptyState testID="birthdays-empty" title={BIRTHDAYS_EMPTY_TITLE} message={BIRTHDAYS_EMPTY_MESSAGE} icon="cal" tone="sand" />;
    }
    return (
      <Group>
        <Card testID="birthdays-list" separatorInset={72}>
          {birthdays.map((birthday) => (
            <BirthdayRow key={birthday.id} birthday={birthday} onPress={() => go(hodProfileRoute(birthday.id))} />
          ))}
        </Card>
      </Group>
    );
  })();

  return (
    <Screen
      testID="birthdays-screen"
      onRefresh={hod ? () => query.refetch() : undefined}
      navBar={<NavBar title="Birthdays" leading={back} />}
    >
      {!online ? <OfflineBanner status="offline" /> : null}
      {body}
    </Screen>
  );
}
