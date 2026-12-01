import { useId } from 'react';
import { usePreventScreenCapture } from 'expo-screen-capture';

/**
 * Blocks screenshots and screen recording while the calling screen or sheet is mounted. Every mounted instance gets its own
 * key: expo-screen-capture keeps the keys in one set and allows capture again as soon as the set is empty, so with one shared
 * key the sheet closing would let capture through while the list underneath is still on screen.
 */
export function useBlockScreenCapture(): void {
  const id = useId();
  usePreventScreenCapture(`guest_id_devices:${id}`);
}
