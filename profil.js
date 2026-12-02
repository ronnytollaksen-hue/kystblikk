// Min profil: login through Supabase Auth (providers in supabase-config.js) and the user's own
// row in public.profiles (sql/004_profiles.sql). Row Level Security limits each user to their row.
const $ = (selector) => document.querySelector(selector);
const config = window.KYSTBLIKK_SUPABASE;
const FIELDS = { display_name: '#profile-name', dive_club: '#profile-club', home_area: '#profile-area', bio: '#profile-bio' };
const PROVIDER_NAMES = { facebook: 'Facebook', google: 'Google', apple: 'Apple', github: 'GitHub' };

function setStatus(state, text) {
  const status = $('#profile-status');
  status.className = `data-status ${state}`;
  status.querySelector('span').textContent = text;
}
function setMessage(selector, text, isError = false) {
  const message = $(selector);
  message.textContent = text;
  message.classList.toggle('error', isError);
}

const client = window.supabase?.createClient(config.url, config.publishableKey, {
  auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true },
});

function renderLoginButtons() {
  $('#login-buttons').replaceChildren(...config.providers.map((provider) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `button primary login-${provider.id}`;
    button.textContent = provider.label;
    button.addEventListener('click', async () => {
      setMessage('#login-message', 'Sender deg videre …');
      // come back to this page, wherever the site is hosted
      const { error } = await client.auth.signInWithOAuth({ provider: provider.id, options: { redirectTo: new URL('profil.html', location.href).href } });
      if (error) setMessage('#login-message', `Innloggingen startet ikke: ${error.message}`, true);
    });
    return button;
  }));
}

async function loadProfile(user) {
  const { data, error } = await client.from('profiles').select('display_name, avatar_url, dive_club, home_area, bio').eq('id', user.id).maybeSingle();
  if (error) throw error;
  if (data) return data;
  // the database trigger normally creates the row at sign-up; create it here if it is missing
  const meta = user.user_metadata ?? {};
  const created = { id: user.id, display_name: (meta.full_name ?? meta.name ?? '').slice(0, 80) || null };
  const { error: insertError } = await client.from('profiles').insert(created);
  if (insertError) throw insertError;
  return { ...created, avatar_url: null, dive_club: null, home_area: null, bio: null };
}

async function render(session) {
  const user = session?.user;
  $('#login-panel').hidden = !!user;
  $('#profile-form').hidden = !user;
  $('#account-card').hidden = !user;
  $('.account-link').textContent = user ? 'Min profil' : 'Logg inn';
  if (!user) { setStatus('', 'Ikke innlogget'); return; }

  setStatus('', 'Henter profil');
  try {
    const profile = await loadProfile(user);
    for (const [field, selector] of Object.entries(FIELDS)) $(selector).value = profile[field] ?? '';
    $('#account-name').textContent = profile.display_name || 'Uten navn';
    $('#account-email').textContent = user.email ?? '';
    const provider = user.app_metadata?.provider;
    $('#account-provider').textContent = provider ? `Logget inn med ${PROVIDER_NAMES[provider] ?? provider}` : '';
    const avatar = $('#profile-avatar');
    avatar.hidden = !profile.avatar_url;
    if (profile.avatar_url) avatar.src = profile.avatar_url;
    setStatus('ok', 'Innlogget');
  } catch (error) {
    setStatus('error', 'Profilen kunne ikke hentes');
    setMessage('#profile-message', `Profilen kunne ikke hentes: ${error.message}`, true);
  }
}

function bindProfileForm() {
  $('#profile-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const { data: { user } } = await client.auth.getUser();
    if (!user) return render(null);
    const changes = Object.fromEntries(Object.entries(FIELDS).map(([field, selector]) => [field, $(selector).value.trim() || null]));
    setMessage('#profile-message', 'Lagrer …');
    const { error } = await client.from('profiles').update(changes).eq('id', user.id);
    if (error) { setMessage('#profile-message', `Profilen ble ikke lagret: ${error.message}`, true); return; }
    $('#account-name').textContent = changes.display_name || 'Uten navn';
    setMessage('#profile-message', 'Profilen er lagret.');
  });
  $('#sign-out').addEventListener('click', async () => {
    await client.auth.signOut();
    setMessage('#profile-message', '');
  });
}

if (!client) {
  setStatus('error', 'Innlogging utilgjengelig');
  $('#login-panel').hidden = false;
  setMessage('#login-message', 'Innloggingen kunne ikke lastes. Prøv igjen senere.', true);
} else {
  renderLoginButtons();
  bindProfileForm();
  // errors from the provider come back in the URL (?error_description=… or #error_description=…)
  const params = new URLSearchParams(location.search + '&' + location.hash.slice(1));
  if (params.get('error_description')) setMessage('#login-message', `Innloggingen feilet: ${params.get('error_description')}`, true);
  client.auth.onAuthStateChange((_event, session) => { setTimeout(() => render(session), 0); });
}
