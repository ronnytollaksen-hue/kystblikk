# Innlogging og profiler

Kystblikk har innlogging med Facebook (Supabase Auth) og en profil per bruker på `profil.html`.
Knappen **Logg inn** / **Min profil** står øverst til høyre på alle sidene.

## Slik henger det sammen

- `profil.html` + `profil.js`: innlogging og profilskjema. Bruker `supabase-js` 2.119.0 fra unpkg med integritetssjekk.
- `supabase-config.js`: prosjektadresse, den **offentlige** publishable-nøkkelen og hvilke innloggingsknapper som vises. Service role- eller `sb_secret_`-nøkler skal aldri inn her.
- `konto.js`: bytter teksten på knappen i toppen til «Min profil» når nettleseren er innlogget.
- `sql/004_profiles.sql`: tabellen `public.profiles` (navn, bilde, dykkeklubb, hjemmeområde, om deg). Profilen lages automatisk ved første innlogging med navn og bilde fra Facebook. Hver bruker kan bare lese og endre sin egen profil; ingen andre, heller ikke anonyme besøkende, kan se den. Slettes brukeren i Supabase, slettes profilen.

## Slå på Facebook (én gang)

1. Gå til [Meta for Developers](https://developers.facebook.com/apps) → **Create app** → bruksområde **Authenticate and request data from users with Facebook Login**.
2. Under **Facebook Login → Settings**, legg inn som *Valid OAuth Redirect URI*:
   `https://bbpogcxacxchpxeqywga.supabase.co/auth/v1/callback`
3. Under **App settings → Basic**: kopier **App ID** og **App Secret**. Legg også inn personvernerklæring (Privacy Policy URL) og instruksjoner for sletting av data (User data deletion); Meta krever dem før appen kan gå live.
4. I Supabase: **Authentication → Sign In / Providers → Facebook** → slå på, lim inn App ID og App Secret, lagre.
5. Sett appen i Meta til **Live**. Før det kan bare du og andre med rolle i appen logge inn.

URL-oppsettet i Supabase (**Authentication → URL Configuration**) skal ha:

- Site URL: `https://ronnytollaksen-hue.github.io/kystblikk/`
- Redirect URLs: `https://ronnytollaksen-hue.github.io/kystblikk/profil.html`

## Flere innloggingsmåter

Google, Apple og andre settes opp på samme måte under **Sign In / Providers**, hver med sin egen utviklerapp. Legg dem så til i `providers` i `supabase-config.js`, for eksempel `{ id: 'google', label: 'Logg inn med Google' }`.

## Flere felt i profilen

Legg kolonnen til i `public.profiles` (med lengdegrense), gi `authenticated` rett til å skrive den i `grant insert`/`grant update`, og legg feltet inn i skjemaet i `profil.html` og i `FIELDS` i `profil.js`.
