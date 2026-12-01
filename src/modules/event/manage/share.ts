/**
 * "Share link" (EVT-15): hands an event's public registration link to the phone's share sheet. `expo-sharing` only shares files,
 * so this uses the share sheet of React Native, which also has "Copy" on both platforms. iOS takes the words and the link as two
 * items (so the link is a link and is not said twice); Android takes one text with both.
 *
 * The link is passed on and kept nowhere: not logged, not stored.
 */
import { Platform, Share } from 'react-native';

/** `shared`: the sheet opened (whatever the person then did). `failed`: the phone could not open it. */
export type ShareOutcome = 'shared' | 'failed';

/** True for a link the share sheet can take: a web address. */
export function isShareableLink(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^https?:\/\/\S+$/i.test(url.trim());
}

/** The words next to the link: "Beach football: sign up here". */
export function shareMessage(eventName: string): string {
  const name = eventName.trim();
  return name === '' ? 'Sign up for this event' : `${name}: sign up here`;
}

export async function shareEventLink(eventName: string, url: string): Promise<ShareOutcome> {
  const link = url.trim();
  const message = shareMessage(eventName);
  try {
    if (Platform.OS === 'ios') await Share.share({ message, url: link });
    else await Share.share({ title: eventName.trim() || 'Event', message: `${message} ${link}` });
    return 'shared';
  } catch {
    return 'failed';
  }
}
