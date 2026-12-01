/**
 * Stand-in screens for the route files' test: each one draws its name (and the id a route hands it), and nothing else.
 * For tests only.
 */
import { Text } from 'react-native';

export function LogMentionsScreen() {
  return <Text testID="screen:log">Log mentions</Text>;
}

export function BatchesScreen() {
  return <Text testID="screen:batches">Batches</Text>;
}

export function BatchScreen({ id }: { id: string }) {
  return <Text testID="screen:batch">{`Batch ${id}`}</Text>;
}

export function EditBatchScreen({ id }: { id: string }) {
  return <Text testID="screen:edit">{`Edit ${id}`}</Text>;
}

export function MyMentionsScreen() {
  return <Text testID="screen:mine">My mentions</Text>;
}
