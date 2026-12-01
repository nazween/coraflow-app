import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useCaps } from '@/lib/modules';
import { haptic, toast } from '@/ui';

import { markAllNotificationsRead, markNotificationRead } from '../outbox';
import type { NotificationItem } from '../schemas';
import { openNotification } from '../screens/navigation';

export const NOT_AVAILABLE_MESSAGE = "That one can't be opened in the app.";

export interface NotificationActions {
  /** Marks one notification read (optimistic, through the outbox). Never rejects. */
  markRead: (item: NotificationItem) => void;
  /** Marks every notification read. Never rejects. */
  markAllRead: () => void;
  /** Marks the notification read, then goes where it points (its route, else its web path, else the Inbox). */
  open: (item: NotificationItem) => void;
}

/**
 * What a person can do with a notification (NOTIF-02 to NOTIF-04). Each action is stable between renders, so a memoized row
 * is not drawn again for nothing.
 */
export function useNotificationActions(): NotificationActions {
  const client = useQueryClient();
  const { can } = useCaps();

  const markRead = useCallback((item: NotificationItem) => void markNotificationRead(client, item), [client]);
  const markAllRead = useCallback(() => {
    void markAllNotificationsRead(client).then((queued) => {
      // The mockup's success haptic, only when there was something to mark.
      if (queued) void haptic('success');
    });
  }, [client]);
  const open = useCallback(
    (item: NotificationItem) => {
      void markNotificationRead(client, item);
      if (openNotification(item, can) === 'unavailable') toast({ message: NOT_AVAILABLE_MESSAGE });
    },
    [client, can],
  );

  return useMemo(() => ({ markRead, markAllRead, open }), [markRead, markAllRead, open]);
}
