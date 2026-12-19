/**
 * Where tasks sync to. Both values are safe to publish: they only say which Supabase project to talk to.
 * Reading any task still needs your login (see supabase/schema.sql). Never put the "secret" or "service_role" key here.
 * Left empty, the app works on one device without syncing.
 */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY ?? ''; // the "publishable" key
