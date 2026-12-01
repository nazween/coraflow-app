/**
 * The User-Agent of the web-mode screen (the rollback to the website inside the app).
 *
 * It must contain "CoraFlow" and must NOT contain "CoraFlowSignin/". The portal's SocialFlow::isAppWrapper() is TRUE
 * for a user agent that contains "CoraFlow" without the sign-in marker, so the web login treats this view exactly like
 * the old wrapper app and hides the new-app Google, Apple and passkey buttons (their PKCE flow ends in coraflow://signin
 * and cannot finish inside a web view). With the marker isAppWrapper() would be false and the buttons would show.
 * The API client's own agent (`CoraFlow/<v> (<os>; build <n>) CoraFlowSignin/3`) is a different string on purpose.
 */
import { env } from '@/env';

export interface WebUserAgentInput {
  appVersion: string;
  platform: 'ios' | 'android';
  buildNumber: string;
}

/** `CoraFlow/<version> (<ios|android>; build <n>; web)` */
export function buildWebUserAgent(input: WebUserAgentInput): string {
  return `CoraFlow/${input.appVersion} (${input.platform}; build ${input.buildNumber}; web)`;
}

/** The one string the web-mode screen sends. A test pins its format. */
export const WEB_MODE_USER_AGENT: string = buildWebUserAgent(env);
