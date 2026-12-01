/**
 * A stand-in for the opskit's SignaturePad, which is a Skia canvas that a test cannot draw on. Tests only. It lives in a file of its own
 * so that a `jest.mock` factory can load it without loading the module under test.
 */
import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

/** The data URL the fake pad hands out. It is not a picture: the stand-in portal never opens it. */
export const FAKE_SIGNATURE = 'data:image/png;base64,SIGNED';

/** What the next `toDataUrl()` of every pad does before it answers. Tests only. */
let nextDrawing: { refuse?: Error; wait?: Promise<void> } | null = null;

/**
 * Makes the next `toDataUrl()` reject with this error, as the real pad does for a signature that is too detailed to send (its
 * `SignatureTooLargeError`) or for a phone that could not draw the picture (a plain Error). Tests only.
 */
export function refuseNextDrawing(error: Error): void {
  nextDrawing = { refuse: error };
}

/** Makes the next `toDataUrl()` wait until the function it answers is called, as an export that is still drawing does. Tests only. */
export function holdNextDrawing(): () => void {
  let release = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  nextDrawing = { wait };
  return release;
}

/**
 * A stand-in for the opskit's TimeField (a wheel in a sheet, which the date kit's own tests drive): a text box that takes "HH:MM", with
 * the field's label and error. The real field has its own tests; these tests are about what the screen does with the time.
 */
function FakeTimeField(props: { value?: string | null; onChange: (value: string) => void; label?: string; error?: string; testID?: string; accessibilityLabel?: string }) {
  return (
    <View testID={props.testID}>
      <TextInput
        testID={props.testID ? `${props.testID}-input` : undefined}
        accessibilityLabel={props.accessibilityLabel ?? props.label}
        value={props.value ?? ''}
        onChangeText={props.onChange}
      />
      {props.error ? <Text>{props.error}</Text> : null}
    </View>
  );
}

/**
 * The opskit with its SignaturePad and TimeField replaced (a Skia canvas and a wheel that a test cannot drive here): the pad is one
 * button, "Draw test signature", that signs, with the same handle (`toDataUrl`, `isEmpty`, `clear`). A test can make the next
 * `toDataUrl()` refuse or wait (`refuseNextDrawing`, `holdNextDrawing`). Use it through
 * `jest.mock('@/features/opskit', () => require('...').withFakePad())`.
 */
export function withFakePad() {
  const actual = jest.requireActual('@/features/opskit');
  const FakePad = React.forwardRef(function FakePad(
    props: { onChange?: (url: string | null) => void; accessibilityLabel?: string },
    ref: React.Ref<{ clear(): void; isEmpty(): boolean; toDataUrl(): Promise<string | null> }>,
  ) {
    const [signed, setSigned] = React.useState(false);
    React.useImperativeHandle(ref, () => ({
      clear: () => {
        setSigned(false);
        props.onChange?.(null);
      },
      isEmpty: () => !signed,
      toDataUrl: async () => {
        // What a test asked for the next reading: wait first, or refuse with the kit's kind of error.
        const once = nextDrawing;
        nextDrawing = null;
        if (once?.wait) await once.wait;
        if (once?.refuse) throw once.refuse;
        return signed ? FAKE_SIGNATURE : null;
      },
    }));
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Draw test signature, ${props.accessibilityLabel ?? 'pad'}`}
        onPress={() => {
          setSigned(true);
          props.onChange?.(FAKE_SIGNATURE);
        }}
      >
        <Text>{signed ? 'Signed' : 'Sign here'}</Text>
      </Pressable>
    );
  });
  return { ...actual, SignaturePad: FakePad, TimeField: FakeTimeField };
}
