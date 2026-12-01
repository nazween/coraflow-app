import React from 'react';
import { View } from 'react-native';

import { Sheet, useTheme, type SheetProps } from '@/ui';

export interface FormSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** The row or button that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: SheetProps['opener'];
  children: React.ReactNode;
}

/**
 * A large sheet that holds a form, with the form's own Save at the end of its content, in the flow: a sheet scrolls, so a bar
 * cannot float over what is inside one. The form is rendered only while the sheet is open, so each opening starts from the
 * saved values.
 */
export function FormSheet({ visible, title, subtitle, onClose, opener, children }: FormSheetProps) {
  const { space } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle} detents={['large']} opener={opener}>
      <View style={{ gap: space.md }}>{children}</View>
    </Sheet>
  );
}
