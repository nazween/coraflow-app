import { MyMentionsScreen } from '@/modules/ta_mentions/screens/MyMentionsScreen';

/**
 * /m/ta_mentions/mine: the signed-in person's own mentions, for everybody who is signed in. The Home tile and the
 * website's /tripadvisor-mentions/my-history open here.
 */
export default function TaMentionsMineRoute() {
  return <MyMentionsScreen />;
}
