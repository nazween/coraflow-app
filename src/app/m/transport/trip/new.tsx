import { useLocalSearchParams } from 'expo-router';

import { TripFormScreen } from '@/modules/transport/screens/TripFormScreen';

/**
 * /m/transport/trip/new: a new trip. `?date=YYYY-MM-DD` is the day it starts on (today without it), `?month=YYYY-MM` the month it
 * belongs to, and `?from=<outbox entry>` a trip the server refused, opened to be fixed and sent again. The screen is in
 * src/modules/transport.
 */
export default function NewTripRoute() {
  const { date, month, from } = useLocalSearchParams<{ date?: string | string[]; month?: string | string[]; from?: string | string[] }>();
  return <TripFormScreen date={date} month={month} from={from} />;
}
