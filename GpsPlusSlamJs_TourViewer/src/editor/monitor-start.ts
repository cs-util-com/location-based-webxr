// The first import of its page: an error in any later module is reported.
import { startMonitor } from "gps-plus-slam-app-framework/utils/app-monitor";
import { mountReportSwitches } from "gps-plus-slam-app-framework/utils/report-switch";

startMonitor({ app: "tour-editor", prod: import.meta.env.PROD });
mountReportSwitches();
