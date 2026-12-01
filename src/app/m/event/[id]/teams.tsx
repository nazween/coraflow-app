import { useLocalSearchParams } from 'expo-router';

import { eventIdParam } from '@/modules/event/hooks';
import { TeamsScreen } from '@/modules/event/screens/TeamsScreen';

/** /m/event/<id>/teams: the teams of a team event, with "Join this team". */
export default function EventTeamsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TeamsScreen id={eventIdParam(id)} />;
}
