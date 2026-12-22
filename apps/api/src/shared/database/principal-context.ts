import { AsyncLocalStorage } from 'node:async_hooks';

// The HTTP interceptor puts only the Supabase-verified principal here.
export const principalContext = new AsyncLocalStorage<string | null>();
