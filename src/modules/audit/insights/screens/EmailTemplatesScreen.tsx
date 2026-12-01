/**
 * E-mail templates list. Anyone with audit access can open one. Add, edit and delete need `audit.settings`.
 */
import React from 'react';

import { useApiQuery } from '@/lib/query';
import { Card, EmptyState, ForbiddenState, Group, Row } from '@/ui';

import { useGoBack, useOpen } from '../../core/hooks';
import { auditKeys } from '../../keys';
import { fetchEmailTemplates } from '../api';
import { InsightFrame, LoadBlock } from '../components/Parts';
import { useInsightAccess } from '../hooks';
import { SETTINGS_ROUTE, emailTemplateRoute } from '../routes';

function EmailList({ canWrite }: { canWrite: boolean }) {
  const goBack = useGoBack(SETTINGS_ROUTE);
  const open = useOpen();
  const templates = useApiQuery(auditKeys.settings('email_templates'), ({ signal }) => fetchEmailTemplates(signal));

  return (
    <InsightFrame
      title="Email templates"
      testID="audit-email"
      onBack={goBack}
      trailing={canWrite ? { icon: 'plus', label: 'Add email template', onPress: () => open(emailTemplateRoute('new')) } : undefined}
      onRefresh={() => templates.refetch()}
      refreshing={templates.isRefetching}
    >
      <LoadBlock query={templates} title="Couldn't load email templates" testID="audit-email-list">
        {(rows) => (
          <Group testID="audit-email-rows">
            {rows.length === 0 ? (
              <EmptyState
                testID="audit-email-empty"
                icon="mail"
                title="No email templates yet"
                message={canWrite ? 'Add a message to send with an inspection report.' : undefined}
                action={canWrite ? { label: 'Add email template', onPress: () => open(emailTemplateRoute('new')) } : undefined}
              />
            ) : (
              <Card>
                {rows.map((template) => (
                  <Row
                    key={template.id}
                    testID={`audit-email-${template.id}`}
                    icon="mail"
                    title={template.name}
                    subtitle={template.templateName ?? template.subject}
                    chevron
                    onPress={() => open(emailTemplateRoute(template.id))}
                    accessibilityLabel={template.name}
                  />
                ))}
              </Card>
            )}
          </Group>
        )}
      </LoadBlock>
    </InsightFrame>
  );
}

export function EmailTemplatesScreen() {
  const access = useInsightAccess();
  const goBack = useGoBack(SETTINGS_ROUTE);
  if (!access.access) {
    return (
      <InsightFrame title="Email templates" onBack={goBack} testID="audit-email">
        <Group>
          <ForbiddenState testID="audit-email-forbidden" />
        </Group>
      </InsightFrame>
    );
  }
  return <EmailList canWrite={access.settings} />;
}
