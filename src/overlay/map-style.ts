import { Map as GlMap, setWorkerUrl, type GeoJSONSource, type LineLayerSpecification, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { MapState } from '../core/types';

setWorkerUrl(workerUrl);

const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
const empty = { type: 'FeatureCollection' as const, features: [] };

/** Pelkistetty kartta: maa, vesi, puistot ja tiet ilman nimiä. */
function style(): StyleSpecification {
  const road = (id: string, c: string, extra: number, classes: string[], width: number): LineLayerSpecification => ({
    id, type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', classes]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': c, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, width / 5 + extra / 2, 16, width + extra] },
  });
  const small = ['minor', 'service', 'tertiary'], large = ['secondary', 'primary', 'trunk', 'motorway'], path = ['path', 'pedestrian'];
  return {
    version: 8,
    sources: {
      osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      route: { type: 'geojson', data: empty },
      pins: { type: 'geojson', data: empty },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': color('land') } },
      { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', paint: { 'fill-color': color('park') } },
      { id: 'green', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood']]], paint: { 'fill-color': color('park') } },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': color('sea') } },
      road('path', color('case'), 0, path, 2),
      road('small-case', color('case'), 3, small, 8), road('large-case', color('case'), 4, large, 15),
      road('small', color('road'), 0, small, 8), road('large', color('road'), 0, large, 15),
      // Reitti piirretään talojen päälle, jotta se näkyy aina.
      {
        id: 'houses', type: 'fill-extrusion', source: 'osm', 'source-layer': 'building', minzoom: 14,
        paint: {
          'fill-extrusion-color': color('house'), 'fill-extrusion-opacity': 0.8,
          'fill-extrusion-height': ['*', 0.55, ['coalesce', ['get', 'render_height'], 8]], 'fill-extrusion-base': ['*', 0.55, ['coalesce', ['get', 'render_min_height'], 0]],
        },
      },
      { id: 'route-glow', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color('route'), 'line-width': 22, 'line-opacity': 0.3 } },
      { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color('route'), 'line-width': 9 } },
      { id: 'pins', type: 'circle', source: 'pins', paint: { 'circle-radius': 9, 'circle-color': color('pin'), 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
    ],
  };
}

export function createMap(container: HTMLElement, center: [number, number], zoom: number, pitch = 0) {
  const map = new GlMap({ container, style: style(), center, zoom, pitch, interactive: false, attributionControl: false, fadeDuration: 0 });
  let data: MapState | null = null;
  let theme = document.documentElement.dataset.theme;
  const apply = () => {
    if (!data) return;
    map.getSource<GeoJSONSource>('route')?.setData({
      type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: data.route.filter((s) => s.length > 1) },
    });
    map.getSource<GeoJSONSource>('pins')?.setData({
      type: 'FeatureCollection',
      features: data.pins.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p.point } })),
    });
  };
  map.on('styledata', apply);
  return {
    map,
    update(m: MapState) {
      data = m;
      if (theme !== document.documentElement.dataset.theme) {
        theme = document.documentElement.dataset.theme;
        map.setStyle(style());
      } else apply();
    },
  };
}

export const ATTRIBUTION = '© OpenMapTiles, OpenStreetMap';
/** Lopetusruudussa on koko teksti osoitteineen, koska livessä se näkyy vain hetken. */
export const FULL_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles, © OpenStreetMap, openstreetmap.org/copyright';
