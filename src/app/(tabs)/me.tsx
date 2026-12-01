import { TabRoute } from '@/features/shell/TabRoute';

/** The me tab: the module that fills the `me` slot, or a "Coming in this build soon" placeholder. */
export default function MeTab() {
  return <TabRoute slot="me" />;
}
