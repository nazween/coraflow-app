import React, { useMemo, useRef } from 'react';
import { View } from 'react-native';

import { GlassButton, Icon, Pill, PressableScale, Text, useTheme, type SheetProps } from '@/ui';

import type { LegacyZone } from '../../dates';
import type { TemplateSummary } from '../../schemas';
import { templateChanged, templateMeta, templateSpoken } from '../format';

/** The status of a template as a pill: an icon and a word, never colour alone (teal for Published, coral for Draft). */
export function TemplateStatusPill({ published, testID }: { published: boolean; testID?: string }) {
  return <Pill testID={testID} tone={published ? 'teal' : 'coral'} icon={published ? 'check-circle' : 'pencil'} label={published ? 'Published' : 'Draft'} />;
}

export interface TemplateRowProps {
  template: TemplateSummary;
  /** The zone of the answer's dates (`meta.tz`). */
  zone?: LegacyZone;
  /** Called when the row is pressed: the builder, or the read-only outline. */
  onOpen: (template: TemplateSummary) => void;
  /** Given for a person with `audit.templates`: the row then has a More actions button. `opener` is that button. */
  onMore?: (template: TemplateSummary, opener: SheetProps['opener']) => void;
  /** The row's own actions wait while its template is being deleted. */
  busy?: boolean;
}

/**
 * One template of the list: its status as a leading pill, its name, and under it the category, the counts and the last change.
 * The open control and More actions are siblings. A row that is itself a button would hide More actions from a screen reader, and that
 * button is the only way to publish or delete. A person who may not edit gets a chevron instead of More actions.
 */
export function TemplateRow({ template, zone, onOpen, onMore, busy = false }: TemplateRowProps) {
  const moreRef = useRef<View>(null);
  const { color, space } = useTheme();
  const subtitle = useMemo(() => [templateMeta(template), templateChanged(template, zone)].filter((part) => part !== '').join('\n'), [template, zone]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: space.rowMinHeight, paddingTop: 10, paddingBottom: 10, paddingStart: space.lg, paddingEnd: 14 }}>
      <PressableScale
        testID={`audit-template-${template.id}`}
        scaleTo={1}
        pressedOpacity={1}
        accessibilityRole="button"
        accessibilityLabel={templateSpoken(template, zone)}
        accessibilityHint={onMore ? 'Opens the template builder' : 'Opens the template'}
        onPress={() => onOpen(template)}
        style={({ pressed }) => [{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: space.hit }, pressed ? { backgroundColor: color.pressed } : null]}
      >
        <TemplateStatusPill published={template.is_published} testID={`audit-template-status-${template.id}`} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="callout">{template.name}</Text>
          {subtitle === '' ? null : (
            <Text role="caption" tone="muted">
              {subtitle}
            </Text>
          )}
        </View>
        {onMore ? null : <Icon name="chev-r" size={18} color={color.chevron} strokeWidth="strong" />}
      </PressableScale>
      {onMore ? (
        <GlassButton
          ref={moreRef}
          testID={`audit-template-more-${template.id}`}
          icon="menu"
          accessibilityLabel={`More actions for ${template.name}`}
          disabled={busy}
          onPress={() => onMore(template, moreRef)}
        />
      ) : null}
    </View>
  );
}
