import { GateScreen } from '@/modules/guest_id/screens/GateScreen';

/** /m/guest_id: Guest ID. It shows the step this phone is in (register, enter the code, waiting, refused) or the guests. */
export default function GuestIdRoute() {
  return <GateScreen />;
}
