import { useLocalSearchParams } from 'expo-router';

import { TemplateBuilderScreen } from '@/modules/audit/templates/screens/TemplateBuilderScreen';

/** /m/audit/templates/7: the builder of a saved template (the website's `/audit/template_builder?id=7`). The screen is in src/modules/audit/templates. */
export default function TemplateRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  // An id that is not one string (a query that repeats the param) is not a template: '0' is read as missing, not as New template.
  return <TemplateBuilderScreen id={typeof id === 'string' ? id : '0'} />;
}
