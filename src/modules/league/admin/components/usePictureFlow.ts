import { useQueryClient } from '@tanstack/react-query';

import { requireOnline } from '@/lib/net';
import { confirm, haptic, toast, type SheetProps } from '@/ui';

import { handleLeagueConflict } from '../conflict';
import { applyWriteAnswer, reportFailure, toastForAnswer, useSingleFlight } from '../hooks';
import type { WriteAnswer } from '../schemas';
import { DENIED_SENTENCE, pickAndSend, type PictureLimit } from '../upload';

/**
 * Choosing and removing a picture (a team's logo, the trophy photo), with everything a write of the league does around it:
 * a connection is needed, one request at a time, the answer's state goes into the cache, a toast says what happened, and a
 * refusal (the picks are locked, the picture is too large for the server, no connection) is told in a sentence.
 *
 * `opener` is the control that was pressed; screen reader focus returns to it when a confirm closes.
 */
export function usePictureFlow(opener?: SheetProps['opener']) {
  const client = useQueryClient();
  const { busy, run } = useSingleFlight();

  const failed = async (error: unknown): Promise<void> => {
    const handled = await handleLeagueConflict(error, {
      onMessage: (conflict) => {
        haptic('error');
        toast({ message: conflict.message, tone: 'danger' });
      },
    });
    if (!handled) reportFailure(client, error);
  };

  const done = (answer: WriteAnswer, fallback: string): void => {
    applyWriteAnswer(client, answer);
    haptic('success');
    toastForAnswer(answer, fallback);
  };

  /** Opens the photo library, checks the size, uploads. Nothing is sent when the picker is closed or the size is over. */
  const choose = (limit: PictureLimit, send: (form: FormData) => Promise<WriteAnswer>, fallback: string): void => {
    requireOnline(
      () =>
        void run(async () => {
          try {
            const outcome = await pickAndSend(limit, send);
            if (outcome.kind === 'denied') toast({ message: DENIED_SENTENCE, tone: 'info' });
            else if (outcome.kind === 'sent') done(outcome.answer, fallback);
          } catch (error) {
            await failed(error);
          }
        }),
      { toast },
    );
  };

  /** Asks first (the file stays on the server, the change goes in the change log), then removes. */
  const remove = (options: { title: string; message: string; confirmLabel: string; send: () => Promise<WriteAnswer>; fallback: string }): void => {
    requireOnline(
      () =>
        void (async () => {
          const agreed = await confirm({
            title: options.title,
            message: options.message,
            confirmLabel: options.confirmLabel,
            destructive: true,
            opener,
          });
          if (!agreed) return;
          await run(async () => {
            try {
              done(await options.send(), options.fallback);
            } catch (error) {
              await failed(error);
            }
          });
        })(),
      { toast },
    );
  };

  return { busy, choose, remove };
}
