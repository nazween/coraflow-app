import { Share } from 'react-native';

/**
 * The one place this module hands text to the phone's clipboard path.
 *
 * `expo-clipboard` is not installed in this build (master plan 9.1 lists no clipboard package), so the text goes to the
 * system share sheet, which has a "Copy" action on both platforms. When the package is added (the orchestrator does that
 * between groups), only this function changes:
 *
 *     import * as Clipboard from 'expo-clipboard';
 *     export async function copyText(text: string) { await Clipboard.setStringAsync(text); return 'copied'; }
 *
 * The text is passed on and kept nowhere: not logged, not stored.
 */
export async function copyText(text: string): Promise<'copied' | 'shared' | 'failed'> {
  try {
    await Share.share({ message: text });
    return 'shared';
  } catch {
    return 'failed';
  }
}
