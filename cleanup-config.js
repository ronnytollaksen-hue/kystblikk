/*
 * Secure central storage for Ryddeaksjoner.
 *
 * Keep enabled=false until the database, Edge Function, server-side PIN
 * secret and attempt lock have passed the checklist in
 * RYDDEAKSJONER-OPPSETT.md.
 *
 * The publishable/anon key is safe for browser use with the supplied RLS.
 * NEVER put the cleanup PIN or a service_role key in this repository.
 */
window.KYSTBLIKK_CLEANUP_CONFIG = Object.freeze({
  enabled: false,
  supabaseUrl: '',
  supabaseAnonKey: '',
  functionName: 'register-cleanup-action'
});
