(function (global) {
  'use strict';

  const DEPTH_WMS_URL = 'https://wms.geonorge.no/skwms1/wms.dybdedata2';
  const DEPTH_LAYERS = 'Dybdelag,Dybdekontur,Dybdepunkt';
  const DEPTH_OVERLAY_LAYERS = 'Dybdekontur,Dybdepunkt';
  const DEFAULT_CENTER = Object.freeze([59.28354, 5.30671]);
  const DEFAULT_ZOOM = 12;
  const AERIAL_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const AERIAL_ATTRIBUTION = 'Flyfoto &copy; <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics og GIS User Community';
  const MAP_RELEASE = '20261201-8';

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
      seamarks: createSeamarkLayer()
    };
  }

  const api = Object.freeze({
    DEPTH_WMS_URL,
    DEPTH_LAYERS,
    DEPTH_OVERLAY_LAYERS,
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
    createDetailedSeaLayers
  });

  global.KystblikkMapLayers = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
