import { defineModule } from '@/lib/modules';

import { careerApplicantsRoot, careerKeys } from './keys';
import { APPLICANT_STATUS_KIND, applicantStatusHandler } from './status';

/**
 * The Careers module (wave D, section 5.3): the job list, create and edit, publish and unpublish, applicants, an applicant's
 * status and the CV download, for HR (role Admin, or the head of Human Resources).
 *
 * Persistence: jobs are the company's own postings and are cached like any other module. Applicants are members of the public:
 * every applicants query is marked `persist: false` (`hooks.ts`), so their names, e-mail addresses and phone numbers stay in
 * memory and never reach the phone's disk.
 */
export default defineModule({
  id: 'career',
  title: 'Careers',
  icon: 'briefcase',
  group: 'people',
  order: 20,
  entry: '/m/career',
  menuCap: 'career.menu',
  keywords: ['jobs', 'vacancies', 'hiring', 'recruitment', 'applicants', 'cv', 'apply'],
  // The server's notices: `job` entities carry the job's id; an `application` notice (a new application from the public form, a
  // status change) carries the id of the JOB the application belongs to, so it refreshes that job's applicants and counts.
  onNotice: (notice) => {
    if (notice.entity === 'application') {
      return notice.id === null
        ? [careerKeys.list(), careerKeys.custom('detail'), careerApplicantsRoot()]
        : [careerKeys.list(), careerKeys.detail(notice.id), careerApplicantsRoot(notice.id)];
    }
    return notice.id === null
      ? [careerKeys.list(), careerKeys.custom('detail')]
      : [careerKeys.list(), careerKeys.detail(notice.id), careerApplicantsRoot(notice.id)];
  },
  // The website's careers pages open the module. The job id must be digits: nothing else is made into a route.
  links: [
    { web: '/hr/careers', app: () => '/m/career' },
    { web: '/hr/careers/:id/applicants', app: ({ id }) => (/^\d+$/.test(id) ? `/m/career/${id}/applicants` : '/m/career') },
  ],
  outbox: { [APPLICANT_STATUS_KIND]: applicantStatusHandler },
});
