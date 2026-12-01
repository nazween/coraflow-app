import { useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  Row,
  Section,
  Sheet,
  SkeletonRow,
  Text,
  confirm,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { applyTemplate, tooManyPeopleMessage, writeFailureMessage } from '../api';
import { AccessGate, Frame, PERMISSIONS_ROUTE, useGoBack } from '../components/Frame';
import { isForbidden, refreshPermissions, useCatalog, useTemplatePreview, useTemplates } from '../hooks';
import { MAX_BULK_PEOPLE, peopleCount, permissionsCount, type FlagInfo, type Template } from '../schemas';
import { pickedIds, usePermissionSelection } from '../selection';

/** "Applying a template switches off every permission it does not have on": the sentence of the destructive question. */
export const TEMPLATE_WARNING = 'Every permission the template does not turn on will be switched off for these people.';

/**
 * `/m/settings/permissions/templates`: the permission templates. With people picked on the list, a template opens a preview
 * (how many people, how many permissions would be switched on and off) and then a destructive question before it is applied.
 * Without people, a template can be looked at but not applied, and the screen says how to pick them.
 */
export function TemplatesScreen() {
  return (
    <AccessGate title="Templates" backTo={PERMISSIONS_ROUTE}>
      <TemplatesBody />
    </AccessGate>
  );
}

function TemplatesBody() {
  const templates = useTemplates();
  const catalog = useCatalog();
  const back = useGoBack(PERMISSIONS_ROUTE);
  const picked = usePermissionSelection((state) => state.picked);
  const ids = useMemo(() => pickedIds(picked), [picked]);
  const [chosen, setChosen] = useState<Template | null>(null);
  // The row each template sheet was opened from, so the screen reader's focus goes back to it when the sheet closes.
  const rows = useRef(new Map<number, View>());
  const opener = useRef<View | null>(null);
  const openTemplate = (template: Template) => {
    opener.current = rows.current.get(template.id) ?? null;
    setChosen(template);
  };
  const over = ids.length > MAX_BULK_PEOPLE;
  const flags = catalog.data?.flags ?? [];

  const choosePeople = () => {
    usePermissionSelection.getState().start();
    back();
  };

  return (
    <Frame title="Templates" testID="permissions-templates-screen" onRefresh={() => templates.refetch()}>
      {ids.length > 0 ? (
        <Group>
          {over ? (
            <Banner testID="permissions-templates-limit" tone="warn" title={tooManyPeopleMessage(ids.length)} />
          ) : (
            <Text role="subhead" tone="lagoon" testID="permissions-templates-people" accessibilityLiveRegion="polite">
              Applying to {peopleCount(ids.length)}
            </Text>
          )}
        </Group>
      ) : (
        <Group>
          <Banner
            testID="permissions-templates-pick"
            tone="warn"
            icon="people"
            title="Pick people first"
            message="Select people on the Permissions screen, then choose Apply template."
            action={{ label: 'Choose people', onPress: choosePeople }}
          />
        </Group>
      )}

      {templates.data !== undefined ? (
        templates.data.length > 0 ? (
          <Group footer="Templates are made on the website. Applying one sets all 18 permissions.">
            <Section title="Templates" variant="small">
              <Card separatorInset={16} testID="permissions-templates">
                {templates.data.map((template) => (
                  <Row
                    key={template.id}
                    ref={(node: View | null) => {
                      if (node) rows.current.set(template.id, node);
                      else rows.current.delete(template.id);
                    }}
                    testID={`template-row-${template.id}`}
                    title={template.name}
                    subtitle={template.description?.trim() ? template.description : undefined}
                    value={`${template.flag_count} on`}
                    accessibilityLabel={`${template.name}, ${permissionsCount(template.flag_count)} on`}
                    accessibilityHint={ids.length > 0 && !over ? 'Shows what applying it would do' : 'Shows what it turns on'}
                    onPress={() => openTemplate(template)}
                  />
                ))}
              </Card>
            </Section>
          </Group>
        ) : (
          <Group>
            <EmptyState testID="permissions-templates-empty" icon="clip" tone="fill" title="No templates yet" message="Templates made on the website will appear here." />
          </Group>
        )
      ) : templates.isError ? (
        isForbidden(templates.error) ? (
          <Group>
            <ForbiddenState />
          </Group>
        ) : (
          <Group>
            <ErrorState
              testID="permissions-templates-error"
              title="Couldn't load templates"
              error={templates.error as ErrorLike}
              onRetry={() => void templates.refetch()}
              retrying={templates.isFetching}
            />
          </Group>
        )
      ) : templates.fetchStatus === 'paused' ? (
        <Group>
          <ErrorState
            testID="permissions-templates-error"
            title="Couldn't load templates"
            error={{ code: 'network', status: 0 }}
            onRetry={() => void templates.refetch()}
            retrying={false}
          />
        </Group>
      ) : (
        <Group testID="permissions-templates-loading">
          <SkeletonRow count={3} leading="none" card />
        </Group>
      )}

      <Sheet
        visible={chosen !== null}
        onClose={() => setChosen(null)}
        title={chosen?.name ?? 'Template'}
        subtitle={chosen?.description?.trim() ? chosen.description : undefined}
        detents={['fit', 'large']}
        opener={opener}
      >
        {chosen ? <TemplateSheetBody template={chosen} flags={flags} ids={over ? [] : ids} tooMany={over} onDone={() => setChosen(null)} onApplied={back} /> : null}
      </Sheet>
    </Frame>
  );
}

interface TemplateSheetBodyProps {
  template: Template;
  flags: readonly FlagInfo[];
  /** The people to apply it to; empty when none are picked (or too many): the sheet then only shows what it turns on. */
  ids: readonly number[];
  /** More than 200 people are picked: nothing can be applied until fewer are. */
  tooMany?: boolean;
  onDone: () => void;
  /** After a successful apply: the screen leaves (back to the list, which has been refreshed). */
  onApplied: () => void;
}

/** What a template turns on, and, with people picked, what applying it would do and the button that does it. */
function TemplateSheetBody({ template, flags, ids, tooMany = false, onDone, onApplied }: TemplateSheetBodyProps) {
  const { space } = useTheme();
  const client = useQueryClient();
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  const canApply = ids.length > 0;
  const preview = useTemplatePreview(canApply ? template.id : null, ids);

  const label = (key: string) => flags.find((flag) => flag.key === key)?.label || key;
  const turnsOn = Object.keys(template.flags).filter((key) => template.flags[key] === true).map(label);
  const people = preview.data?.users ?? ids.length;

  const apply = async () => {
    const yes = await confirm({
      title: `Apply "${template.name}" to ${peopleCount(people)}?`,
      message: `${TEMPLATE_WARNING} The history of each person keeps a record of what changed.`,
      confirmLabel: 'Apply template',
      destructive: true,
    });
    if (!yes) return;
    setBusy(true);
    try {
      const answer = await applyTemplate(template.id, ids);
      toast({ message: `Template applied to ${peopleCount(answer.updated)}.` });
      usePermissionSelection.getState().stop();
      void refreshPermissions(client);
      onDone();
      onApplied();
    } catch (error) {
      haptic('error');
      toast({ message: writeFailureMessage(error), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View testID="permissions-template-sheet" style={{ gap: space.md, paddingBottom: space.lg }}>
      <Card padded>
        <Text role="caption" tone="muted" accessibilityRole="header">
          Turns on
        </Text>
        <Text role="subhead" testID="permissions-template-flags">
          {turnsOn.length > 0 ? turnsOn.join(', ') : 'Nothing: it switches every permission off.'}
        </Text>
      </Card>

      {canApply ? (
        preview.data !== undefined ? (
          <>
            <Card padded testID="permissions-template-preview">
              <View
                accessible
                accessibilityLabel={`${peopleCount(preview.data.users)}. ${permissionsCount(preview.data.grants)} switched on. ${permissionsCount(preview.data.removals)} switched off.`}
                style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}
              >
                <Stat testID="permissions-preview-people" value={preview.data.users} label="People" />
                <Stat testID="permissions-preview-grants" value={preview.data.grants} label="Switched on" />
                <Stat testID="permissions-preview-removals" value={preview.data.removals} label="Switched off" />
              </View>
            </Card>
            <Banner testID="permissions-template-warning" tone="danger" icon="alert" title={TEMPLATE_WARNING} />
            <Button
              testID="permissions-template-apply"
              label="Apply template"
              variant="danger"
              block
              loading={busy}
              disabled={!online || preview.data.users === 0}
              onPress={() => void apply()}
            />
          </>
        ) : preview.isError ? (
          <ErrorState
            testID="permissions-template-preview-error"
            title="Couldn't check the change"
            error={preview.error as ErrorLike}
            onRetry={() => void preview.refetch()}
            retrying={preview.isFetching}
          />
        ) : preview.fetchStatus === 'paused' ? (
          // No connection: the preview cannot be asked for, so say so with "Try again" instead of a skeleton that never ends.
          <ErrorState
            testID="permissions-template-preview-error"
            title="Couldn't check the change"
            error={{ code: 'network', status: 0 }}
            onRetry={() => void preview.refetch()}
            retrying={false}
          />
        ) : (
          <SkeletonRow testID="permissions-template-preview-loading" count={2} leading="none" lines={1} card />
        )
      ) : (
        <Text role="caption" tone="muted">
          {tooMany ? `A template can be applied to ${MAX_BULK_PEOPLE} people at most. Pick fewer people first.` : 'To apply it, pick people on the Permissions screen first.'}
        </Text>
      )}
    </View>
  );
}

function Stat({ value, label, testID }: { value: number; label: string; testID: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text role="title2" tone="lagoon" tabular testID={testID}>
        {value}
      </Text>
      <Text role="caption" tone="muted" style={{ textAlign: 'center' }}>
        {label}
      </Text>
    </View>
  );
}
