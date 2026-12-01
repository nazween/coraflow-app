import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, TextArea, useTheme } from '@/ui';

import { COMMENT_MAX } from '../schemas';

/** From this many characters left, the box says how many are left. */
const WARN_AT = 500;

export interface CommentComposerProps {
  /**
   * Sends the words. The box empties at once (the thread shows the comment as "Sending" from the outbox), and the keyboard stays up
   * so the next comment can be typed. Resolve false when nothing could be saved: the words then come back into the box.
   */
  onSend: (body: string) => Promise<boolean> | boolean | void;
  testID?: string;
}

/**
 * The comment box: a text area that grows with its words (up to 5000 characters) and a Send button, in one bar the screen pins above
 * the keyboard. Send is off while the box holds only spaces. The characters left show once fewer than 500 remain.
 */
export function CommentComposer({ onSend, testID = 'task-composer' }: CommentComposerProps) {
  const { color, space } = useTheme();
  const [text, setText] = useState('');
  const body = text.trim();
  const left = COMMENT_MAX - text.length;

  const send = async () => {
    if (body === '') return;
    const sent = text;
    setText('');
    const saved = await onSend(body);
    if (saved === false) setText((current) => (current === '' ? sent : current));
  };

  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: space.sm,
        paddingHorizontal: space.gutter,
        paddingVertical: space.sm,
        backgroundColor: color.bg,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: color.sep,
      }}
    >
      <TextArea
        testID={`${testID}-input`}
        value={text}
        onChange={setText}
        accessibilityLabel="Write a comment"
        placeholder="Write a comment"
        minHeight={44}
        maxHeight={120}
        maxLength={COMMENT_MAX}
        hint={left <= WARN_AT ? `${left} characters left` : undefined}
        style={{ flex: 1 }}
      />
      <Button
        testID={`${testID}-send`}
        label="Send"
        accessibilityLabel="Send comment"
        disabled={body === ''}
        onPress={() => void send()}
      />
    </View>
  );
}
