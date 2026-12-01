import { useLocalSearchParams } from 'expo-router';

import { EntryFormScreen } from '@/modules/calendar/screens/EntryFormScreen';

/** /m/calendar/new: a new entry. `?date=YYYY-MM-DD` is the day it is on. */
export default function CalendarNewRoute() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  return <EntryFormScreen intent="create" date={date} />;
}
