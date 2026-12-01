import { useLocalSearchParams } from 'expo-router';

import { ReviewScreen } from '@/modules/attendance/review/screens/ReviewScreen';
import { sheetIdOf } from '@/modules/attendance/sheets/hooks';

/** /m/attendance/review/[id]: HOD sign-off or HR return. A parameter that is not a number is a missing sheet. */
export default function AttendanceReviewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReviewScreen id={sheetIdOf(id)} />;
}
