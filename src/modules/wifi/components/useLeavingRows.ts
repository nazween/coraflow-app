import { useCallback, useState } from 'react';

import type { WifiDevice } from '../types';

export interface DeviceRowState {
  device: WifiDevice;
  /** The device is no longer in the answer: its row folds away and is then dropped. */
  leaving: boolean;
}

/**
 * Merges a new list into the rows on screen. A device that is still listed is shown as it is now; one that vanished stays for
 * one more moment, marked `leaving`, in the place it had, so that its row can fold away instead of jumping out.
 */
export function mergeRows(previous: readonly DeviceRowState[], next: readonly WifiDevice[]): DeviceRowState[] {
  const nextKeys = new Set(next.map((device) => device.key));
  const rows: DeviceRowState[] = next.map((device) => ({ device, leaving: false }));
  previous.forEach((row, index) => {
    if (!nextKeys.has(row.device.key)) rows.splice(Math.min(index, rows.length), 0, { device: row.device, leaving: true });
  });
  return rows;
}

/**
 * The rows of the device list, with the ones that just left still present until their fold has ended (`drop`). The merge is
 * done while rendering, so there is no frame in which the row has already gone and its fold has not started.
 */
export function useLeavingRows(devices: readonly WifiDevice[]): { rows: DeviceRowState[]; drop: (key: string) => void } {
  const [rows, setRows] = useState<DeviceRowState[]>(() => devices.map((device) => ({ device, leaving: false })));
  const [seen, setSeen] = useState<readonly WifiDevice[]>(devices);

  let current = rows;
  if (seen !== devices) {
    current = mergeRows(rows, devices);
    setSeen(devices);
    setRows(current);
  }

  const drop = useCallback((key: string) => {
    setRows((existing) => existing.filter((row) => !(row.leaving && row.device.key === key)));
  }, []);

  return { rows: current, drop };
}
