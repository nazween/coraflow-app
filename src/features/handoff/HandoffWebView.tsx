import React, { useCallback, useRef, useSyncExternalStore } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

import { getRequest, subscribe } from './bridge';
import { isMigrateAnswer, isMigratePage, isSameOrigin } from './page';
import { handoffUserAgent } from './userAgent';

/**
 * Posts the text of the page to the app: document.body.innerText, cut to a size no real answer reaches. For the
 * portal's JSON answer that text is the JSON itself. The trailing `true;` is what iOS wants from injected code.
 */
export const INJECTED_JAVASCRIPT = `(function () {
  try {
    var text = document.body ? document.body.innerText : '';
    window.ReactNativeWebView.postMessage(String(text).slice(0, 4096));
  } catch (e) {}
})();
true;`;

export interface HandoffWebViewProps {
  /** The migrate URL, on the portal. Only pages of this origin are loaded or believed. */
  url: string;
  /** Added to the system user agent. Must contain "CoraFlowSignin/3". */
  userAgent: string;
  /**
   * Called once: with the portal's answer, with the text of another portal page the load was sent to (for example
   * the login page), or with null when the load fails or leaves the portal.
   */
  onResult: (text: string | null) => void;
}

/**
 * The hidden web view of the launch hand-off. It loads the migrate URL on the default data store (the one the
 * old wrapper's cookies live in), reads the page through injected JavaScript and reports the text once.
 *
 * Nothing of the portal is ever shown: the view is one transparent pixel, ignored by touches and by VoiceOver,
 * and whoever mounts it removes it as soon as onResult has been called. It follows no link out of the portal:
 * a navigation to another origin ends the hand-off (null) instead of loading, and a message that does not come
 * from the portal's origin is ignored. The text is passed on as it is and never logged here.
 *
 * The portal answers {"code": null} with status 200 even without a session, so a redirect to the login page is
 * not expected; if one happens anyway, that page is reported at once and the caller reads it as "no code".
 *
 * There is one chance per install, so a page that is not yet the answer does not end it: a challenge or error page
 * served at the migrate URL itself (for example a bot check on mobile data, or an HTTP error) is ignored, and a
 * later clean load of the same URL still counts. If none comes, the caller's 8-second limit ends the run. This
 * matches the probe (src/features/probe/HandoffProbe.tsx), which also waits past HTTP errors. A load that fails
 * outright (no network) ends it at once.
 */
export function HandoffWebView({ url, userAgent, onResult }: HandoffWebViewProps) {
  const done = useRef(false);

  const finish = useCallback(
    (text: string | null) => {
      if (done.current) return;
      done.current = true;
      onResult(text);
    },
    [onResult],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const { data, url: from } = event.nativeEvent;
      if (!isSameOrigin(from, url)) return;
      if (typeof data !== 'string') return;
      // A challenge or error page at the migrate URL may still be followed by the real answer: keep waiting.
      if (isMigratePage(from, url) && !isMigrateAnswer(data)) return;
      finish(data);
    },
    [finish, url],
  );

  const onShouldStartLoadWithRequest = useCallback(
    (request: ShouldStartLoadRequest) => {
      if (isSameOrigin(request.url, url)) return true;
      // The web view's own blank pages are not a leave.
      if (/^about:/i.test(request.url)) return true;
      if (request.isTopFrame !== false) finish(null);
      return false;
    },
    [finish, url],
  );

  // A failed load (no network, DNS, TLS) will not be followed by a better one: end at once.
  const onError = useCallback(() => finish(null), [finish]);

  return (
    <WebView
      testID="handoff-webview"
      source={{ uri: url }}
      // The old wrapper's cookies are in the default data store; sharing them is the whole point.
      sharedCookiesEnabled
      incognito={false}
      applicationNameForUserAgent={userAgent}
      injectedJavaScript={INJECTED_JAVASCRIPT}
      onMessage={onMessage}
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      onError={onError}
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      // react-native-webview wraps the native view in a flex: 1 container, which would take the free height.
      containerStyle={styles.hidden}
      style={styles.hidden}
    />
  );
}

/**
 * Mount this once, anywhere in the tree that is alive during boot (the root layout, or the /handoff route). It
 * renders nothing until the hand-off asks for a page, shows the hidden web view while that page is loading, and
 * unmounts it again the moment the page is read, fails or times out.
 */
export function HandoffHost() {
  const request = useSyncExternalStore(subscribe, getRequest, getRequest);
  if (!request) return null;
  return <HandoffWebView key={request.id} url={request.url} userAgent={handoffUserAgent()} onResult={request.settle} />;
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
