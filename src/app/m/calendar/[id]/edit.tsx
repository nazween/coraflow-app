import { useLocalSearchParams } from 'expo-router';

import { EntryFormScreen } from '@/modules/calendar/screens/EntryFormScreen';

/** /m/calendar/[id]/edit: change an entry. The screen is in src/modules/calendar. */
export default function CalendarEditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EntryFormScreen intent="edit" id={id} />;
}
