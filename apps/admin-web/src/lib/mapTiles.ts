import type { TileLayerOptions } from 'leaflet';

export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const OSM_TILE_OPTIONS: TileLayerOptions = {
  maxZoom: 19,
  attribution: OSM_ATTRIBUTION,
};