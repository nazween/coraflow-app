import { TripFormScreen } from '@/modules/trip/manage/screens/TripFormScreen';

/** /m/trip/new: the form of a new trip. The screen is in src/modules/trip/manage. */
export default function TripNewRoute() {
  return <TripFormScreen intent="create" />;
}
