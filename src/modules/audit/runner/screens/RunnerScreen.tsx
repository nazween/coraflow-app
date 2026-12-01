/**
 * /m/audit/run/[id]: the inspection runner (task C-APP-AUD-02). A full screen of the audit stack with no tab bar: it draws
 * its own bar.
 *
 * The route first asks who may change the inspection (acceptance 11): `GET /audit/inspections/{id}/access` when online, the
 * answer kept next to the inspection when not (`access.ts` decides). `editable: false` opens the report instead, before
 * anything can be typed and without making a draft. Only then does the runner mount: one question at a time, Previous and Next
 * in thumb reach, the progress, the score, and the list of sections.
 *
 * The question slides 24 pt and fades: 160 ms out, 260 ms in. Under Reduce Motion it only fades.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsRestoring, type UseQueryResult } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { useApiQuery, type CursorPageMeta } from '@/lib/query';
import {
  Banner,
  EmptyState,
  ErrorState,
  FloatingActionBar,
  ForbiddenState,
  GlassButton,
  OfflineBanner,
  Screen,
  Skeleton,
  Text,
  haptic,
  toast,
  useTheme,
} from '@/ui';
import { easing } from '@/ui/theme';

import type { AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { inspectionTitle, villaLabel } from '../../core/format';
import { useGoBack } from '../../core/hooks';
import { INSPECTIONS_ROUTE, reportRoute } from '../../core/routes';
import { LOCKED_SENTENCE } from '../../rejections';
import type { Inspection } from '../../schemas';
import { accessKey, fetchInspection, getInspectionAccess, inspectionKey, isNotFound } from '../api';
import { decideGate, type Gate } from '../access';
import { QuestionView } from '../components/QuestionView';
import { ScoreBar } from '../components/ScoreBar';
import { SectionList, type SectionRow } from '../components/SectionList';
import type { Block, Step } from '../questions';
import type { InspectionAccess } from '../schemas';
import { COMPLETING_OFFLINE_MESSAGE, COMPLETE_MESSAGE, stepKey, useRunner } from '../useRunner';

export const CLOSE_LABEL = 'Close inspection';
export const SECTIONS_LABEL = 'Sections';
export const PREVIOUS_WORD = 'Previous';
export const NEXT_WORD = 'Next';
export const COMPLETE_WORD = 'Complete inspection';
export const OPEN_REPORT_WORD = 'Open report';
export const READ_ONLY_TITLE = 'This inspection is read-only';
export const COMPLETING_TITLE = 'This inspection is being completed';
export const UNSENT_TITLE = 'Some answers are not saved';
export const UNSENT_MESSAGE = 'They are kept on this phone.';
export const RETRY_WORD = 'Try again';
export const RETRY_FAILED_MESSAGE = "We couldn't send the answers again. Try again.";
export const STALE_TITLE = 'The template changed';
export const FINISH_TITLE = 'Ready to complete?';
export const NOTHING_TITLE = 'Nothing to answer';
export const OFFLINE_TITLE = 'You are offline';
export const OFFLINE_NOT_KEPT_MESSAGE = 'You are offline. This inspection is not saved on this phone yet.';
/** What the "being completed" banner says while the phone is online: the server is answering now. */
export const COMPLETING_ONLINE_MESSAGE = 'The server is completing it now. The report opens when it is done.';

/** The slide of the question: 24 pt, 160 ms out and 260 ms in. */
const TRAVEL = 24;
const OUT_MS = 160;
const IN_MS = 260;
/** The camera's shutter flash. */
const FLASH_MS = 300;
/** How white the shutter flash is at its start. */
const FLASH_STRENGTH = 0.95;

// The animations are started through the module's own functions, as the kit's ShakeView does: a shared value is written from
// there, never in a component's render.

/** The question on its way out: it fades and slides 24 pt in the direction of the walk (only the fade under Reduce Motion). */
function slideOut(opacity: SharedValue<number>, x: SharedValue<number>, direction: 1 | -1, reduceMotion: boolean): void {
  const timing = { duration: OUT_MS, reduceMotion: ReduceMotion.Never };
  opacity.value = withTiming(0, timing);
  if (!reduceMotion) x.value = withTiming(-TRAVEL * direction, timing);
}

/** The next question on its way in: from 24 pt further on and transparent, to its place and fully visible. */
function slideIn(opacity: SharedValue<number>, x: SharedValue<number>, direction: 1 | -1, reduceMotion: boolean): void {
  const timing = { duration: IN_MS, easing: easing.ease, reduceMotion: ReduceMotion.Never };
  opacity.value = 0;
  x.value = reduceMotion ? 0 : TRAVEL * direction;
  opacity.value = withTiming(1, timing);
  x.value = withTiming(0, timing);
}

/** The camera's shutter flash: white, then gone in 300 ms. */
function playShutter(opacity: SharedValue<number>): void {
  opacity.value = FLASH_STRENGTH;
  opacity.value = withTiming(0, { duration: FLASH_MS, reduceMotion: ReduceMotion.Never });
}

export function RunnerScreen({ inspectionId }: { inspectionId: number }) {
  const online = useIsOnline();
  const restoring = useIsRestoring();
  const router = useRouter();
  const canEditAll = useCan('audit.all');
  const goBack = useGoBack(INSPECTIONS_ROUTE);

  // The answer is always the server's while online (staleTime 0): the website's 120 minutes keep passing. Null is "no
  // answer known", which the gate treats like a phone that is offline with nothing kept.
  const access = useApiQuery<InspectionAccess | null, CursorPageMeta, InspectionAccess | null>(
    accessKey(inspectionId),
    ({ signal }) => getInspectionAccess(inspectionId, signal),
    { enabled: online, staleTime: 0, select: (page) => page.data },
  );
  const inspectionQuery = useApiQuery<Inspection, AuditMeta, Inspection>(
    inspectionKey(inspectionId),
    ({ signal }) => fetchInspection(inspectionId, signal),
    { select: (page) => page.data },
  );

  const gate = useMemo<Gate>(() => {
    const failure = access.error as { status?: number; code?: string } | null;
    return decideGate({
      online,
      checking: access.isFetching || restoring,
      cached: access.data ? { editable: access.data.editable, answeredAt: access.dataUpdatedAt } : null,
      error: failure ? { status: failure.status, code: failure.code } : null,
      inspection: inspectionQuery.data ?? null,
      canEditAll,
    });
  }, [online, access.isFetching, restoring, access.data, access.dataUpdatedAt, access.error, inspectionQuery.data, canEditAll]);

  // Decided once: an answer that changes later (a refetch on focus, a lock learned from a refused save) never pulls the
  // runner away from under the person. The lock is shown by the runner itself.
  const [decision, setDecision] = useState<Gate | null>(null);
  if (decision === null && gate !== 'waiting') setDecision(gate);

  useEffect(() => {
    if (decision === 'report') router.replace(reportRoute(inspectionId) as never);
  }, [decision, router, inspectionId]);

  if (decision === null || decision === 'report') return <RunnerLoading onBack={goBack} testID="audit-runner-loading" />;
  if (decision === 'missing') {
    return (
      <StateFrame title="Inspection" onBack={goBack} testID="audit-runner-missing-screen">
        <EmptyState icon="alert" tone="fill" title="This inspection no longer exists" message="It may have been deleted." testID="audit-runner-missing" />
      </StateFrame>
    );
  }
  if (decision === 'forbidden') {
    return (
      <StateFrame title="Inspection" onBack={goBack} testID="audit-runner-forbidden-screen">
        <ForbiddenState testID="audit-runner-forbidden" />
      </StateFrame>
    );
  }
  return <Runner inspectionId={inspectionId} query={inspectionQuery} onBack={goBack} />;
}

/** The runner's own frame while it cannot be shown yet: the header, the progress and a question's footprint. */
function RunnerLoading({ onBack, testID }: { onBack: () => void; testID: string }) {
  return (
    <Screen testID={testID} scroll={false}>
      <View style={{ gap: 16 }}>
        <View style={styles.top}>
          <GlassButton icon="x" accessibilityLabel={CLOSE_LABEL} onPress={onBack} testID={`${testID}-close`} />
          <View style={styles.titleBlock}>
            <Skeleton width={180} height={17} />
            <Skeleton width={120} height={13} />
          </View>
          <View style={styles.spacer} />
        </View>
        <Skeleton width="100%" height={15} />
        <Skeleton width="100%" height={6} radius={3} />
        <Skeleton width="100%" height={96} radius={22} />
      </View>
    </Screen>
  );
}

interface RunnerProps {
  inspectionId: number;
  query: UseQueryResult<Inspection, Error>;
  onBack: () => void;
}

function Runner({ inspectionId, query, onBack }: RunnerProps) {
  const theme = useTheme();
  const { space } = theme;
  const router = useRouter();
  const runner = useRunner(inspectionId, query.data ?? null, query.dataUpdatedAt);
  const closeRef = useRef<View>(null);
  const sectionsRef = useRef<View>(null);

  const [error, setError] = useState<Block | null>(null);
  const [pulse, setPulse] = useState({ choices: 0, evidence: 0 });
  /** The step still on its way out (the runner has moved on already), or null. */
  const [leaving, setLeaving] = useState<{ key: string; direction: 1 | -1 } | null>(null);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [flash, setFlash] = useState(0);

  const opacity = useSharedValue(1);
  const translateX = useSharedValue(0);
  const slide = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateX: translateX.value }] }));

  useEffect(() => {
    if (leaving === null) return;
    const { direction } = leaving;
    slideOut(opacity, translateX, direction, theme.reduceMotion);
    const timer = setTimeout(() => {
      // The old step is gone from the screen at once; the new one comes in from the side.
      setLeaving(null);
      setError(null);
      slideIn(opacity, translateX, direction, theme.reduceMotion);
    }, OUT_MS);
    return () => clearTimeout(timer);
  }, [leaving, theme.reduceMotion, opacity, translateX]);

  const openReport = useCallback((): void => {
    router.push(reportRoute(inspectionId) as never);
  }, [router, inspectionId]);

  /** Slides from the step shown now to the one the runner has moved to. Nothing while a slide is on its way. */
  const travel = useCallback(
    (direction: 1 | -1): void => {
      const from = runner.step;
      if (!from) return;
      setLeaving((previous) => previous ?? { key: stepKey(from), direction });
    },
    [runner.step],
  );

  /** Next stopped here: the readable sentence, the error haptic, and the shake (the flash under Reduce Motion). */
  const stop = useCallback((block: Block): void => {
    void haptic('error');
    setError(block);
    setPulse((previous) => ({ ...previous, [block === 'required' ? 'choices' : 'evidence']: (block === 'required' ? previous.choices : previous.evidence) + 1 }));
  }, []);

  const next = useCallback((): void => {
    const block = runner.next();
    if (block) stop(block);
    else travel(1);
  }, [runner, stop, travel]);

  if (!runner.ready) return <RunnerLoading onBack={onBack} testID="audit-runner-loading" />;
  if (!runner.inspection) {
    if (query.error && !isNotFound(query.error)) {
      return (
        <StateFrame title="Inspection" onBack={onBack} testID="audit-runner-error-screen">
          <ErrorState error={query.error} title="We couldn't load this inspection" onRetry={() => void query.refetch()} retrying={query.isFetching} testID="audit-runner-error" />
        </StateFrame>
      );
    }
    if (query.error) {
      return (
        <StateFrame title="Inspection" onBack={onBack} testID="audit-runner-missing-screen">
          <EmptyState icon="alert" tone="fill" title="This inspection no longer exists" message="It may have been deleted." testID="audit-runner-missing" />
        </StateFrame>
      );
    }
    // Never opened on this phone and no connection: the read waits for one, so a skeleton would never end.
    if (query.fetchStatus === 'paused' || !runner.online) {
      return (
        <StateFrame title="Inspection" onBack={onBack} testID="audit-runner-offline-screen">
          <ErrorState error={{ code: 'network' }} title={OFFLINE_TITLE} message={OFFLINE_NOT_KEPT_MESSAGE} onRetry={() => void query.refetch()} testID="audit-runner-offline-state" />
        </StateFrame>
      );
    }
    return <RunnerLoading onBack={onBack} testID="audit-runner-loading" />;
  }

  const inspection = runner.inspection;
  // While a step slides out it is still the one on screen; it is found by its key, because the runner has moved on already.
  const shown: Step | null = leaving ? (runner.steps.find((item) => stepKey(item) === leaving.key) ?? runner.step) : runner.step;
  const onLast = shown?.kind === 'finish';
  const readOnly = runner.readOnly !== null;

  // One row per section, in the template's order: how many of its questions are answered, and where it starts.
  const sectionRows: SectionRow[] = [];
  for (const target of runner.steps) {
    if (target.kind === 'finish') continue;
    const section = target.question.section;
    let row = sectionRows.find((item) => item.section.id === section.id);
    if (!row) {
      row = { section, total: 0, answered: 0, first: target, current: false };
      sectionRows.push(row);
    }
    if (target.kind === 'question') {
      row.total += 1;
      if (runner.isAnswered(target)) row.answered += 1;
    }
    if (target === runner.step) row.current = true;
  }

  const tally = runner.tally;
  const place = inspection.location_name ?? villaLabel(inspection.villa_selection);
  const subtitle = [place, `${String(tally.passed)} passed · ${String(tally.failed)} failed`].filter((part) => part !== '').join(' · ');
  const pending = runner.queue.batches.length + runner.queue.uploads.length;

  const banners = (
    <View style={{ gap: space.xs, marginBottom: space.xs }}>
      {!runner.online ? <OfflineBanner status="offline" pendingCount={pending} testID="audit-runner-offline" /> : null}
      {runner.readOnly === 'locked' ? (
        <Banner tone="danger" icon="lock" title={READ_ONLY_TITLE} message={runner.lockedMessage ?? LOCKED_SENTENCE} action={{ label: OPEN_REPORT_WORD, onPress: openReport }} testID="audit-runner-locked" />
      ) : null}
      {runner.readOnly === 'completing' ? (
        <Banner tone="warn" icon="clock" title={COMPLETING_TITLE} message={runner.online ? COMPLETING_ONLINE_MESSAGE : COMPLETING_OFFLINE_MESSAGE} action={{ label: OPEN_REPORT_WORD, onPress: openReport }} testID="audit-runner-completing" />
      ) : null}
      {runner.unsentAnswers && !readOnly ? (
        <Banner tone="danger" icon="alert" title={UNSENT_TITLE} message={UNSENT_MESSAGE} action={{ label: RETRY_WORD, onPress: () => void runner.queue.retryAnswers().catch(() => toast({ message: RETRY_FAILED_MESSAGE, tone: 'danger' })) }} testID="audit-runner-unsent" />
      ) : null}
      {inspection.stale_answer_count > 0 ? (
        <Banner tone="warn" icon="alert" title={STALE_TITLE} message={`${String(inspection.stale_answer_count)} ${inspection.stale_answer_count === 1 ? 'answer belongs' : 'answers belong'} to questions that no longer exist.`} testID="audit-runner-stale" />
      ) : null}
    </View>
  );

  return (
    <Screen testID="audit-runner" scroll={false}>
      <View style={styles.top}>
        <GlassButton ref={closeRef} icon="x" accessibilityLabel={CLOSE_LABEL} onPress={runner.goBack} testID="audit-runner-close" />
        <View style={styles.titleBlock}>
          <Text role="callout" tone="text" numberOfLines={1} style={styles.title} testID="audit-runner-title">
            {inspectionTitle(inspection)}
          </Text>
          <Text role="caption" tone="muted" numberOfLines={1} style={styles.title} testID="audit-runner-subtitle">
            {subtitle}
          </Text>
        </View>
        <GlassButton ref={sectionsRef} icon="menu" accessibilityLabel={SECTIONS_LABEL} onPress={() => setSectionsOpen(true)} testID="audit-runner-sections" />
      </View>

      <ScoreBar number={shown?.number ?? 1} total={Math.max(runner.total, 1)} answered={tally.answered} score={inspection.score} updating={pending > 0 || runner.queue.dirtyCount > 0} />

      <View style={styles.stage}>
        <Animated.View style={[StyleSheet.absoluteFill, slide]}>
          {shown === null ? (
            <View style={{ padding: 20 }}>
              {banners}
              <EmptyState icon="check-circle" title={NOTHING_TITLE} message="This template has no questions to answer." />
            </View>
          ) : shown.kind === 'finish' ? (
            <View style={{ padding: 20, gap: space.md }}>
              {banners}
              <Text role="title" tone="lagoon" accessibilityRole="header" testID="audit-runner-finish-title">
                {FINISH_TITLE}
              </Text>
              <Text role="body" light testID="audit-runner-finish-text">
                {`You answered ${String(tally.answered)} of ${String(runner.total)} questions.`}
                {tally.failed > 0 ? ` ${String(tally.failed)} ${tally.failed === 1 ? 'is' : 'are'} flagged.` : ''}
              </Text>
              {runner.online ? (
                <Text role="body" light>
                  {COMPLETE_MESSAGE}
                </Text>
              ) : (
                <Text role="body" light testID="audit-runner-finish-offline">
                  {COMPLETING_OFFLINE_MESSAGE}
                </Text>
              )}
            </View>
          ) : (
            <QuestionView
              key={stepKey(shown)}
              runner={runner}
              step={shown}
              error={error}
              pulse={pulse}
              savedAt={query.dataUpdatedAt}
              onAnswered={() => setError(null)}
              onFlash={() => {
                // The camera came back with a picture: the shutter flash and the medium haptic.
                void haptic('medium');
                setFlash((count) => count + 1);
              }}
              header={banners}
            />
          )}
        </Animated.View>
      </View>

      <FloatingActionBar
        secondary={{
          label: PREVIOUS_WORD,
          icon: 'chev-l',
          disabled: runner.index === 0 || leaving !== null,
          onPress: () => {
            runner.previous();
            travel(-1);
          },
        }}
        primary={
          onLast
            ? // Off while answers are refused for good: completing now would score the inspection without them. The banner
              // above says so and offers "Try again".
              { label: COMPLETE_WORD, icon: 'check', disabled: readOnly || runner.unsentAnswers, onPress: () => void runner.complete() }
            : { label: NEXT_WORD, icon: 'chev-r', disabled: leaving !== null, onPress: next }
        }
        testID="audit-runner-bar"
      />

      <SectionList
        visible={sectionsOpen}
        onClose={() => setSectionsOpen(false)}
        rows={sectionRows}
        onGoTo={(target) => {
          const at = runner.steps.findIndex((item) => stepKey(item) === stepKey(target));
          runner.goTo(target);
          travel(at >= runner.index ? 1 : -1);
        }}
        opener={sectionsRef}
      />
      <ShutterFlash pulse={flash} />
    </Screen>
  );
}

/**
 * The white shutter flash of the camera (300 ms), over the whole runner. Always there and transparent while nothing happens,
 * so a flash needs no second render; it lets every touch through, and being an empty view it is nothing to a screen reader.
 */
function ShutterFlash({ pulse }: { pulse: number }) {
  const opacity = useSharedValue(0);
  const seen = useRef(pulse);
  useEffect(() => {
    if (pulse === seen.current) return;
    seen.current = pulse;
    playShutter(opacity);
  }, [pulse, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.flash, style]}
      testID="audit-runner-flash"
    />
  );
}

const styles = StyleSheet.create({
  // No fixed height (plan section 10): the two text lines grow with Dynamic Type, up to the 1.6 cap.
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 4 },
  titleBlock: { flex: 1, alignItems: 'center' },
  spacer: { width: 44 },
  title: { textAlign: 'center' },
  stage: { flex: 1, overflow: 'hidden' },
  flash: { backgroundColor: '#FFFFFF' },
});
