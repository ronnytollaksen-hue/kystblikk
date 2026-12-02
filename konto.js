// Header link to profil.html: "Min profil" when this browser holds a Kystblikk login, else "Logg inn".
// Reads Supabase Auth's saved session key directly, so pages without login code stay light.
(() => {
  const SESSION_KEY = 'sb-bbpogcxacxchpxeqywga-auth-token';
  const link = document.querySelector('.account-link');
  if (!link) return;
  try { if (localStorage.getItem(SESSION_KEY)) link.textContent = 'Min profil'; }
  catch (_) { /* storage blocked: keep "Logg inn" */ }
})();
