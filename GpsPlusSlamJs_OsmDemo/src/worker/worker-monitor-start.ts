// The first import of the worker: the page's reports do not reach this thread,
// and the logger here (osm-store-warn.ts) reports through it. Errors caught
// and sent back in a reply are reported once, by the page.
import { startWorkerMonitor } from "gps-plus-slam-app-framework/utils/app-monitor";

startWorkerMonitor({ app: "osm-demo", prod: import.meta.env.PROD });
