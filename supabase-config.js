/*
 * Public Supabase settings for login and profiles (profil.html).
 *
 * The publishable key is meant for the browser: Row Level Security limits each
 * user to their own profile. The service_role / secret key must never be added here.
 */
window.KYSTBLIKK_SUPABASE = Object.freeze({
  url: 'https://bbpogcxacxchpxeqywga.supabase.co',
  publishableKey: 'sb_publishable_YPDP9L5McZeNT50NxP3UBQ_m63Pw0NO',
  // Supabase Auth providers shown on profil.html; each must be enabled in Supabase
  providers: [{ id: 'facebook', label: 'Logg inn med Facebook' }],
  // shown on slett-data.html for people who cannot log in to delete their account; empty hides it
  contactEmail: ''
});
