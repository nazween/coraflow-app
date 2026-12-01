/**
 * The hook the attendance screen reads: who was marked present at an activity.
 */
import { useQueryClient } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import { useApiQuery } from '@/lib/query';

import { fetchParticipantRows } from './api';
import { mergePending, readParticipants } from './attendanceCache';
import { attendanceKey } from './keys';
import { readPendingWrites } from './outbox';
import type { Participant } from './types';

/**
 * Who was marked present at an activity, newest first. A read keeps the marks that are still waiting in the outbox on top of what
 * the server says (and hides the marks whose removal is waiting), so a read that lands while the queue is sending never makes
 * somebody vanish for a moment. The marks stay readable offline: the answer is kept in the query cache.
 */
export function useAttendance(activityId: number | null, enabled = true) {
  const client = useQueryClient();
  return useApiQuery<Participant[], ApiMeta, Participant[]>(
    attendanceKey(activityId ?? 0),
    async ({ signal }) => {
      const id = activityId as number;
      const { data, meta } = await fetchParticipantRows(id, signal);
      // The cache and the outbox are read after the answer arrived, so a mark made while the request was out is kept too.
      const pending = await readPendingWrites(id);
      return { data: mergePending(data, readParticipants(client, id), pending), meta };
    },
    { enabled: enabled && activityId !== null, select: (page) => page.data },
  );
}
