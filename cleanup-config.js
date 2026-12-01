/*
 * Secure central storage for Ryddeaksjoner.
 *
 * The browser talks only to the deployed Edge Function. The PIN and the
 * service_role key remain server-side and must never be added here.
 */
window.KYSTBLIKK_CLEANUP_CONFIG = Object.freeze({
  enabled: true,
  supabaseUrl: 'https://bbpogcxacxchpxeqywga.supabase.co',
  functionName: 'registrer-ryddeaksjon'
});
