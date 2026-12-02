/*
 * Public read endpoint for Redskapsfunn.
 * The Edge Function reads the two Fiskeridirektoratet tables with the
 * server-side service role. No database secret is exposed in the browser.
 */
window.KYSTBLIKK_GEAR_CONFIG = Object.freeze({
  enabled: true,
  supabaseUrl: 'https://bbpogcxacxchpxeqywga.supabase.co',
  functionName: 'redskapsfunn'
});
