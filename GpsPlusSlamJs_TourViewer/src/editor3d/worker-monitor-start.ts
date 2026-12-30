// The first import of the city worker: the page's reports do not reach this
// thread. Errors caught here and sent back in a reply are reported by the page.
import { startWorkerMonitor } from "gps-plus-slam-app-framework/utils/app-monitor";

startWorkerMonitor({ app: "tour-editor", prod: import.meta.env.PROD });
