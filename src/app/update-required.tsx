import { UpdateRequiredScreen } from '@/features/shell/UpdateRequiredScreen';

/** /update-required: the installed version is below the server's minimum. There is no way past it. */
export default function UpdateRequiredRoute() {
  return <UpdateRequiredScreen />;
}
