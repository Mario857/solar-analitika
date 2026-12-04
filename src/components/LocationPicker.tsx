"use client";

import { useState } from "react";
import DecimalInput from "@/components/DecimalInput";
import {
  DETAILS_SUMMARY_CLASSES,
  FIELD_GROUP_CLASSES,
  HELP_TEXT_CLASSES,
  INPUT_CLASSES,
  LABEL_CLASSES,
  SECONDARY_BUTTON_CLASSES,
} from "@/components/SettingsStyles";

interface CityCoordinates {
  name: string;
  latitude: number;
  longitude: number;
}

/* City centres are accurate enough for a weather forecast — the solar
   forecast does not change meaningfully within a few kilometres. */
const CROATIAN_CITIES: CityCoordinates[] = [
  { name: "Zagreb", latitude: 45.815, longitude: 15.982 },
  { name: "Split", latitude: 43.508, longitude: 16.44 },
  { name: "Rijeka", latitude: 45.327, longitude: 14.442 },
  { name: "Osijek", latitude: 45.555, longitude: 18.695 },
  { name: "Zadar", latitude: 44.119, longitude: 15.231 },
  { name: "Pula", latitude: 44.867, longitude: 13.85 },
  { name: "Dubrovnik", latitude: 42.65, longitude: 18.094 },
  { name: "Varaždin", latitude: 46.304, longitude: 16.338 },
  { name: "Slavonski Brod", latitude: 45.16, longitude: 18.016 },
  { name: "Šibenik", latitude: 43.735, longitude: 15.89 },
];

const CUSTOM_LOCATION_VALUE = "custom";
/* ~1 km — close enough to treat saved coordinates as "this city" */
const CITY_MATCH_TOLERANCE_DEGREES = 0.01;
const COORDINATE_DECIMALS = 3;
const GEOLOCATION_TIMEOUT_MS = 10000;
/* A cached position from the last 10 minutes is fine — the house does not move */
const GEOLOCATION_MAX_AGE_MS = 600000;

type LocationStatus = "idle" | "locating" | "success" | "denied" | "unavailable" | "unsupported";

const LOCATION_STATUS_MESSAGES: Record<LocationStatus, string> = {
  idle: "",
  locating: "Određujem lokaciju…",
  success: "Lokacija postavljena ✓",
  denied: "Pristup lokaciji je odbijen — odaberite najbliži grad s popisa.",
  unavailable: "Lokacija trenutno nije dostupna — odaberite najbliži grad s popisa.",
  unsupported: "Preglednik ne podržava određivanje lokacije — odaberite grad s popisa.",
};

function roundCoordinate(value: number): number {
  return Number(value.toFixed(COORDINATE_DECIMALS));
}

function findMatchingCity(latitude: number, longitude: number): CityCoordinates | undefined {
  return CROATIAN_CITIES.find(
    (city) =>
      Math.abs(city.latitude - latitude) < CITY_MATCH_TOLERANCE_DEGREES &&
      Math.abs(city.longitude - longitude) < CITY_MATCH_TOLERANCE_DEGREES
  );
}

interface LocationPickerProps {
  idPrefix: string;
  latitude: number;
  longitude: number;
  onLocationChange: (latitude: number, longitude: number) => void;
}

export default function LocationPicker({ idPrefix, latitude, longitude, onLocationChange }: LocationPickerProps) {
  const [locationStatus, setLocationStatus] = useState<LocationStatus>("idle");

  const matchedCity = findMatchingCity(latitude, longitude);
  const selectedCityValue = matchedCity?.name ?? CUSTOM_LOCATION_VALUE;
  const isLocating = locationStatus === "locating";
  const locateButtonLabel = isLocating ? "Određujem…" : "Koristi moju lokaciju";
  const currentLocationName = matchedCity?.name ?? "vlastite koordinate";

  const handleCityChange = (cityName: string) => {
    const city = CROATIAN_CITIES.find((candidate) => candidate.name === cityName);
    if (!city) return;
    setLocationStatus("idle");
    onLocationChange(city.latitude, city.longitude);
  };

  const handleUseMyLocation = () => {
    if (!("geolocation" in navigator)) {
      setLocationStatus("unsupported");
      return;
    }
    setLocationStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        onLocationChange(roundCoordinate(position.coords.latitude), roundCoordinate(position.coords.longitude));
        setLocationStatus("success");
      },
      (error) => {
        setLocationStatus(error.code === error.PERMISSION_DENIED ? "denied" : "unavailable");
      },
      { timeout: GEOLOCATION_TIMEOUT_MS, maximumAge: GEOLOCATION_MAX_AGE_MS }
    );
  };

  const citySelectId = `${idPrefix}-city`;
  const latitudeId = `${idPrefix}-latitude`;
  const longitudeId = `${idPrefix}-longitude`;
  const statusId = `${idPrefix}-status`;

  return (
    <div className={FIELD_GROUP_CLASSES}>
      <label htmlFor={citySelectId} className={LABEL_CLASSES}>Lokacija sustava</label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <select
          id={citySelectId}
          className={`${INPUT_CLASSES} sm:max-w-xs`}
          value={selectedCityValue}
          onChange={(event) => handleCityChange(event.target.value)}
          aria-describedby={statusId}
        >
          <option value={CUSTOM_LOCATION_VALUE} disabled>Vlastite koordinate</option>
          {CROATIAN_CITIES.map((city) => (
            <option key={city.name} value={city.name}>{city.name}</option>
          ))}
        </select>
        <button type="button" className={SECONDARY_BUTTON_CLASSES} onClick={handleUseMyLocation} disabled={isLocating}>
          {locateButtonLabel}
        </button>
      </div>
      <span id={statusId} className={HELP_TEXT_CLASSES} aria-live="polite">
        Koristi se za vremensku prognozu. Trenutno: {currentLocationName} ({latitude}, {longitude}). {LOCATION_STATUS_MESSAGES[locationStatus]}
      </span>
      <details>
        <summary className={DETAILS_SUMMARY_CLASSES}>Napredno — točne koordinate</summary>
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 mt-2">
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={latitudeId} className={LABEL_CLASSES}>Geografska širina (latitude)</label>
            <DecimalInput id={latitudeId} className={INPUT_CLASSES} value={latitude} onValueChange={(value) => onLocationChange(value, longitude)} />
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={longitudeId} className={LABEL_CLASSES}>Geografska dužina (longitude)</label>
            <DecimalInput id={longitudeId} className={INPUT_CLASSES} value={longitude} onValueChange={(value) => onLocationChange(latitude, value)} />
          </div>
        </div>
      </details>
    </div>
  );
}
