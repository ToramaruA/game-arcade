import { browserStorage, installAnalytics } from './analytics.js';

installAnalytics({ doc: document, origin: location.origin, storage: browserStorage() });
