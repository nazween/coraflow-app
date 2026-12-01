import { useLocalSearchParams } from 'expo-router';

import { emailTemplateId } from '@/modules/audit/insights/routes';
import { EmailTemplateScreen } from '@/modules/audit/insights/screens/EmailTemplateScreen';

/** /m/audit/settings/email-templates/[id]. `new` starts a template. A bad id is not found and is not requested as 0. */
export default function EmailTemplateRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <EmailTemplateScreen id={emailTemplateId(id)} />;
}
