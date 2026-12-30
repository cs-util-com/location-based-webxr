// The first import of its page: an error in any later module is reported.
import { startMonitor } from "gps-plus-slam-app-framework/utils/app-monitor";

startMonitor({ app: "theater", prod: import.meta.env.PROD });
