/**
 * What other modules may take from WiFi access. Home's WiFi sheet reads the code through `useWifi()` so that the code is fetched,
 * kept and wiped by this module's rules, and never copies it anywhere else.
 */
export { useWifi, pollInterval } from './useWifi';
export type { UseWifi, UseWifiOptions } from './useWifi';
export { wifiKeys, wifiDetailKey, wifiRequestsKey, wifiNoticeKeys } from './keys';
export { MASKED_CODE, WIFI_CODE_STARTS_HIDDEN } from './constants';
export { copyText } from './copy';
export type { CopyResult } from './copy';
export { spokenCode } from './format';
export type { WifiCodeView, WifiDevice, WifiState, WifiStatus } from './types';
