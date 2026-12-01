import { useCallback, useRef } from 'react';

import { signOut } from '@/lib/auth';
import { confirm } from '@/ui/overlays/confirm';

/**
 * "Sign out" for the forced screens, which have no way back. It signs out at once; if writes of the person are still
 * waiting to be sent it asks first, and signs out for good only when they agree. A second tap while it works does
 * nothing. The session changes when it is done and the shell moves on.
 */
export function useSignOutAction(): () => Promise<void> {
  const working = useRef(false);

  return useCallback(async () => {
    if (working.current) return;
    working.current = true;
    try {
      const result = await signOut();
      if (result === 'needs_confirmation') {
        const sure = await confirm({
          title: 'Sign out?',
          message: 'Some of your changes have not been sent yet. If you sign out now, they are lost.',
          confirmLabel: 'Sign out',
          destructive: true,
        });
        if (sure) await signOut({ force: true });
      }
    } finally {
      working.current = false;
    }
  }, []);
}
