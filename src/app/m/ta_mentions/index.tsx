import { LogMentionsScreen } from '@/modules/ta_mentions/screens/LogMentionsScreen';

/**
 * /m/ta_mentions: the log form (month, period label, people and counts), for people who may log; anybody else is sent
 * to My mentions. The website's /tripadvisor-mentions opens here. The screen is in src/modules/ta_mentions.
 */
export default function TaMentionsIndexRoute() {
  return <LogMentionsScreen />;
}
