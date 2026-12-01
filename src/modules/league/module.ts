import { defineModule } from '@/lib/modules';

import { leagueNoticeKeys } from './keys';

/**
 * National League (NL-01 to NL-04): the staff football league on one screen: the table, the fixtures, the results and the
 * knockout, with the flags, the trophy and a shareable poster. Editors (the `league_admins` allowlist) get a "Manage league"
 * row that opens the editor screens under /m/league/admin (task D-APP-07).
 *
 * `league.menu` follows the website's `mobile_menu.score_predictor` switch, so the launcher tile is shown or hidden from the
 * Mobile menu settings. The old Score Predictor and National League web links (`/national-league`, `/score-predictor` and
 * anything under it) open the league screen (NL-04).
 *
 * A `league` change notice (a result entered here or on the website) makes the state query stale; only a mounted screen
 * refetches it, so a phone with the screen closed does no work. There is no polling and no outbox: writes need the server's
 * answer for the version check.
 */
export default defineModule({
  id: 'league',
  title: 'National League',
  icon: 'trophy',
  group: 'everyday',
  order: 60,
  entry: '/m/league',
  menuCap: 'league.menu',
  keywords: ['football', 'league', 'scores', 'fixtures', 'predictor'],
  onNotice: () => leagueNoticeKeys(),
  links: [
    { web: '/national-league', app: () => '/m/league' },
    { web: '/score-predictor', app: () => '/m/league' },
    { web: '/score-predictor/:rest', app: () => '/m/league' },
  ],
});
