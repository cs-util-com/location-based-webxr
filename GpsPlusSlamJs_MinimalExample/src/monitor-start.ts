// The first import of the page: an error in any later module is reported to the
// makers of this example, from their own site only. A copy of it on another
// host sends nothing; leave this file out of yours, or start your own service.
import { startMonitor } from "gps-plus-slam-app-framework/utils/app-monitor";
import { mountReportSwitches } from "gps-plus-slam-app-framework/utils/report-switch";

startMonitor({ app: "minimal-example", prod: import.meta.env.PROD });
mountReportSwitches();
