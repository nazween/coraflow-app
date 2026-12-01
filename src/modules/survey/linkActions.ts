/**
 * What the Link sheet does with a survey link's address. This is the only file that hands the address to the phone, and it
 * hands it to exactly two things: the system share sheet and the system browser. It never calls the address itself, never
 * puts it in a web view, and never sends the API client's token, device id or any other header to it: people answer on that
 * page without signing in, and the whole point of the module's privacy rules is that the signed-in session never touches it.
 */
import { Linking, Share } from 'react-native';

/**
 * Puts the address where the person can copy it. `expo-clipboard` is not installed in this build (master plan 9.1 lists no
 * clipboard package), so the address goes to the system share sheet, which has a "Copy" action on both platforms. When the
 * package is added, only this function changes:
 *
 *     import * as Clipboard from 'expo-clipboard';
 *     export async function copyLink(url: string) { await Clipboard.setStringAsync(url); return 'copied'; }
 */
export async function copyLink(url: string): Promise<'copied' | 'shared' | 'failed'> {
  try {
    await Share.share({ message: url });
    return 'shared';
  } catch {
    return 'failed';
  }
}

/** Opens the share sheet with a line that names the department and the address, ready to send to a group. */
export async function shareLink(name: string, url: string): Promise<'shared' | 'failed'> {
  try {
    await Share.share({ title: `${name} survey`, message: `${name} survey: ${url}` });
    return 'shared';
  } catch {
    return 'failed';
  }
}

/** Opens the address in the phone's own browser. Resolves false when the phone could not open it. */
export async function openInBrowser(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
