(function (global) {
  'use strict';

  const DEPTH_WMS_URL = 'https://wms.geonorge.no/skwms1/wms.dybdedata2';
  const WRECK_WMS_URL = 'https://wms.geonorge.no/skwms1/wms.vrak_hefter';
  const DEPTH_LAYERS = 'Dybdelag,Dybdekontur,Dybdepunkt';
  const DEPTH_OVERLAY_LAYERS = 'Dybdekontur,Dybdepunkt';
  const DEFAULT_CENTER = Object.freeze([59.28354, 5.30671]);
  const DEFAULT_ZOOM = 12;
  const AERIAL_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const AERIAL_ATTRIBUTION = 'Flyfoto &copy; <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics og GIS User Community';
  const MAP_RELEASE = '20261204-11';

  function leaflet() {
    if (!global.L) throw new Error('Leaflet er ikke lastet');
    return global.L;
  }

  function mapOptions(extra = {}) {
    return {
      zoomControl: true,
      // Leaflets standardverdi true zoomer rundt musepekeren. Berøringszoom
      // forblir aktiv på iPhone, som ikke sender wheel-hendelser.
      scrollWheelZoom: true,
      touchZoom: true,
      doubleClickZoom: true,
      wheelDebounceTime: 40,
      wheelPxPerZoomLevel: 60,
      ...extra
    };
  }

  function createBaseLayer() {
    const L = leaflet();
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      keepBuffer: 4,
      updateWhenIdle: false,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    });
  }

  function createSatelliteLayer() {
    const L = leaflet();
    return L.tileLayer(AERIAL_TILE_URL, {
      // World Imagery tilbyr høyoppløselige fly- og satellittbilder der kilden
      // har dekning. Et høyere kartzoom-tak enn før gjør at detaljene kan
      // brukes fullt ut, uten å endre startutsnitt eller markørzoom.
      maxZoom: 22,
      keepBuffer: 4,
      updateWhenIdle: false,
      attribution: AERIAL_ATTRIBUTION
    });
  }

  function createDepthLayer() {
    const L = leaflet();
    return L.tileLayer.wms(DEPTH_WMS_URL, {
      layers: DEPTH_LAYERS,
      styles: '',
      format: 'image/png',
      transparent: true,
      version: '1.1.1',
      crs: L.CRS.EPSG3857,
      uppercase: true,
      maxZoom: 18,
      keepBuffer: 4,
      updateWhenIdle: false,
      opacity: 0.92,
      zIndex: 350,
      attribution: 'Dybdedata &copy; <a href="https://www.kartverket.no/">Kartverket</a>'
    });
  }

  // Konturer og dybdetall uten det heldekkende Dybdelag-laget. Dette laget
  // brukes over satellittfoto, slik at selve fly-/satellittbildet forblir synlig.
  function createTransparentDepthOverlay() {
    const L = leaflet();
    return L.tileLayer.wms(DEPTH_WMS_URL, {
      layers: DEPTH_OVERLAY_LAYERS,
      styles: '',
      format: 'image/png',
      transparent: true,
      version: '1.1.1',
      crs: L.CRS.EPSG3857,
      uppercase: true,
      maxZoom: 18,
      keepBuffer: 4,
      updateWhenIdle: false,
      opacity: 0.75,
      zIndex: 350,
      attribution: 'Dybdekoter og dybdetall &copy; <a href="https://www.kartverket.no/">Kartverket</a>'
    });
  }

  // Rogalandsvrak med koordinater oppgitt i Dykkepedias fylkestabell.
  // Oppføringer uten koordinater er utelatt. Identiske posisjoner er slått
  // sammen i popupen så markørene ikke dekker hverandre.
  const ROGALAND_WRECKS = Object.freeze([
    { name: 'Agnes', lat: 59.400000, lon: 5.283333, depth: '20–40 m' },
    { name: 'Anna Sofie', lat: 59.416667, lon: 5.233333, depth: '35–52 m' },
    { name: 'Argentina', lat: 58.395500, lon: 5.992500, depth: '28 m' },
    { name: 'Bonanza', lat: 59.034389, lon: 5.660694, depth: '17–22 m' },
    { name: 'Ceang', lat: 59.211500, lon: 5.469000, depth: '9–25 m' },
    { name: 'DS Rolf', lat: 58.984444, lon: 5.754122, depth: '25–38 m' },
    { name: 'Dresden', lat: 59.200000, lon: 5.316667, depth: '18–50 m' },
    { name: 'Elgry', lat: 58.317333, lon: 6.266667, depth: '20–30 m' },
    { name: 'Eros', lat: 58.579167, lon: 6.021333, depth: '8–70 m' },
    { name: 'Gammel trebåt', lat: 58.927246, lon: 5.657444, depth: '45 m' },
    { name: 'Hartlepool', lat: 58.370915, lon: 6.076298, depth: '15–100 m' },
    { name: 'Heimnes', lat: 59.376667, lon: 5.298333, depth: '15 m' },
    { name: 'Helganes', lat: 59.283333, lon: 5.183333, depth: '20–36 m' },
    { name: 'Kaldnes', lat: 58.865833, lon: 5.502117, depth: '' },
    { name: 'Kirkholmen', lat: 59.416667, lon: 5.200000, depth: '45–65 m' },
    { name: 'Kraft', lat: 59.400000, lon: 5.277770, depth: '60 m' },
    { name: 'Lysefjord', lat: 59.138060, lon: 6.072440, depth: '75 m' },
    { name: 'Nesodtangen', lat: 58.984715, lon: 5.751976, depth: '37–48 m' },
    { name: 'P564 Tranen', lat: 58.984295, lon: 5.754433, depth: '55 m' },
    { name: 'Panser II', lat: 58.979618, lon: 5.734488, depth: '15 m' },
    { name: 'Paradis sør, ukjent vrak', lat: 58.951702, lon: 5.745056, depth: '8–10 m' },
    { name: 'Reko Tor', lat: 58.984517, lon: 5.552517, depth: '' },
    { name: 'Sandeid', lat: 59.113948, lon: 5.595789, depth: '' },
    { name: 'Schwalbe', lat: 59.383333, lon: 5.297000, depth: '18–30 m' },
    { name: 'Sperm', lat: 59.487417, lon: 5.895500, depth: '' },
    { name: 'Stavangeren', lat: 59.439150, lon: 5.909960, depth: '7–27 m' },
    { name: 'Sterling (skonnert)', lat: 59.466667, lon: 5.233333, depth: '18 m' },
    { name: 'Strassburg', lat: 59.433333, lon: 5.216667, depth: '40 m' },
    { name: 'Type Molch', lat: 58.962628, lon: 5.580014, depth: '18 m' },
    { name: 'UJ 1704', lat: 59.133333, lon: 5.266667, depth: '30–35 m' },
    { name: 'UJ 173 (Henrich Wesselhöft)', lat: 59.089320, lon: 5.502160, depth: '12–30 m' },
    { name: 'Ukjent, Risøy', lat: 59.400000, lon: 5.266667, depth: '' },
    { name: 'Uløyfisk', lat: 58.852365, lon: 6.121559, depth: '0–10 m' },
    { name: 'Vegesack', lat: 58.930833, lon: 5.543200, depth: '15–22 m, 50–62 m' },
    { name: 'Vestra', lat: 59.400000, lon: 5.266667, depth: '40–50 m' }
  ]);

  function createWreckLayer() {
    const L = leaflet();
    const group = L.layerGroup();
    const sourceUrl = 'https://dykkepedia.com/wiki/Vrak_tabell_fylke';

    // Behold Kartverkets WMS som supplerende kartdata, og vis navngitte
    // Dykkepedia-vrak som konkrete markører uavhengig av WMS-tjenesten.
    L.tileLayer.wms(WRECK_WMS_URL, {
      layers: 'Vrak',
      styles: '',
      format: 'image/png',
      transparent: true,
      version: '1.1.1',
      crs: L.CRS.EPSG3857,
      uppercase: true,
      maxZoom: 18,
      keepBuffer: 4,
      updateWhenIdle: false,
      opacity: 1,
      zIndex: 460,
      attribution: 'Vrak &copy; <a href="https://www.kartverket.no/">Kartverket</a>'
    }).addTo(group);

    const byPosition = new Map();
    ROGALAND_WRECKS.forEach((wreck) => {
      const key = `${wreck.lat.toFixed(5)},${wreck.lon.toFixed(5)}`;
      if (!byPosition.has(key)) byPosition.set(key, { lat: wreck.lat, lon: wreck.lon, wrecks: [] });
      byPosition.get(key).wrecks.push(wreck);
    });
    const icon = L.divIcon({
      className: 'wreck-marker-icon',
      html: '<svg viewBox="0 0 40 46" role="img" aria-label="Vrak"><path d="M5 22h30l-4 12H10z" fill="#ffad67" stroke="#092532" stroke-width="2.5" stroke-linejoin="round"/><path d="M9 20 14 10h12l5 10M18 10V5h8v5" fill="none" stroke="#fff5de" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="20" cy="25" r="3" fill="#092532"/><path d="M20 34v5" stroke="#ffad67" stroke-width="3" stroke-linecap="round"/></svg>',
      iconSize: [34, 40],
      iconAnchor: [17, 39],
      popupAnchor: [0, -36]
    });

    byPosition.forEach((position) => {
      const entries = position.wrecks.map((wreck) => {
        const slug = encodeURIComponent(wreck.name.replaceAll(' ', '_'));
        const wreckUrl = `https://dykkepedia.com/wiki/${slug}`;
        return `<strong>${wreck.name}</strong>${wreck.depth ? `<br><span>Dybde: ${wreck.depth}</span>` : ''}<br><a href="${wreckUrl}" target="_blank" rel="noopener noreferrer">Les om vraket på Dykkepedia ↗</a>`;
      }).join('<hr>');
      L.marker([position.lat, position.lon], { icon, title: position.wrecks.map((wreck) => wreck.name).join(', ') })
        .bindPopup(`<div class="wreck-popup">${entries}</div>`)
        .addTo(group);
    });

    group.getWreckCount = () => ROGALAND_WRECKS.length;
    return group;
  }

  function createSeamarkLayer() {
    const L = leaflet();
    return L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
      maxZoom: 18,
      keepBuffer: 4,
      updateWhenIdle: false,
      opacity: 0.9,
      zIndex: 450,
      attribution: 'Sjømerker &copy; <a href="https://www.openseamap.org">OpenSeaMap</a>'
    });
  }

  function createDetailedSeaLayers() {
    return {
      base: createBaseLayer(),
      satellite: createSatelliteLayer(),
      depth: createDepthLayer(),
      depthOverlay: createTransparentDepthOverlay(),
      seamarks: createSeamarkLayer(),
      wrecks: createWreckLayer()
    };
  }

  const api = Object.freeze({
    DEPTH_WMS_URL,
    DEPTH_LAYERS,
    DEPTH_OVERLAY_LAYERS,
    WRECK_WMS_URL,
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
    AERIAL_TILE_URL,
    AERIAL_ATTRIBUTION,
    MAP_RELEASE,
    mapOptions,
    createBaseLayer,
    createSatelliteLayer,
    createDepthLayer,
    createTransparentDepthOverlay,
    createSeamarkLayer,
    createWreckLayer,
    ROGALAND_WRECKS,
    createDetailedSeaLayers
  });

  global.KystblikkMapLayers = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
