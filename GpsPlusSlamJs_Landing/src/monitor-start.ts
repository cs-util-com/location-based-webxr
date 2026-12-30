/**
 * The start page's error reports, loaded after the page itself (`main.ts`).
 *
 * From the framework's source, not its package: the start page depends on no
 * package of the site and is built before the framework is.
 *
 * @see monitor-start.ts.md
 */
import { startMonitor } from "../../GpsPlusSlamJs_AppFramework/src/utils/app-monitor";
import { mountReportSwitches } from "../../GpsPlusSlamJs_AppFramework/src/utils/report-switch";

startMonitor({ app: "start-page", prod: import.meta.env.PROD });
mountReportSwitches();
