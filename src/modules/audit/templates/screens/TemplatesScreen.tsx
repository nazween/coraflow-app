/**
 * The templates list (`/m/audit/templates`; parity rows AUD-11, AUD-14 and AUD-15; task C-APP-AUD-04).
 *
 * Every template that is not archived, newest change first, as the website's list (templates.blade.php): its status as a pill, its name,
 * its category, how many sections and questions it has, and when it was last changed; a search over the name, the description and the
 * category; and the website's three filters, All, Published and Drafts.
 *
 * A row opens the template. A person with `audit.templates` also gets New template, and a More actions button on every row with Publish
 * (or Unpublish) and Delete: Delete asks first, in a destructive sheet, and both are online only. Without the capability the list is
 * read only and a template opens as an outline that cannot be changed.
 */
import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useMutation , useQueryClient } from '@tanstack/react-query';

import { useCaps } from '@/lib/modules';
import { isApiError } from '@/lib/api';
import { requireOnline, useIsOnline } from '@/lib/net';
import { useOutbox } from '@/lib/outbox';
import { invalidateForNotice, useApiQuery } from '@/lib/query';
import { ActionSheet, Card, EmptyState, ErrorState, ForbiddenState, GlassButton, Group, NavBar, OfflineBanner, Screen, SearchField, Segmented, SkeletonRow, confirm, haptic, toast, useTheme, type ConfirmOptions, type SheetProps } from '@/ui';

import { AUDIT_MODULE, type AuditMeta } from '../../api';
import { StateFrame } from '../../core/components/StateFrame';
import { fetchTemplates } from '../../core/data';
import { NO_ACCESS_MESSAGE, isForbiddenError, useGoBack, useOpen } from '../../core/hooks';
import { zoneOf } from '../../dates';
import { auditKeys } from '../../keys';
import type { TemplateSummary } from '../../schemas';
import { deleteTemplate, setTemplatePublished, templateNotice } from '../api';
import { TEMPLATE_FILTERS, filterTemplates, isTemplateFilter, type TemplateFilter } from '../format';
import { AUDIT_HOME } from '../../core/routes';
import { NEW_TEMPLATE_ROUTE, templateRoute } from '../routes';
import { TemplateRow } from '../components/TemplateRow';

/** What the list query keeps: the rows and the answer's `meta` (its zone, for the dates). */
export type TemplatesPage = { data: TemplateSummary[]; meta?: AuditMeta | undefined };

export interface TemplatesScreenProps {
  /** The status filter to open on (`/m/audit/templates?filter=draft`). Default all. */
  filter?: string;
}

export const DELETE_TITLE = 'Delete this template?';
export const DELETE_MESSAGE = 'It will no longer appear in lists, and no new inspection can start from it. This cannot be undone.';
export const DELETED_MESSAGE = 'Template deleted';
export const PUBLISHED_MESSAGE = 'Template published';
export const UNPUBLISHED_MESSAGE = 'Template unpublished';
export const DELETE_FAILED_MESSAGE = "We couldn't delete that template. Try again.";
export const PUBLISH_FAILED_MESSAGE = "We couldn't publish that template. Try again.";
export const UNPUBLISH_FAILED_MESSAGE = "We couldn't unpublish that template. Try again.";

function withStatus(page: TemplatesPage | undefined, id: number, published: boolean): TemplatesPage | undefined {
  return page === undefined ? page : { ...page, data: page.data.map((row) => (row.id === id ? { ...row, is_published: published } : row)) };
}

/** "4 templates · 3 published": the line under the title. */
export function templatesSummary(rows: readonly Pick<TemplateSummary, 'is_published'>[]): string {
  if (rows.length === 0) return '';
  const published = rows.filter((row) => row.is_published).length;
  const count = `${String(rows.length)} ${rows.length === 1 ? 'template' : 'templates'}`;
  return published === 0 ? `${count}, none published` : `${count} · ${String(published)} published`;
}

export function TemplatesScreen({ filter: initialFilter }: TemplatesScreenProps) {
  const { space } = useTheme();
  const goBack = useGoBack(AUDIT_HOME);
  const open = useOpen();
  const client = useQueryClient();
  const online = useIsOnline();
  const caps = useCaps();
  const access = caps.can('audit.access');
  const canEdit = caps.can('audit.templates');
  const { pending } = useOutbox(AUDIT_MODULE);

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<TemplateFilter>(isTemplateFilter(initialFilter) ? initialFilter : 'all');
  const [menu, setMenu] = useState<{ template: TemplateSummary; opener: SheetProps['opener'] } | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  // The bar's own button, so a screen reader's focus goes back to it when a sheet closes.
  const newRef = useRef<View>(null);

  const templates = useApiQuery<TemplateSummary[], AuditMeta, TemplatesPage>(auditKeys.templates(), ({ signal }) => fetchTemplates(false, signal), {
    enabled: access,
    select: (page) => page,
  });

  const publish = useMutation({
    mutationFn: ({ id, published }: { id: number; published: boolean }) => setTemplatePublished(id, published),
    // The website's own optimistic list: the pill changes at once and goes back when the server refuses.
    onMutate: async ({ id, published }) => {
      await client.cancelQueries({ queryKey: auditKeys.templates() });
      const previous = client.getQueryData<TemplatesPage>(auditKeys.templates());
      client.setQueryData<TemplatesPage>(auditKeys.templates(), (page) => withStatus(page, id, published));
      return { previous };
    },
    onError: (error, { published }, context) => {
      if (context?.previous !== undefined) client.setQueryData(auditKeys.templates(), context.previous);
      toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : published ? PUBLISH_FAILED_MESSAGE : UNPUBLISH_FAILED_MESSAGE, tone: 'danger' });
      void haptic('error');
    },
    onSuccess: (_result, { id, published }) => {
      void invalidateForNotice(client, templateNotice(id));
      toast({ message: published ? PUBLISHED_MESSAGE : UNPUBLISHED_MESSAGE, tone: 'success' });
      void haptic('success');
    },
  });

  const remove = useCallback(
    async (template: TemplateSummary, opener?: ConfirmOptions['opener']) => {
      let allowed = false;
      requireOnline(
        () => {
          allowed = true;
        },
        { toast },
      );
      if (!allowed) return;
      const sure = await confirm({ title: DELETE_TITLE, message: DELETE_MESSAGE, confirmLabel: 'Delete', destructive: true, opener });
      if (!sure) return;
      void haptic('warning');
      setDeleting(template.id);
      try {
        await deleteTemplate(template.id);
      } catch (error) {
        toast({ message: isForbiddenError(error) ? NO_ACCESS_MESSAGE : DELETE_FAILED_MESSAGE, tone: 'danger' });
        void haptic('error');
        return;
      } finally {
        setDeleting(null);
      }
      client.setQueryData<TemplatesPage>(auditKeys.templates(), (page) => (page === undefined ? page : { ...page, data: page.data.filter((row) => row.id !== template.id) }));
      // The cached copy of the template goes too, so a link that opens it later asks the server and hears that it is gone.
      client.removeQueries({ queryKey: auditKeys.template(template.id) });
      void invalidateForNotice(client, templateNotice(template.id));
      toast({ message: DELETED_MESSAGE, tone: 'success' });
      void haptic('success');
    },
    [client],
  );

  if (!access) {
    return (
      <StateFrame title="Templates" onBack={goBack} testID="audit-templates-forbidden-screen">
        <ForbiddenState testID="audit-templates-forbidden" />
      </StateFrame>
    );
  }

  const rows = templates.data?.data;
  const zone = zoneOf(templates.data?.meta);
  const shown = rows === undefined ? [] : filterTemplates(rows, query, status);
  const forbidden = isApiError(templates.error) && templates.error.isForbidden();
  const filtered = query.trim() !== '' || status !== 'all';
  const busy = deleting !== null || publish.isPending;
  const picked = menu?.template;

  const actions = picked
    ? [
        {
          label: picked.is_published ? 'Unpublish' : 'Publish',
          icon: picked.is_published ? ('pencil' as const) : ('check-circle' as const),
          disabled: busy,
          onPress: () =>
            requireOnline(() => publish.mutate({ id: picked.id, published: !picked.is_published }), { toast }),
        },
        {
          label: 'Delete',
          icon: 'x-circle' as const,
          destructive: true,
          disabled: busy,
          onPress: () => requireOnline(() => void remove(picked, menu?.opener), { toast }),
        },
      ]
    : [];

  return (
    <>
      <Screen
        testID="audit-templates"
        onRefresh={() => templates.refetch()}
        navBar={
          <NavBar
            testID="audit-templates-nav"
            title="Templates"
            largeTitle
            subtitle={rows === undefined ? undefined : templatesSummary(rows)}
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
            trailing={canEdit ? <GlassButton ref={newRef} icon="plus" accessibilityLabel="New template" testID="audit-templates-new" onPress={() => open(NEW_TEMPLATE_ROUTE)} /> : undefined}
          />
        }
        contentContainerStyle={{ paddingHorizontal: space.gutter, paddingTop: space.sm, gap: space.md }}
      >
        {!online ? <OfflineBanner testID="audit-offline" status="offline" pendingCount={pending} /> : null}

        {rows === undefined && forbidden ? <ForbiddenState testID="audit-templates-forbidden" /> : null}
        {rows === undefined && templates.isPending ? (
          <Group>
            <Card>
              <SkeletonRow count={5} lines={2} />
            </Card>
          </Group>
        ) : null}
        {rows === undefined && templates.isError && !forbidden ? (
          <ErrorState testID="audit-templates-error" title="Couldn't load the templates" error={templates.error} onRetry={() => void templates.refetch()} retrying={templates.isFetching} />
        ) : null}

        {rows === undefined ? null : (
          <>
            <SearchField testID="audit-templates-search" value={query} onChange={setQuery} placeholder="Search templates" onCancel={() => setQuery('')} />
            <Segmented
              testID="audit-templates-status"
              accessibilityLabel="Status"
              value={status}
              onChange={(value) => {
                if (isTemplateFilter(value)) setStatus(value);
              }}
              options={TEMPLATE_FILTERS.map((entry) => ({
                ...entry,
                count: filterTemplates(rows, '', entry.value).length,
              }))}
            />
            <Group>
              {shown.length > 0 ? (
                <Card testID="audit-templates-list">
                  {shown.map((template) => (
                    <TemplateRow
                      key={template.id}
                      template={template}
                      zone={zone}
                      busy={deleting === template.id}
                      onOpen={(row) => open(templateRoute(row.id))}
                      onMore={canEdit ? (row, opener) => setMenu({ template: row, opener }) : undefined}
                    />
                  ))}
                </Card>
              ) : (
                <EmptyState
                  testID={filtered ? 'audit-templates-no-match' : 'audit-templates-empty'}
                  icon="board"
                  title={filtered ? 'No templates match' : 'No templates yet'}
                  message={filtered ? 'Try another word, or another status.' : canEdit ? 'Tap New template at the top to create your first one.' : 'Templates that are created show up here.'}
                  action={filtered ? { label: 'Clear the search and the status', onPress: () => { setQuery(''); setStatus('all'); } } : undefined}
                />
              )}
            </Group>
          </>
        )}
      </Screen>

      <ActionSheet
        visible={menu !== null}
        onClose={() => setMenu(null)}
        opener={menu?.opener}
        title={picked?.name}
        actions={actions}
      />
    </>
  );
}
