// Slett dataene dine: lets a signed-in user delete their own account through the
// delete_my_account() function (sql/005_delete_my_account.sql). The profile goes with it.
const $ = (selector) => document.querySelector(selector);
const config = window.KYSTBLIKK_SUPABASE;
let deleted = false;

function setStatus(state, text) {
  const status = $('#delete-status');
  status.className = `data-status ${state}`;
  status.querySelector('span').textContent = text;
}
function setMessage(text, isError = false) {
  const message = $('#delete-message');
  message.textContent = text;
  message.classList.toggle('error', isError);
}

if (config.contactEmail) {
  const link = $('#delete-contact-link');
  link.href = `mailto:${config.contactEmail}?subject=${encodeURIComponent('Slett kontoen min i Kystblikk')}`;
  link.textContent = config.contactEmail;
  $('#delete-contact').hidden = false;
}

const client = window.supabase?.createClient(config.url, config.publishableKey, {
  auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true },
});

function render(session) {
  const user = session?.user;
  $('#delete-signed-in').hidden = !user;
  $('#delete-signed-out').hidden = !!user || deleted;
  $('#delete-confirm').hidden = true;
  $('.account-link').textContent = user ? 'Min profil' : 'Logg inn';
  setStatus(user ? 'ok' : '', user ? 'Innlogget' : 'Ikke innlogget');
  if (user) $('#delete-who').textContent = user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? 'deg';
}

if (!client) {
  setStatus('error', 'Innlogging utilgjengelig');
  setMessage('Innloggingen kunne ikke lastes. Prøv igjen senere.', true);
} else {
  $('#delete-start').addEventListener('click', () => { $('#delete-confirm').hidden = false; });
  $('#delete-cancel').addEventListener('click', () => { $('#delete-confirm').hidden = true; });
  $('#delete-confirm-button').addEventListener('click', async () => {
    setMessage('Sletter …');
    const { error } = await client.rpc('delete_my_account');
    if (error) { setMessage(`Kontoen ble ikke slettet: ${error.message}`, true); return; }
    deleted = true;
    // the session belongs to a user that no longer exists; drop it locally
    await client.auth.signOut({ scope: 'local' });
    setMessage('Kontoen og profilen din er slettet.');
  });
  client.auth.onAuthStateChange((_event, session) => { setTimeout(() => render(session), 0); });
}
