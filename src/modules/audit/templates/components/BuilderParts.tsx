/**
 * Small parts of the template builder that the kit does not have as they are needed here (task C-APP-AUD-04).
 */
import React from 'react';
import { TextInput, View, type StyleProp, type TextStyle } from 'react-native';

import { Icon, Switch, Text, useTheme } from '@/ui';

import type { BuilderState } from '../builder/types';

/** Applies one change of the builder to its state (the functions of `../builder/reducer`). */
export type Change = (update: (state: BuilderState) => BuilderState) => void;

export interface SwitchRowProps {
  label: string;
  /** One line under the label. */
  description?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

/** A switch with its words on the left: the label, and what the switch does under it. The row is 44 pt tall at least. */
export function SwitchRow({ label, description, value, onChange, disabled = false, testID }: SwitchRowProps) {
  const { space } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, minHeight: space.hit }}>
      <View style={{ flex: 1 }}>
        <Text role="body">{label}</Text>
        {description ? <Text role="caption" tone="muted">{description}</Text> : null}
      </View>
      <Switch value={value} onChange={onChange} accessibilityLabel={label} accessibilityHint={description} disabled={disabled} />
    </View>
  );
}

export interface SectionNameInputProps {
  sectionKey: string;
  value: string;
  onChange: (name: string) => void;
  /** What a reader does with the name: the custom actions of a screen reader (Move up, Move down). */
  onAction?: (name: 'moveUp' | 'moveDown') => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  style?: StyleProp<TextStyle>;
}

/**
 * The name of a section, written in place in the section's header, as on the website. It is a text field of 44 pt at least in the
 * display face. For a screen reader it also carries Move up and Move down (the actions of the rotor), so a section can be reordered
 * without a grip.
 */
export function SectionNameInput({ sectionKey, value, onChange, onAction, canMoveUp = false, canMoveDown = false, style }: SectionNameInputProps) {
  const theme = useTheme();
  const { maxFontSizeMultiplier, ...type } = theme.type.section;
  const actions = [
    ...(canMoveUp ? [{ name: 'moveUp', label: 'Move section up' }] : []),
    ...(canMoveDown ? [{ name: 'moveDown', label: 'Move section down' }] : []),
  ];
  return (
    <TextInput
      testID={`audit-builder-section-name-${sectionKey}`}
      value={value}
      onChangeText={onChange}
      placeholder="Section name"
      placeholderTextColor={theme.color.muted}
      maxLength={300}
      returnKeyType="done"
      blurOnSubmit
      accessibilityLabel="Section name"
      accessibilityActions={onAction && actions.length > 0 ? actions : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'moveUp' || event.nativeEvent.actionName === 'moveDown') onAction?.(event.nativeEvent.actionName);
      }}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[type, { flex: 1, minHeight: theme.space.hit, paddingVertical: theme.space.xs, color: theme.color.text }, style]}
    />
  );
}

export const REFUSED_PART_MESSAGE = 'The server refused this part. Change it and save again.';

/** What marks a part of the template with a problem: the words, with an icon (never the colour alone). */
export function PartMark({ testID, message }: { testID?: string; message: string }) {
  const { color, space } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm }}>
      <Icon name="alert" size={16} color={color.danger} strokeWidth="strong" />
      <Text role="caption" tone="danger" style={{ flex: 1 }}>
        {message}
      </Text>
    </View>
  );
}

/** What marks a section or a question the server refused. A problem the app found itself is a `PartMark` with its own sentence. */
export function RefusedMark({ testID }: { testID?: string }) {
  return <PartMark testID={testID} message={REFUSED_PART_MESSAGE} />;
}
