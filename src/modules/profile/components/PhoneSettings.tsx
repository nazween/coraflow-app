import React from 'react';

import { Card, Group, Section } from '@/ui';

import { AppearanceRow } from './AppearanceRow';
import { FaceIdRow, useFaceIdUnlock } from './FaceIdRow';

/**
 * "On this phone" (mockup phone 8): the settings that belong to this phone and not to the person, so no sign-out clears them.
 * Appearance is always there (System, Light or Dark). "Face ID unlock" joins it only where the account may use it, the phone has
 * biometrics and the phone is not shared.
 */
export function PhoneSettings() {
  const faceId = useFaceIdUnlock();
  return (
    <Group>
      <Section title="On this phone" variant="small">
        <Card testID="phone-settings">
          <AppearanceRow />
          {faceId.visible ? <FaceIdRow enabled={faceId.enabled} busy={faceId.busy} onChange={(next) => void faceId.change(next)} /> : null}
        </Card>
      </Section>
    </Group>
  );
}
