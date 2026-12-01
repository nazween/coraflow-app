import { Share } from 'react-native';

/**
 * The one place this module hands the code to the phone's clipboard.
 *
 * `expo-clipboard` is not installed in this build (master plan 9.1 lists no clipboard package, and the Wave A contract notes
 * section 2 asks the orchestrator to add it between groups). Until then the code goes to the system share sheet, which has a
 * "Copy" action on both platforms, and the answer is 'shared', so the screen does not claim it was copied. When the package is
 * added, only this function changes:
 *
 *     import * as Clipboard from 'expo-clipboard';
 *     export async function copyText(text: string) { await Clipboard.setStringAsync(text); return 'copied'; }
 *
 * and the "Copied" label, the success haptic and the "Code copied" toast switch on by themselves.
 *
 * The code is passed on and kept nowhere: not logged, not stored.
 */
export type CopyResult = 'copied' | 'shared' | 'failed';

export async function copyText(text: string): Promise<CopyResult> {
  try {
    await Share.share({ message: text });
    return 'shared';
  } catch {
    return 'failed';
  }
}
