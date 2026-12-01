import { TabRoute } from '@/features/shell/TabRoute';

/** The inbox tab: the module that fills the `inbox` slot, or a "Coming in this build soon" placeholder. */
export default function InboxTab() {
  return <TabRoute slot="inbox" />;
}
