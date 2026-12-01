import { TabRoute } from '@/features/shell/TabRoute';

/** The feed tab: the module that fills the `feed` slot, or a "Coming in this build soon" placeholder. */
export default function FeedTab() {
  return <TabRoute slot="feed" />;
}
