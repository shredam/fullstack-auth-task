// Imported first by main.ts, before anything loads Nest or Express, so error tracking can hook
// into them. A no-op unless SENTRY_DSN is set.
import { initSentry } from './observability/sentry';

initSentry();
