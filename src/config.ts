/**
 * Where tasks sync to. Both values are safe to publish: they only say which Supabase project to talk to.
 * Reading any task still needs your login (see supabase/schema.sql). Never put the "secret" or "service_role" key here.
 * Left empty, the app works on one device without syncing.
 */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://rxwpwgkiqluyqfmbgccv.supabase.co';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_bbj5XxR59rv1OSUMGdFYBg_rxp96Qh5'; // the "publishable" key
