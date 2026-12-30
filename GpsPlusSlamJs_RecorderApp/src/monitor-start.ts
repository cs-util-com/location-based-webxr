// The first import of the page: an error in any later module is reported.
import { startMonitor } from 'gps-plus-slam-app-framework/utils/app-monitor';
import { sentryOptions } from 'gps-plus-slam-app-framework/utils/sentry-options';
import { mountReportSwitches } from 'gps-plus-slam-app-framework/utils/report-switch';

startMonitor({
  app: 'recorder',
  prod: import.meta.env.PROD,
  profile: sentryOptions,
});
mountReportSwitches();
