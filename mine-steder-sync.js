// Synkroniserer Mine steder med brukerens Supabase-profil. Usynkroniserte
// gjestesteder migreres ved første innlogging; stedene blir også liggende lokalt
// som hurtigbuffer for kart og offline visning.
(() => {
  const PLACES_KEY = 'kystblikk-places-v1';
  const OWNER_KEY = 'kystblikk-places-owner-v1';
  const config = window.KYSTBLIKK_SUPABASE;
  const client = window.supabase?.createClient(config.url, config.publishableKey, {
    auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true },
  });
  let activeUserId = null;
  let syncPromise = Promise.resolve();

  function localPlaces() {
    try {
      const value = JSON.parse(localStorage.getItem(PLACES_KEY));
      return Array.isArray(value) ? value : [];
    } catch (_) { return []; }
  }
  function writeLocal(places) {
    localStorage.setItem(PLACES_KEY, JSON.stringify(places));
    document.dispatchEvent(new CustomEvent('kystblikk-places-updated', { detail: { places } }));
  }
  function uuid() {
    return globalThis.crypto?.randomUUID
      ? globalThis.crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });
  }
  function normalize(place) {
    const lat = Number(place.lat ?? place.latitude);
    const lon = Number(place.lon ?? place.longitude);
    const name = String(place.name || '').trim().slice(0, 60);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return {
      id: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(place.id || '')) ? String(place.id) : uuid(),
      name, lat, lon, note: String(place.note || '').slice(0, 240),
      savedAt: Number.isFinite(new Date(place.savedAt || place.saved_at).getTime())
        ? new Date(place.savedAt || place.saved_at).toISOString() : new Date().toISOString(),
    };
  }
  function fromRow(row) {
    return { id: row.id, name: row.name, lat: Number(row.latitude), lon: Number(row.longitude), note: row.note || '', savedAt: row.saved_at };
  }
  function toRow(place, userId) {
    const p = normalize(place);
    return { id: p.id, user_id: userId, name: p.name, latitude: p.lat, longitude: p.lon, note: p.note, saved_at: p.savedAt };
  }
  function notify(places) { document.dispatchEvent(new CustomEvent('kystblikk-places-updated', { detail: { places } })); }

  async function syncForUser(user) {
    if (!user || !client) return localPlaces();
    const storedOwner = localStorage.getItem(OWNER_KEY);
    // A cache already assigned to another account must never be copied over.
    const pendingLocal = storedOwner && storedOwner !== user.id ? [] : localPlaces();
    const { data, error } = await client.from('saved_places')
      .select('id,name,latitude,longitude,note,saved_at').eq('user_id', user.id).order('saved_at', { ascending: false });
    if (error) throw error;
    const remote = (data || []).map(fromRow);
    if (!storedOwner && pendingLocal.length) {
      const legacyRows = pendingLocal.map((place) => toRow(place, user.id));
      const { error: migrationError } = await client.from('saved_places').upsert(legacyRows, { onConflict: 'user_id,id' });
      if (migrationError) throw migrationError;
      const { data: migrated, error: reloadError } = await client.from('saved_places')
        .select('id,name,latitude,longitude,note,saved_at').eq('user_id', user.id).order('saved_at', { ascending: false });
      if (reloadError) throw reloadError;
      remote.splice(0, remote.length, ...(migrated || []).map(fromRow));
    }
    localStorage.setItem(OWNER_KEY, user.id);
    writeLocal(remote);
    activeUserId = user.id;
    return remote;
  }
  function queueSync(user) {
    syncPromise = syncPromise.then(() => syncForUser(user)).catch((error) => {
      console.error('Mine steder kunne ikke synkroniseres:', error);
      document.dispatchEvent(new CustomEvent('kystblikk-places-sync-error', { detail: { error } }));
      return localPlaces();
    });
    return syncPromise;
  }
  async function currentUser() {
    if (!client) return null;
    const { data, error } = await client.auth.getUser();
    if (error) throw error;
    return data.user || null;
  }

  const api = {
    client,
    ready: () => syncPromise,
    read: () => localPlaces(),
    isSignedIn: () => Boolean(activeUserId),
    async save(place) {
      await syncPromise;
      const normalized = normalize({ ...place, savedAt: place.savedAt || new Date().toISOString() });
      if (!normalized) throw new Error('Kontroller navn og koordinater.');
      const user = await currentUser();
      if (!user) { writeLocal([...localPlaces(), normalized]); return { place: normalized, synced: false }; }
      const { error } = await client.from('saved_places').upsert(toRow(normalized, user.id), { onConflict: 'user_id,id' });
      if (error) throw error;
      const places = [normalized, ...localPlaces().filter((item) => item.id !== normalized.id)];
      localStorage.setItem(OWNER_KEY, user.id); writeLocal(places); activeUserId = user.id;
      return { place: normalized, synced: true };
    },
    async remove(id) {
      await syncPromise;
      const user = await currentUser();
      if (user) {
        const { error } = await client.from('saved_places').delete().eq('id', id).eq('user_id', user.id);
        if (error) throw error;
      }
      writeLocal(localPlaces().filter((place) => String(place.id) !== String(id)));
    },
  };
  window.KystblikkPlaces = api;
  if (!client) { console.error('Mine steder: Supabase-klienten kunne ikke lastes.'); return; }
  client.auth.onAuthStateChange((_event, session) => {
    const user = session?.user || null;
    if (user) setTimeout(() => queueSync(user), 0);
    else {
      activeUserId = null;
      if (localStorage.getItem(OWNER_KEY)) {
        localStorage.removeItem(OWNER_KEY);
        writeLocal([]);
      } else notify(localPlaces());
    }
  });
  syncPromise = client.auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    return data.session?.user ? syncForUser(data.session.user) : localPlaces();
  }).catch((error) => {
    console.error('Mine steder kunne ikke lastes fra kontoen:', error);
    document.dispatchEvent(new CustomEvent('kystblikk-places-sync-error', { detail: { error } }));
    return localPlaces();
  });
})();
