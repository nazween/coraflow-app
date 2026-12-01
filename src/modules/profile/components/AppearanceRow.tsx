import React, { useRef, useState } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';

import { Card, Icon, Row, Sheet, haptic, toast, useTheme, type IconName, type SheetProps } from '@/ui';
import { APPEARANCE_CHOICES, APPEARANCE_LABELS, setAppearance, useAppearance, type AppearanceChoice } from '@/ui/theme';

/** What each choice looks like in the list: the phone for System, the sun for Light, the moon for Dark. */
const CHOICE_ICONS: Readonly<Record<AppearanceChoice, IconName>> = { system: 'phone', light: 'sun', dark: 'moon' };

/** The one-line hint under the sheet's title. Evaluated when the sheet draws, so it names the right kind of phone. */
export function appearanceHint(): string {
  return Platform.OS === 'ios' ? "System follows your iPhone's setting" : "System follows your phone's setting";
}

/** What a screen reader says for one choice: "Appearance, Dark" plus "selected" from the checked state. */
export function appearanceChoiceLabel(choice: AppearanceChoice): string {
  return `Appearance, ${APPEARANCE_LABELS[choice]}`;
}

/**
 * The three choices as a checked list: System, Light, Dark. A tap puts the choice in force at once (the whole app and the
 * phone's own parts switch while the sheet is still open) and stores it on this phone. Each row is at least 58 pt high and
 * grows with the text size; a screen reader hears "Appearance, Dark, selected".
 */
export function AppearanceOptions() {
  const choice = useAppearance();
  const { color } = useTheme();

  const choose = (next: AppearanceChoice) => {
    if (next === choice) return;
    void haptic('selection');
    AccessibilityInfo.announceForAccessibility?.(`${appearanceChoiceLabel(next)}, selected`);
    void setAppearance(next).then((saved) => {
      if (!saved) toast({ message: "Couldn't remember that on this phone. It lasts until you close the app.", tone: 'info' });
    });
  };

  return (
    <View testID="appearance-group" accessibilityRole="radiogroup" accessibilityLabel="Appearance">
      <Card testID="appearance-options">
        {APPEARANCE_CHOICES.map((value) => {
          const selected = value === choice;
          return (
            <Row
              key={value}
              testID={`appearance-option-${value}`}
              icon={CHOICE_ICONS[value]}
              title={APPEARANCE_LABELS[value]}
              chevron={false}
              trailing={selected ? <Icon name="check" size={22} color={color.lagoon} strokeWidth="strong" /> : undefined}
              onPress={() => choose(value)}
              accessibilityRole="radio"
              accessibilityLabel={appearanceChoiceLabel(value)}
              accessibilityState={{ checked: selected }}
            />
          );
        })}
      </Card>
    </View>
  );
}

export interface AppearanceSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: SheetProps['opener'];
}

/** The Appearance sheet: its title, the one-line hint and the three choices. */
export function AppearanceSheet({ visible, onClose, opener }: AppearanceSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} opener={opener} title="Appearance" subtitle={appearanceHint()} detents={['fit']}>
      <AppearanceOptions />
    </Sheet>
  );
}

/**
 * The "Appearance" row of the Me tab, with the current choice as its value ("System" until the person picks one). It opens the
 * Appearance sheet. The choice belongs to this phone: it is kept through sign-out and is never sent to the server.
 */
export function AppearanceRow() {
  const choice = useAppearance();
  const [open, setOpen] = useState(false);
  const opener = useRef<View>(null);
  const label = APPEARANCE_LABELS[choice];

  return (
    <>
      <Row
        ref={opener}
        testID="appearance-row"
        icon="moon"
        title="Appearance"
        value={label}
        onPress={() => setOpen(true)}
        accessibilityLabel={`Appearance, ${label}`}
        accessibilityHint="Choose System, Light or Dark"
      />
      <AppearanceSheet visible={open} onClose={() => setOpen(false)} opener={opener} />
    </>
  );
}
