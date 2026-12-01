/**
 * The one slot of the sign-in screens: the buttons for the other ways to sign in (passkey, Google, Apple).
 *
 * Those buttons are built by the sign-in methods task (src/features/signin/methods) and registered by the app shell
 * with `setSigninMethodsComponent(SigninMethods)`. The password screen renders whatever is registered under its form
 * and works with nothing registered, so it never imports the methods folder itself.
 */
import { useSyncExternalStore, type ComponentType } from 'react';

import type { LoginResult } from '@/lib/auth';

/** What the sign-in screen gives the registered component. It is optional to use, so a plain component can be registered. */
export interface SigninMethodsSlotProps {
  /** Called once a method has signed the person in (the session has already changed). */
  onSignedIn?: (result: LoginResult) => void;
}

export type SigninMethodsComponent = ComponentType<SigninMethodsSlotProps>;

let registered: SigninMethodsComponent | null = null;
const listeners = new Set<() => void>();

/** Registers the component the password screen shows under its form, or removes it with `null`. */
export function setSigninMethodsComponent(component: SigninMethodsComponent | null): void {
  if (registered === component) return;
  registered = component;
  listeners.forEach((listener) => listener());
}

/** The registered component, or null. For code outside React. */
export function getSigninMethodsComponent(): SigninMethodsComponent | null {
  return registered;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The registered component, or null. Re-renders when the shell registers or replaces it. */
export function useSigninMethodsComponent(): SigninMethodsComponent | null {
  return useSyncExternalStore(subscribe, getSigninMethodsComponent, getSigninMethodsComponent);
}
