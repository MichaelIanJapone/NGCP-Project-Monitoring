import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import {
  divIcon,
  geoJSON,
  latLng,
  latLngBounds,
  map,
  marker,
  point,
} from "leaflet";
import { maplibreGL } from "@maplibre/maplibre-gl-leaflet";
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-csp-worker.js?url";
import type { GeoJsonObject } from "geojson";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import philippinesOutline from "./lib/philippines-outline.json";
import provincePoints from "./lib/philippines-province-points.json";
import "./plant-map.css";

type Point = [number, number];
export type MapPlant = {
  id: string;
  name: string | null;
  ratedMwacCapacityAsPerDoeFile: number | null;
  type: { plantType: string | null } | null;
  locations: {
    target: { municipality: string | null; province: string | null };
  }[];
  otcaByPlants: {
    owner: { plantSLocationLattitude: string; plantSLocationLongitude: string };
  }[];
};

const typeColors: Record<string, string> = {
  solar: "#e85860", "floating solar": "#36afa6", wind: "#8db624",
  "offshore wind": "#ecc945", hydro: "#318fca", coal: "#4a5668",
  "stand alone bess": "#9170d0", iress: "#c45599", "natural gas": "#e38a40",
  oil: "#855c41", biomass: "#348344", geothermal: "#b84566",
};
const capacityFormat = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 6 });
const plantType = (plant: MapPlant) => plant.type?.plantType?.trim() || "Unclassified";
const plantColor = (type: string) => typeColors[type.toLowerCase()] ?? "#687a88";
const circleSize = (mw: number | null) => mw != null && mw > 0
  ? Math.round(Math.min(42, 12 + Math.sqrt(mw) * 0.9))
  : 12;

// Locality reference points for matched locations in the Access import.
const localities = new Map<string, Point>([
  ["pagbilao|quezon", [13.9719, 121.6869]], // wikidata.org/wiki/Q103971
  ["tuy|batangas", [14.0167, 120.7333]], // wikidata.org/wiki/Q59844
  ["daanbantayan|cebu", [11.25, 124]], // wikidata.org/wiki/Q315981
  ["bago|negros occidental", [10.5388, 122.8384]], // wikidata.org/wiki/Q628297
  ["tumaga|zamboanga del sur", [6.9357, 122.0788]], // philatlas.com/mindanao/r09/zamboanga-city/tumaga.html
]);

const country = latLngBounds([4.5, 116], [21.5, 127]);
setWorkerUrl(workerUrl);
// Interior reference points derived from geoBoundaries' PHL ADM2 boundaries.
const provinces = new Map(Object.entries(provincePoints));

function locate(plant: MapPlant) {
  const approximatePoints = plant.locations.flatMap(({ target }) => {
    if (!target.municipality || !target.province) return [];
    const key = [target.municipality, target.province]
      .map((value) => value.trim().toLowerCase())
      .join("|");
    const point = localities.get(key);
    return point ? [point] : [];
  });
  const recordedPoints = plant.otcaByPlants
    .map(({ owner }): Point => [
      Number(owner.plantSLocationLattitude),
      Number(owner.plantSLocationLongitude),
    ])
    .filter(
      (point) =>
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1]) &&
        country.contains(point) &&
        (!approximatePoints.length ||
          approximatePoints.some(
            (locality) => latLng(locality).distanceTo(point) <= 50_000,
          )),
    );

  if (recordedPoints.length)
    return recordedPoints.map((point) => ({
      point,
      label: "Recorded OTCA coordinates",
      approximate: false,
    }));
  if (approximatePoints.length)
    return approximatePoints.map((point) => ({
      point,
      label: "Approximate locality",
      approximate: true,
    }));
  return plant.locations.flatMap(({ target }) =>
    (target.province ?? "")
      .toLowerCase()
      .split(/\s*,?\s+and\s+|\s*,\s*/)
      .flatMap((name) => {
        const coords = provinces.get(name.trim());
        if (!coords) return [];
        const point: Point = [coords[0], coords[1]];
        const province = name
          .trim()
          .replace(/\b\w/g, (letter) => letter.toUpperCase());
        return [
          {
            point,
            label: province + " · Approximate province location",
            approximate: true,
          },
        ];
      }),
  );
}

export default function PlantMap({
  plants,
  openPlant,
  focusResults = false,
}: {
  plants: MapPlant[];
  openPlant: (id: string, trigger: HTMLElement) => void;
  focusResults?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const openFromPin = useEffectEvent(openPlant);
  const { groups, unmapped } = useMemo(() => {
    const groups = new Map<
      string,
      {
        point: Point;
        label: string;
        approximate: boolean;
        plants: MapPlant[];
      }
    >();
    const unmapped: MapPlant[] = [];
    for (const plant of plants) {
      const locations = locate(plant);
      if (!locations.length) unmapped.push(plant);
      for (const { point, label, approximate } of locations) {
        const key = label + point.join(",");
        const group = groups.get(key) ?? {
          point,
          label,
          approximate,
          plants: [],
        };
        if (!group.plants.some(({ id }) => id === plant.id))
          group.plants.push(plant);
        groups.set(key, group);
      }
    }
    return { groups, unmapped };
  }, [plants]);
  const mappedTypes = useMemo(() => [...new Set(
    [...groups.values()].flatMap(group => group.plants.map(plantType)),
  )].sort((a, b) => a.localeCompare(b)), [groups]);

  useEffect(() => {
    if (!container.current) return;
    const instance = map(container.current, {
      scrollWheelZoom: false,
      maxZoom: 19,
      maxBounds: country.pad(0.08),
      maxBoundsViscosity: 1,
      zoomSnap: 0.5,
    });
    instance.createPane("country-outline").style.zIndex = "150";
    // Public-domain Natural Earth 1:50m country geometry.
    geoJSON(philippinesOutline as GeoJsonObject, {
      pane: "country-outline",
      interactive: false,
      style: {
        color: "#739984",
        weight: 1,
        fillColor: "#c5dac0",
        fillOpacity: 1,
      },
      attribution:
        '<a href="https://www.naturalearthdata.com/">Natural Earth</a>',
    }).addTo(instance);
    instance.attributionControl?.addAttribution(
      '<a href="https://www.geoboundaries.org/">Province points from geoBoundaries</a>',
    );
    const bounds = latLngBounds([]);
    for (const {
      point,
      label: locationLabel,
      approximate,
      plants,
    } of groups.values()) {
      bounds.extend(point);
      const popup = document.createElement("div");
      popup.className = "plant-map-popup";
      const description = document.createElement("p");
      description.textContent = locationLabel;
      popup.append(description);
      const label =
        plants.length === 1
          ? plants[0].name || "Unnamed plant"
          : `${locationLabel} · ${plants.length} plants`;
      const circles = document.createElement("div");
      circles.className = "plant-map-circles";
      circles.style.gridTemplateColumns = `repeat(${Math.min(4, Math.ceil(Math.sqrt(plants.length)))}, max-content)`;
      for (const plant of plants) {
        const circle = document.createElement("i");
        const size = circleSize(plant.ratedMwacCapacityAsPerDoeFile);
        circle.style.width = circle.style.height = `${size}px`;
        circle.style.setProperty("--pin-color", plantColor(plantType(plant)));
        circles.append(circle);
      }
      const pin = marker(point, {
        title: label,
        alt: label,
        icon: divIcon({
          className: "plant-map-pin" + (approximate ? " approximate" : ""),
          html: circles,
          iconSize: [0, 0],
          popupAnchor: [0, -14],
        }),
      });
      pin.on("add", () => pin.getElement()?.setAttribute("aria-label", label));
      pin.addTo(instance).bindPopup(popup, { maxHeight: 260 });
      for (const plant of plants) {
        const button = document.createElement("button");
        button.type = "button";
        const mw = plant.ratedMwacCapacityAsPerDoeFile;
        const capacity = mw == null ? "Capacity unavailable" : capacityFormat.format(mw) + " MWac";
        button.textContent = `${plant.name || "Unnamed plant"} · ${plantType(plant)} · ${capacity}`;
        button.addEventListener("click", () => {
          const trigger = pin.getElement();
          instance.closePopup();
          if (trigger) openFromPin(plant.id, trigger);
        });
        popup.append(button);
      }
    }
    const fitPadding: Point = [38, 38];
    const countryZoom = () =>
      instance.getBoundsZoom(country, false, point(76, 76));
    instance.setMinZoom(countryZoom());
    instance.fitBounds(focusResults && bounds.isValid() ? bounds : country, {
      padding: fitPadding,
      maxZoom: 11,
    });
    const webgl = document.createElement("canvas").getContext("webgl2");
    if (webgl) {
      webgl.getExtension("WEBGL_lose_context")?.loseContext();
      const basemap = maplibreGL({
        style: "https://tiles.openfreemap.org/styles/liberty",
      }).addTo(instance);
      const layer = basemap.getContainer();
      layer.style.visibility = "hidden";
      basemap.getMaplibreMap().once("load", () => {
        layer.style.visibility = "";
      });
    }
    const observer = new ResizeObserver(() => {
      const atCountryZoom = instance.getZoom() === instance.getMinZoom();
      instance.invalidateSize();
      instance.setMinZoom(countryZoom());
      if (atCountryZoom)
        instance.fitBounds(country, { padding: fitPadding, animate: false });
    });
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      instance.remove();
    };
  }, [groups, focusResults]);

  return (
    <section className="plant-map" aria-label="Plant locations">
      <div className="plant-map-caption">
        <strong>
          {plants.length - unmapped.length} of {plants.length} plants mapped
        </strong>
        <span>
          <i className="recorded" /> Recorded coordinates
        </span>
        <span>
          <i className="approximate" /> Approximate province or locality
        </span>
      </div>
      <div className="plant-map-frame">
        <div
          className="plant-map-canvas"
          ref={container}
          aria-label="Interactive map of plant locations"
        />
        {mappedTypes.length > 0 && (
          <details className="plant-map-legend" open>
            <summary>Plant types</summary>
            <ul>
              {mappedTypes.map(type => (
                <li key={type}><i style={{ backgroundColor: plantColor(type) }} />{type}</li>
              ))}
            </ul>
            <p>Larger circles show higher rated MWac.</p>
          </details>
        )}
      </div>
      {!!unmapped.length && (
        <details>
          <summary>
            {unmapped.length} {unmapped.length === 1 ? "plant" : "plants"}{" "}
            without a mappable location
          </summary>
          <ul>
            {unmapped.map((plant) => (
              <li key={plant.id}>
                <button
                  type="button"
                  onClick={(event) => openPlant(plant.id, event.currentTarget)}
                >
                  {plant.name || "Unnamed plant"}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
