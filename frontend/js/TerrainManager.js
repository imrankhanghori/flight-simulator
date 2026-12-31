export const FREE_LAYERS = [
  {
    id: "esri-sat",
    label: "SATELLITE",
    badge: "Esri Satellite (Free)",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    credit: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics",
    maxLevel: 19,
  },
  {
    id: "eox-sat",
    label: "SENTINEL-2",
    badge: "Sentinel-2 Cloudless (Free)",
    url: "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg",
    credit: "Sentinel-2 cloudless by EOX IT Services GmbH",
    maxLevel: 15,
  },
  {
    id: "osm",
    label: "STREET",
    badge: "OpenStreetMap (Free)",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    credit: "© OpenStreetMap contributors",
    maxLevel: 19,
  },
];

export class TerrainManager {
  constructor() {
    this.activeLayerIndex = 0;
    this.activeImageryLayer = null;
    this.googleTileset = null;
    this.usingGoogle3D = false;
    this.defaultGroundAlt = 0;
    this._sampleCache = { lat: 0, lon: 0, alt: 0, valid: false };
  }

  async init(viewer, config) {
    viewer.scene.globe.depthTestAgainstTerrain = false;
    viewer.scene.globe.preloadSiblings = true;
    viewer.scene.globe.preloadAncestors = true;
    viewer.scene.globe.loadingDescendantLimit = 12;

    if (config && config.hasApiKey) {
      try {
        Cesium.GoogleMaps.defaultApiKey = config.googleMapsApiKey;
        this.googleTileset = await Cesium.createGooglePhotorealistic3DTileset({
          onlyUsingWithGoogleGeocoder: true,
        });
        this.googleTileset.maximumScreenSpaceError = 10;
        this.googleTileset.preloadWhenHidden = true;
        viewer.scene.primitives.add(this.googleTileset);
        viewer.scene.globe.show = false;
        this.usingGoogle3D = true;
        return { label: "GOOGLE 3D", badge: "Google 3D Tiles LIVE" };
      } catch {
        this.usingGoogle3D = false;
      }
    }

    return this.applyFreeLayer(viewer, 0);
  }

  applyFreeLayer(viewer, index) {
    this.activeLayerIndex = ((index % FREE_LAYERS.length) + FREE_LAYERS.length) % FREE_LAYERS.length;
    const spec = FREE_LAYERS[this.activeLayerIndex];
    if (this.googleTileset) this.googleTileset.show = false;
    this.usingGoogle3D = false;
    viewer.scene.globe.show = true;

    if (this.activeImageryLayer) {
      viewer.imageryLayers.remove(this.activeImageryLayer, true);
      this.activeImageryLayer = null;
    }

    const provider = new Cesium.UrlTemplateImageryProvider({
      url: spec.url,
      credit: spec.credit,
      maximumLevel: spec.maxLevel,
    });
    this.activeImageryLayer = viewer.imageryLayers.addImageryProvider(provider);
    return { label: spec.label, badge: spec.badge };
  }

  cycleLayer(viewer) {
    return this.applyFreeLayer(viewer, this.activeLayerIndex + 1);
  }

  setFallbackGroundAlt(alt) {
    this.defaultGroundAlt = Number.isFinite(alt) ? alt : 0;
  }

  sampleGroundHeight(viewer, cartographic) {
    if (!viewer || !cartographic) return this.defaultGroundAlt;
    try {
      const h = viewer.scene.globe.getHeight(cartographic);
      if (Number.isFinite(h)) {
        this._sampleCache.lat = cartographic.latitude;
        this._sampleCache.lon = cartographic.longitude;
        this._sampleCache.alt = h;
        this._sampleCache.valid = true;
        return Math.max(h, this.defaultGroundAlt);
      }
    } catch {}
    return this._sampleCache.valid ? Math.max(this._sampleCache.alt, this.defaultGroundAlt) : this.defaultGroundAlt;
  }
}
