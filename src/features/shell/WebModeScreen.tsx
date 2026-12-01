import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation } from 'react-native-webview';

import { env } from '@/env';
import { getSession, hasSession, signOut } from '@/lib/auth';
import { EmptyState } from '@/ui/feedback/EmptyState';
import { confirm } from '@/ui/overlays/confirm';
import { Button } from '@/ui/primitives/Button';
import { Spinner } from '@/ui/primitives/Spinner';
import { Text } from '@/ui/primitives/Text';
import { useTheme } from '@/ui/theme';

import { WEB_MODE_USER_AGENT } from './webUserAgent';

/** Where the web view starts: the portal's own login page. */
export function webLoginUrl(webBase: string = env.webBase): string {
  return `${webBase}/login`;
}

export function webLogoutUrl(webBase: string = env.webBase): string {
  return `${webBase}/logout`;
}

function originOf(url: string): string | null {
  const match = /^(https?):\/\/([^/?#]+)/i.exec(url);
  return match ? `${match[1].toLowerCase()}://${match[2].toLowerCase()}` : null;
}

/**
 * Whether the web view may load a URL itself. The portal's own pages load inside it; a link to anywhere else (another
 * website, a phone number, a mail address, WhatsApp) is handed to the phone, so the portal's session is never
 * shown to, or captured by, a page of someone else.
 */
export function decideNavigation(url: string, webBase: string = env.webBase): 'allow' | 'external' {
  if (url === 'about:blank') return 'allow';
  const origin = originOf(url);
  return origin !== null && origin === originOf(webBase) ? 'allow' : 'external';
}

export interface WebModeScreenProps {
  /** Tests pass a smaller base. */
  webBase?: string;
  /** Opens a link outside the app. Defaults to `Linking.openURL`. */
  openExternal?: (url: string) => Promise<unknown>;
}

/**
 * The website inside the app (parity AUTH-14, `settings.mode` "web"): the emergency way back when the native app must be
 * switched off from the server. The portal opens full screen with the user agent `CoraFlow/<v> (<os>; build <n>; web)`,
 * which has no sign-in marker, so the portal treats the view like the old wrapper app (see webUserAgent.ts).
 *
 * The view is not persistent: it keeps no cookies or cache between launches, so the website session of a person who was
 * handed over from the old app (which can sit in the default store of the web view on iOS) is never reused for the next
 * person. "Sign out" ends the native session if there is one, then loads the portal's logout page in a fresh view.
 */
export function WebModeScreen({ webBase = env.webBase, openExternal = (url) => Linking.openURL(url) }: WebModeScreenProps) {
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const view = useRef<WebView>(null);
  const [start, setStart] = useState(() => webLoginUrl(webBase));
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // The Android back button walks back through the website before it leaves the screen.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack) return false;
      view.current?.goBack();
      return true;
    });
    return () => subscription.remove();
  }, [canGoBack]);

  const reload = useCallback(() => {
    setFailed(false);
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);

  const signOutOfWeb = useCallback(async () => {
    if (leaving) return;
    const sure = await confirm({
      title: 'Sign out?',
      message: 'This signs you out of CoraFlow on this phone.',
      confirmLabel: 'Sign out',
      destructive: true,
    });
    if (!sure) return;
    setLeaving(true);
    try {
      // A native session may exist too (the phone was signed in before the switch to web mode).
      if (hasSession(getSession())) await signOut({ force: true });
    } catch {
      // The website session still ends below.
    }
    setStart(webLogoutUrl(webBase));
    setFailed(false);
    setLoading(true);
    setNonce((n) => n + 1);
    setLeaving(false);
  }, [leaving, webBase]);

  return (
    <View testID="web-mode-screen" style={[styles.screen, { backgroundColor: color.bg }]}>
      <View style={[styles.bar, { paddingTop: insets.top, borderBottomColor: color.sep }]}>
        <Text role="subhead" tone="muted" style={styles.barTitle}>
          CoraFlow on the web
        </Text>
        <Button testID="web-sign-out" label="Sign out" size="sm" variant="secondary" loading={leaving} onPress={() => void signOutOfWeb()} />
      </View>

      <View style={styles.body}>
        <WebView
          ref={view}
          key={nonce}
          testID="web-mode-view"
          source={{ uri: start }}
          userAgent={WEB_MODE_USER_AGENT}
          // No cookies or cache outlive the screen: see the note above.
          incognito
          sharedCookiesEnabled={false}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          originWhitelist={['https://*']}
          allowsBackForwardNavigationGestures
          onShouldStartLoadWithRequest={(request: { url: string; isTopFrame?: boolean }) => {
            // A frame inside a page (an embed) is the page's business; only whole-page navigations are judged.
            if (request.isTopFrame === false) return true;
            if (decideNavigation(request.url, webBase) === 'allow') return true;
            openExternal(request.url).catch(() => undefined);
            return false;
          }}
          onNavigationStateChange={(state: WebViewNavigation) => setCanGoBack(state.canGoBack)}
          onLoadStart={() => {
            setLoading(true);
            setFailed(false);
          }}
          onLoadEnd={() => setLoading(false)}
          onError={() => {
            setFailed(true);
            setLoading(false);
          }}
          style={{ backgroundColor: color.bg }}
        />
        {loading && !failed ? (
          <View pointerEvents="none" style={styles.loading} testID="web-loading">
            <Spinner />
          </View>
        ) : null}
        {failed ? (
          <View style={[styles.failed, { backgroundColor: color.bg }]}>
            <EmptyState
              testID="web-failed"
              icon="cloud-off"
              tone="sand"
              title="We couldn't load the website"
              message="Check your connection and try again."
              action={{ label: 'Try again', onPress: reload }}
              announce
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 6,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barTitle: { flexShrink: 1 },
  body: { flex: 1 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  failed: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', padding: 16 },
});
