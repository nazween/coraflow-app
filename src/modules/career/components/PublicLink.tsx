import React from 'react';
import { View } from 'react-native';

import { Button, Card, Text, toast, useTheme } from '@/ui';

import { copyLink, shareLink } from '../share';

export interface PublicLinkProps {
  /** The public page of the job on the website. */
  url: string;
  /** The job's title, for the words that go with a shared link. */
  title: string;
  testID?: string;
}

/**
 * The public link of a job: the address (long-press to select it), a "Copy link" button and a "Share" button. Both buttons
 * use the system share sheet (see `share.ts` for why), so a failure to open it is the only thing to report.
 */
export function PublicLink({ url, title, testID = 'job-public-link' }: PublicLinkProps) {
  const { space } = useTheme();

  const run = async (action: () => Promise<'copied' | 'shared' | 'failed'>) => {
    const result = await action();
    if (result === 'failed') toast({ message: "Couldn't open the share sheet. Try again.", tone: 'danger' });
    else if (result === 'copied') toast({ message: 'Link copied', tone: 'success' });
  };

  return (
    <Card padded testID={testID}>
      <Text role="caption" tone="muted">
        Public link
      </Text>
      <Text role="callout" selectable testID={`${testID}-url`} style={{ paddingTop: space.xs, paddingBottom: space.md }}>
        {url}
      </Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Button
            testID={`${testID}-copy`}
            variant="secondary"
            icon="copy"
            label="Copy link"
            accessibilityHint="Opens the share sheet, which has a Copy action"
            onPress={() => void run(() => copyLink(url))}
            block
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            testID={`${testID}-share`}
            variant="secondary"
            icon="share"
            label="Share"
            accessibilityLabel="Share link"
            onPress={() => void run(() => shareLink(title, url))}
            block
          />
        </View>
      </View>
    </Card>
  );
}
