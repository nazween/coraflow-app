import { useEffect, type ComponentType, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useMe, attachAuthListeners, bootSession, configureAuth, handleAppState } from './session';
import type { AuthConfig } from './types';

/** What the shell's CapsProvider (src/lib/modules) takes. Passed in, so that this folder does not import it. */
export type CapsProviderComponent = ComponentType<{ capabilities: readonly string[] | null | undefined; children?: ReactNode }>;

export interface AuthProviderProps {
  children?: ReactNode;
  /**
   * The CapsProvider of src/lib/modules. When given, it is mounted here with `me.capabilities`, so everything
   * below can use `useCan`. Capabilities come only from `me`: nothing is granted while it is not known.
   */
  CapsProvider?: CapsProviderComponent;
  /**
   * What the auth core cannot import: resetPushToken, the connectivity signal, the outbox count, the idle limit
   * (see AuthConfig). The same as calling configureAuth() before mounting.
   */
  config?: Partial<AuthConfig>;
}

/**
 * Starts the session. On mount it reads the stored token and decides the first state (signedOut, locked,
 * forced or signedIn, from the cached `me`), then reads /me in the background. While mounted it follows the
 * API client's auth events (401, forced step, 403) and the app's AppState (lock after 60 s away, idle sign-out
 * of a shared phone).
 */
export function AuthProvider({ children, CapsProvider, config }: AuthProviderProps) {
  // Effects run in order: the shell's wiring is in place before the listeners attach and the session boots.
  useEffect(() => {
    if (config) configureAuth(config);
  }, [config]);

  useEffect(() => {
    const detach = attachAuthListeners();
    const subscription = AppState.addEventListener('change', (next) => {
      void handleAppState(next);
    });
    void bootSession();
    return () => {
      subscription.remove();
      detach();
    };
  }, []);

  const capabilities = useMe()?.capabilities ?? null;
  if (!CapsProvider) return <>{children}</>;
  return <CapsProvider capabilities={capabilities}>{children}</CapsProvider>;
}
