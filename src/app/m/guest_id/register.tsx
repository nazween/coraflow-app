import { RegisterRouteScreen } from '@/modules/guest_id/screens/RegisterRouteScreen';

/**
 * /m/guest_id/register: register the phone again (from "Register again" on the refused screen). The screen applies the entry
 * screen's gates (shared phone, access) and shows the form only for a phone with no registration or a refused one. When the
 * code is right it returns to the entry screen, which then shows the Waiting state.
 */
export default function GuestIdRegisterRoute() {
  return <RegisterRouteScreen />;
}
