import { useLocalSearchParams } from 'expo-router';

import { sheetIdOf } from '@/modules/attendance/sheets/hooks';
import { SheetScreen } from '@/modules/attendance/sheets/screens/SheetScreen';

/** /m/attendance/[id]: one sheet. A parameter that is not a number is a missing sheet. The screen is in src/modules/attendance. */
export default function AttendanceSheetRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SheetScreen id={sheetIdOf(id)} />;
}
