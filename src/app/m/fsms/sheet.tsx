import { useLocalSearchParams } from 'expo-router';

import { idParam, monthParam, tileParam } from '@/modules/fsms/board/hooks';
import { SheetScreen } from '@/modules/fsms/board/screens/SheetScreen';

/** /m/fsms/sheet?outlet=&tile=&month=: the monthly sheet of one tile, a table that scrolls sideways. */
export default function FsmsSheetRoute() {
  const { outlet, tile, month } = useLocalSearchParams<{ outlet?: string | string[]; tile?: string | string[]; month?: string | string[] }>();
  return <SheetScreen outlet={idParam(outlet)} tile={tileParam(tile)} month={monthParam(month)} />;
}
