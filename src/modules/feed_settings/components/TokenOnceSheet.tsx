import React from 'react';
import { View, type View as ViewType } from 'react-native';

import { Banner, Button, Sheet, Text, toast, useTheme } from '@/ui';

import { copyText } from '../copy';

export interface TokenOnceSheetProps {
  /** The new token, or null while no token is being shown. The sheet is open only while there is one. */
  token: string | null;
  /** The person closed the sheet. The owner must drop the token from its state here. */
  onClose: () => void;
  /** The control that opened it, so screen reader focus goes back there. */
  opener?: React.RefObject<ViewType | null>;
}

/**
 * Shows the Google Reviews import token once, with a Copy button (wave-D.md 5.6). The token comes in as a prop from the
 * screen's own state and goes nowhere else: it is not written to the query cache, not logged and not kept by this
 * component. The owner clears it when the sheet closes, and the server cannot show it again.
 */
export function TokenOnceSheet({ token, onClose, opener }: TokenOnceSheetProps) {
  const { color, radius, space } = useTheme();

  const copy = async () => {
    if (token === null) return;
    const result = await copyText(token);
    if (result === 'failed') toast({ message: "Couldn't copy. Press and hold the token to select it.", tone: 'danger' });
  };

  return (
    <Sheet
      visible={token !== null}
      onClose={onClose}
      title="New import token"
      subtitle="Copy it now. It is shown once."
      detents={['fit']}
      opener={opener}
    >
      <View style={{ gap: space.lg, paddingBottom: space.lg }}>
        <Banner tone="warn" icon="key" title="You will not see this token again" message="Give this one to anything that imported with the old token." />
        <View
          testID="import-token-box"
          style={{ backgroundColor: color.fill, borderRadius: radius.field, padding: space.lg }}
        >
          <Text role="callout" selectable testID="import-token">
            {token ?? ''}
          </Text>
        </View>
        <Button label="Copy" icon="copy" variant="primary" block onPress={copy} />
        <Button label="Done" variant="secondary" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
