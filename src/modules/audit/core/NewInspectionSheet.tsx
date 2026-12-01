import React, { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { newIdempotencyKey } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice, useApiQuery } from '@/lib/query';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LinkButton,
  Row,
  SearchField,
  Segmented,
  Sheet,
  SkeletonRow,
  Text,
  errorSentence,
  haptic,
  toast,
  useTheme,
  Icon,
  type ErrorLike,
  type SheetProps,
} from '@/ui';

import type { AuditMeta } from '../api';
import { auditKeys, auditNoticeKeys } from '../keys';
import { bindAuditClient } from '../outbox';
import { SNAGGING_TEMPLATE_NAME, type AuditLocation, type CreatedInspection, type TemplateSummary, type VillaSelection } from '../schemas';
import { fetchLocations, fetchTemplates, startInspection } from './data';
import { NO_ACCESS_MESSAGE, isForbiddenError } from './hooks';
import { runRoute } from './routes';

export const NEW_INSPECTION_TITLE = 'New inspection';
export const ALREADY_STARTED_MESSAGE = 'You already have an active inspection for this template. Opening it.';
export const START_FAILED_MESSAGE = "We couldn't start that inspection. Try again.";
/** What the sheet says while Start cannot be pressed yet (the design's rule for a disabled primary button: say why). */
export const CHOOSE_TEMPLATE_HINT = 'Choose a template to start.';
export const CHOOSE_VILLA_HINT = 'Choose which villa(s) you are snagging.';

const VILLA_OPTIONS = [
  { value: 'BV', label: 'Beach Villa' },
  { value: 'LV', label: 'Lagoon Villa' },
  { value: 'BOTH', label: 'Both' },
] as const;

/** The website asks which villa(s) for its Snagging template only. */
export function needsVillaSelection(template: Pick<TemplateSummary, 'name'> | null | undefined): boolean {
  return template?.name === SNAGGING_TEMPLATE_NAME;
}

function describeTemplate(template: TemplateSummary): string {
  const sections = `${template.section_count} ${template.section_count === 1 ? 'section' : 'sections'}`;
  const questions = `${template.question_count} ${template.question_count === 1 ? 'question' : 'questions'}`;
  return `${questions} · ${sections}`;
}

/** True when the server answered with a refusal that it keeps for a replay (a 4xx other than 429 and "still running"). */
export function isFinalRefusal(failure: unknown): boolean {
  if (typeof failure !== 'object' || failure === null) return false;
  const { status, code } = failure as { status?: unknown; code?: unknown };
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 429 && code !== 'idempotency_in_progress';
}

export interface NewInspectionSheetProps {
  visible: boolean;
  onClose: () => void;
  /** A template to start with (an upcoming inspection names one). */
  initialTemplateId?: number | null;
  /** The button that opened the sheet: a screen reader's focus goes back to it when the sheet closes. */
  opener?: SheetProps['opener'];
}

type Step = 'main' | 'location';

/**
 * The New inspection sheet (acceptance 6; needs `audit.inspections`, so the caller shows it to no one else): pick a published template,
 * where it is (optional), and, for the Snagging template, which villa(s). Start makes the inspection and opens the runner. If the person
 * already has one of that template in progress, the server answers with it and that one is opened instead.
 *
 * Online only: offline, Start says "Needs a connection" and sends nothing. The attempt keeps one Idempotency-Key until the choice changes,
 * so pressing Start again after a lost answer never makes a second inspection.
 */
export function NewInspectionSheet({ visible, onClose, initialTemplateId = null, opener }: NewInspectionSheetProps) {
  const { space } = useTheme();
  const client = useQueryClient();
  const router = useRouter();
  const online = useIsOnline();

  const templates = useApiQuery<TemplateSummary[], AuditMeta, TemplateSummary[]>(auditKeys.templates({ published_only: true }), ({ signal }) => fetchTemplates(true, signal), {
    enabled: visible,
    persist: false,
    select: (page) => page.data,
  });
  const locations = useApiQuery<AuditLocation[], AuditMeta, AuditLocation[]>(auditKeys.locations(), ({ signal }) => fetchLocations(signal), {
    enabled: visible,
    persist: false,
    select: (page) => page.data,
  });

  const [templateId, setTemplateId] = useState<number | null>(null);
  const [locationId, setLocationId] = useState<number | null>(null);
  const [villa, setVilla] = useState<VillaSelection | null>(null);
  const [step, setStep] = useState<Step>('main');
  const [locationSearch, setLocationSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key for one attempt: it changes when the choice does, and when the sheet opens again.
  const [attempt, setAttempt] = useState<{ choice: string; key: string } | null>(null);

  // Every time the sheet opens it starts clean (the template of an upcoming inspection, no place, no villa). State is adjusted while
  // rendering, as React advises, instead of in an effect that would draw the old choice first.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setTemplateId(initialTemplateId);
      setLocationId(null);
      setVilla(null);
      setStep('main');
      setLocationSearch('');
      setBusy(false);
      setError(null);
      setAttempt(null);
    }
  }

  const selected = useMemo(() => templates.data?.find((template) => template.id === templateId) ?? null, [templates.data, templateId]);
  const needsVilla = needsVillaSelection(selected);
  const place = locations.data?.find((location) => location.id === locationId) ?? null;
  const ready = selected !== null && (!needsVilla || villa !== null) && !busy;

  const choose = (next: number) => {
    setTemplateId(next);
    setVilla(null);
    setError(null);
  };

  const start = useCallback(() => {
    if (selected === null || (needsVillaSelection(selected) && villa === null)) return;
    const choice = `${selected.id}|${locationId ?? ''}|${needsVillaSelection(selected) ? villa : ''}`;
    let current = attempt;
    if (current === null || current.choice !== choice) {
      current = { choice, key: newIdempotencyKey() };
      setAttempt(current);
    }
    const key = current.key;
    requireOnline(
      () => {
        setBusy(true);
        setError(null);
        bindAuditClient(client);
        void startInspection({ templateId: selected.id, locationId, villa: needsVillaSelection(selected) ? villa : null }, key).then(
          (created: CreatedInspection) => {
            if (created.existing) toast({ message: created.message ?? ALREADY_STARTED_MESSAGE, tone: 'info' });
            else haptic('success');
            void invalidateForNotice(client, auditNoticeKeys({ module: 'audit', entity: 'inspection', id: created.inspectionId, action: 'created', version: 0 }));
            setBusy(false);
            onClose();
            router.push(runRoute(created.inspectionId) as never);
          },
          (failure: unknown) => {
            setBusy(false);
            // The key stays after a lost answer, a timeout, a 429 or a 5xx (the server keeps no answer for those, or has the first one to
            // replay). After a final refusal the next press is a new request, not a replay of the refusal.
            if (isFinalRefusal(failure)) setAttempt(null);
            setError(isForbiddenError(failure) ? NO_ACCESS_MESSAGE : errorSentence(failure as ErrorLike) || START_FAILED_MESSAGE);
          },
        );
      },
      { toast },
    );
  }, [selected, villa, locationId, attempt, client, onClose, router]);

  const visibleLocations = useMemo(() => {
    const needle = locationSearch.trim().toLowerCase();
    const all = locations.data ?? [];
    return needle === '' ? all : all.filter((location) => location.name.toLowerCase().includes(needle));
  }, [locations.data, locationSearch]);

  // The sheet covers the screen (and the screen's own offline banner), so it says it is offline itself, in every state of the main step.
  const offlineBanner = !online ? <Banner testID="audit-new-offline" tone="warn" title="You're offline" message="Starting an inspection needs a connection." /> : null;
  // No templates in memory (they are never kept on disk) and no connection: the read is paused, and a skeleton that never ends says nothing.
  const waitingOffline = templates.data === undefined && !templates.isError && (templates.fetchStatus === 'paused' || !online);

  let body: React.ReactNode;
  if (step === 'location') {
    body = (
      <View testID="audit-new-location-step" style={{ gap: space.md }}>
        <LinkButton testID="audit-new-location-back" label="Back" icon="chev-l" onPress={() => setStep('main')} accessibilityLabel="Back to the inspection" />
        <SearchField testID="audit-new-location-search" value={locationSearch} onChange={setLocationSearch} placeholder="Search places" autoCapitalize="none" autoCorrect={false} />
        <Card>
          <Row
            testID="audit-new-location-none"
            title="No place"
            subtitle="Start without naming a place"
            accessibilityRole="radio"
            accessibilityState={{ checked: locationId === null }}
            trailing={locationId === null ? <Icon name="check-circle" size={20} /> : undefined}
            chevron={false}
            onPress={() => {
              setLocationId(null);
              setStep('main');
            }}
          />
          {visibleLocations.map((location) => (
            <Row
              key={location.id}
              testID={`audit-new-location-${location.id}`}
              title={location.name}
              accessibilityRole="radio"
              accessibilityState={{ checked: locationId === location.id }}
              trailing={locationId === location.id ? <Icon name="check-circle" size={20} /> : undefined}
              chevron={false}
              onPress={() => {
                setLocationId(location.id);
                setStep('main');
              }}
            />
          ))}
        </Card>
        {locations.isError ? <ErrorState title="Couldn't load the places" error={locations.error as ErrorLike} onRetry={() => void locations.refetch()} /> : null}
      </View>
    );
  } else if (waitingOffline) {
    body = (
      <View style={{ gap: space.md }}>
        {offlineBanner}
        <ErrorState testID="audit-new-error" title="Couldn't load the templates" error={{ code: 'network' }} onRetry={() => void templates.refetch()} />
      </View>
    );
  } else if (templates.isError && !templates.data) {
    body = (
      <View style={{ gap: space.md }}>
        {offlineBanner}
        <ErrorState testID="audit-new-error" title="Couldn't load the templates" error={templates.error as ErrorLike} onRetry={() => void templates.refetch()} />
      </View>
    );
  } else if (templates.data === undefined) {
    body = <SkeletonRow testID="audit-new-loading" count={3} leading="square" card />;
  } else if (templates.data.length === 0) {
    body = (
      <View style={{ gap: space.md }}>
        {offlineBanner}
        <EmptyState testID="audit-new-empty" icon="board" title="No published templates" message="A template has to be published before it can be inspected." />
      </View>
    );
  } else {
    body = (
      <View testID="audit-new-main" style={{ gap: space.lg }}>
        <View style={{ gap: space.sm }}>
          <Text role="subhead" tone="muted" accessibilityRole="header">
            Template
          </Text>
          <Card>
            {templates.data.map((template) => (
              <Row
                key={template.id}
                testID={`audit-new-template-${template.id}`}
                icon="clip"
                iconTone={template.id === templateId ? 'teal' : 'fill'}
                title={template.name}
                subtitle={describeTemplate(template)}
                accessibilityRole="radio"
                accessibilityState={{ checked: template.id === templateId, disabled: busy }}
                disabled={busy}
                trailing={template.id === templateId ? <Icon name="check-circle" size={20} /> : undefined}
                chevron={false}
                onPress={() => choose(template.id)}
              />
            ))}
          </Card>
        </View>

        {needsVilla ? (
          <View style={{ gap: space.sm }}>
            <Text role="subhead" tone="muted" accessibilityRole="header">
              Which villa(s) are you snagging?
            </Text>
            <Segmented
              testID="audit-new-villa"
              accessibilityLabel="Villa"
              options={VILLA_OPTIONS}
              value={villa ?? ''}
              disabled={busy}
              onChange={(value) => setVilla(value as VillaSelection)}
            />
          </View>
        ) : null}

        <Card>
          <Row
            testID="audit-new-location"
            icon="pin"
            title="Place (optional)"
            value={place?.name ?? 'Not set'}
            accessibilityHint="Choose where the inspection is"
            disabled={busy}
            onPress={() => setStep('location')}
          />
        </Card>

        {offlineBanner}
        {error !== null ? <Banner testID="audit-new-banner" tone="danger" title={error} /> : null}

        <Button
          testID="audit-new-start"
          label="Start inspection"
          icon="check"
          block
          loading={busy}
          loadingLabel="Starting..."
          disabled={!ready && !busy}
          onPress={start}
        />
        {selected === null || (needsVilla && villa === null) ? (
          <Text testID="audit-new-hint" role="caption" tone="muted" style={{ textAlign: 'center' }}>
            {selected === null ? CHOOSE_TEMPLATE_HINT : CHOOSE_VILLA_HINT}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={step === 'location' ? 'Choose a place' : NEW_INSPECTION_TITLE} detents={['large']} opener={opener}>
      {body}
    </Sheet>
  );
}
