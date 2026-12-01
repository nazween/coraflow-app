import { defineModule } from '@/lib/modules';

import { surveyNoticeKeys } from './keys';

/**
 * Surveys, HR side (SURV-01 to SURV-11): the rounds of the Staff Survey, the department link of each team with its QR code,
 * the results, the free-text suggestions and the Excel export. Staff answer on an anonymous web page that the app never shows
 * and never opens with the signed-in session; that separation is the point of the module's privacy rules.
 *
 * HR data: `persist: false` keeps every survey query off the disk, and every screen blocks screenshots.
 */
export default defineModule({
  id: 'survey',
  title: 'Surveys',
  icon: 'chart',
  group: 'people',
  order: 50,
  entry: '/m/survey',
  menuCap: 'survey.menu',
  keywords: ['survey', 'staff survey', 'feedback', 'results', 'suggestions', 'hr', 'questionnaire'],
  persist: false,
  // "responded" refreshes the round and its results; any other notice also refreshes the list and the suggestions.
  onNotice: surveyNoticeKeys,
  // The website's survey pages open the module. `/survey/<token>`, the public answer page, is never mapped: it has no pattern here.
  links: [
    { web: '/surveys', app: () => '/m/survey' },
    { web: '/surveys/:id', app: (params) => `/m/survey/${params.id}` },
  ],
});
