import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { requireOnline } from '@/lib/net';
import { haptic, toast, type SheetProps } from '@/ui';

import { handleLeagueConflict, type LeagueConflict } from '../conflict';
import { applyWriteAnswer, reportFailure, toastForAnswer, useSingleFlight } from '../hooks';
import type { WriteAnswer } from '../schemas';
import { ReasonSheet } from './ReasonSheet';

/** One write that may ask for a reason: the tie-breakers, a tie order, a revert. */
export interface OverrideJob {
  /** Sends the write. `reason` is the override reason, once the person has given one. */
  send: (reason?: string) => Promise<WriteAnswer>;
  /** The toast when the server's answer has no sentence of its own. */
  fallback: string;
  /** The words on the reason sheet's button: "Override and save", "Override and undo". */
  overrideLabel: string;
  /** The control that was pressed; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  /** The write went through (the state is already in the cache). */
  onDone?: (answer: WriteAnswer) => void;
  /** The server refused with another reason (`teams_locked`, `already_reverted`, `not_revertible` ...). Its sentence is toasted. */
  onConflict?: (conflict: LeagueConflict) => void;
}

interface Pending {
  message: string;
  job: OverrideJob;
}

/**
 * The same handling for every write that can answer 409 `override_required` (NL-09, NL-10, NL-13): send; if the knockout has
 * begun, ask for a reason in a sheet (5 or more characters) and send again with `override_reason`; any other conflict is a
 * toast with the server's sentence; any other failure is a toast too. A write needs a connection and runs one at a time.
 *
 * Render `sheet` once in the screen. `write(job)` starts a job.
 */
export function useOverrideFlow() {
  const client = useQueryClient();
  const { busy, run } = useSingleFlight();
  const [pending, setPending] = useState<Pending | null>(null);

  const attempt = async (job: OverrideJob, reason?: string): Promise<void> => {
    try {
      const answer = await job.send(reason);
      setPending(null);
      applyWriteAnswer(client, answer);
      haptic('success');
      toastForAnswer(answer, job.fallback);
      job.onDone?.(answer);
    } catch (error) {
      const handled = await handleLeagueConflict(error, {
        onOverrideRequired: (conflict) => setPending({ message: conflict.message, job }),
        onMessage: (conflict) => {
          setPending(null);
          haptic('error');
          toast({ message: conflict.message, tone: 'danger' });
          job.onConflict?.(conflict);
        },
      });
      if (!handled) reportFailure(client, error);
    }
  };

  const write = (job: OverrideJob): void => {
    requireOnline(() => void run(() => attempt(job)), { toast });
  };

  const sheet = (
    <ReasonSheet
      visible={pending !== null}
      title="Qualification is locked"
      message={pending?.message}
      confirmLabel={pending?.job.overrideLabel ?? 'Override and save'}
      destructive
      busy={busy}
      opener={pending?.job.opener}
      onClose={() => setPending(null)}
      onSubmit={(reason) => {
        if (pending === null) return;
        const { job } = pending;
        requireOnline(() => void run(() => attempt(job, reason)), { toast });
      }}
    />
  );

  return { write, sheet, busy };
}
