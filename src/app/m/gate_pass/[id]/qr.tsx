import { useLocalSearchParams } from 'expo-router';

import { QrScreen } from '@/modules/gate_pass/screens/QrScreen';

/** /m/gate_pass/{id}/qr: the codes of the two forms the receiver signs. The screen is in src/modules/gate_pass. */
export default function GatePassQrRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <QrScreen id={Array.isArray(id) ? id[0] : id} />;
}
