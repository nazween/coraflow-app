import { useLocalSearchParams } from 'expo-router';

import { TemplatesScreen } from '@/modules/audit/templates/screens/TemplatesScreen';

/** /m/audit/templates: the templates list. `?filter=draft` opens it on the drafts. The screen is in src/modules/audit/templates. */
export default function TemplatesRoute() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  return <TemplatesScreen filter={typeof filter === 'string' ? filter : undefined} />;
}
