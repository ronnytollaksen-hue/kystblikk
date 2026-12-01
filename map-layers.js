(function (global) {
  'use strict';

  const DEPTH_WMS_URL = 'https://wms.geonorge.no/skwms1/wms.dybdedata2';
  const DEPTH_LAYERS = 'Dybdelag,Dybdekontur,Dybdepunkt';
  const DEFAULT_CENTER = Object.freeze([59.28354, 5.30671]);
  const DEFAULT_ZOOM = 12;
  const MAP_RELEASE = '20261201-4';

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
      depth: createDepthLayer(),
      seamarks: createSeamarkLayer()
    };
  }

  const api = Object.freeze({
    DEPTH_WMS_URL,
    DEPTH_LAYERS,
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
    MAP_RELEASE,
    mapOptions,
    createBaseLayer,
    createDepthLayer,
    createSeamarkLayer,
    createDetailedSeaLayers
  });

  global.KystblikkMapLayers = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
