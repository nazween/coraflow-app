import { buildUserAgent } from '@/lib/api/config';
import { env } from '@/env';

/**
 * The user agent the hidden web view adds to its own: the same `CoraFlow/<version> (<ios|android>; build <n>)
 * CoraFlowSignin/3` the API client sends. The portal gives a hand-off code only to a user agent that contains
 * "CoraFlowSignin/", so a link opened in a browser never gets one.
 *
 * It is passed as applicationNameForUserAgent, which APPENDS to the system's own web view agent (on iOS and on
 * Android), so the page still sees an ordinary mobile browser agent in front of it. It is read from the API
 * client's configuration when that is set up, and from the build facts otherwise.
 */
export function handoffUserAgent(): string {
  try {
    return buildUserAgent();
  } catch {
    return `CoraFlow/${env.appVersion} (${env.platform}; build ${env.buildNumber}) CoraFlowSignin/3`;
  }
}
