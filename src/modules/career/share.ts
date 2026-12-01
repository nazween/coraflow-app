import { Platform, Share } from 'react-native';

/**
 * The two ways the job screen hands the public link to the phone. Both go through the system share sheet.
 *
 * `expo-sharing` only shares files, and `expo-clipboard` is not installed in this build (master plan 9.1 lists no clipboard
 * package), so "Copy link" opens the share sheet with the bare link: it has a "Copy" action on both platforms. When the
 * package is added (the orchestrator does that between groups), only `copyLink` changes:
 *
 *     import * as Clipboard from 'expo-clipboard';
 *     export async function copyLink(url: string) { await Clipboard.setStringAsync(url); return 'copied'; }
 *
 * The link is passed on and kept nowhere: not logged, not stored.
 */
export type HandOver = 'copied' | 'shared' | 'failed';

/** The bare link, so that "Copy" in the share sheet puts only the address on the clipboard. */
export async function copyLink(url: string): Promise<HandOver> {
  try {
    await Share.share({ message: url });
    return 'shared';
  } catch {
    return 'failed';
  }
}

/**
 * A short invitation with the link. iOS takes the words and the link as two items (so the link is a link and is not said
 * twice); Android takes one text with both.
 */
export async function shareLink(title: string, url: string): Promise<HandOver> {
  try {
    if (Platform.OS === 'ios') await Share.share({ message: title, url });
    else await Share.share({ title, message: `${title}: ${url}` });
    return 'shared';
  } catch {
    return 'failed';
  }
}
