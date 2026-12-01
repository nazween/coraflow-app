import { MinibarBoardScreen } from '@/modules/hk/minibar/screens/MinibarBoardScreen';

/**
 * /m/hk/minibar: the Minibar board of the service day. A Minibar attendant lands here from /m/hk, and the website's
 * /housekeeping/minibar link opens it.
 */
export default function HousekeepingMinibarRoute() {
  return <MinibarBoardScreen />;
}
