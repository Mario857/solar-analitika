import { NextRequest, NextResponse } from "next/server";

/**
 * Open-Meteo serves recent and future days from the forecast endpoint and older
 * days from the archive endpoint. The forecast endpoint silently returns nulls
 * for dates past its ~80-day window rather than erroring, which previously left
 * whole weeks of a month with zero irradiance and quietly shrank the Performance
 * Ratio sample. Requests are routed by date and merged.
 */
const OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast";
const OPEN_METEO_ARCHIVE = "https://archive-api.open-meteo.com/v1/archive";

/** Days back beyond which the forecast endpoint stops returning real data */
const FORECAST_PAST_WINDOW_DAYS = 60;
/** Last day ahead the forecast endpoint accepts (16 days counting today; one spare for server time zone) */
const FORECAST_FUTURE_WINDOW_DAYS = 14;
/** HEP meter timestamps are Croatian local time — irradiance must bucket the same way */
const TIME_ZONE = "Europe/Zagreb";

/* Open-Meteo documents tilt as 0° (horizontal) to 90° (vertical) and azimuth as
   0° south, −90° east, 90° west, ±180° north. */
const MAX_TILT_DEGREES = 90;
const MAX_AZIMUTH_DEGREES = 180;

interface HourlyRadiation {
  time: string[];
  shortwave_radiation: (number | null)[];
  /** Irradiance in the plane of the panels — only present when tilt/azimuth were sent */
  global_tilted_irradiance?: (number | null)[];
}

interface PanelOrientationParams {
  tilt: string;
  azimuth: string;
}

/** Null when the text is not a number inside the allowed range */
function parseAngle(text: string, minimum: number, maximum: number): number | null {
  if (text.trim() === "") return null;
  const angle = Number(text);
  if (!Number.isFinite(angle) || angle < minimum || angle > maximum) return null;
  return angle;
}

function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface RadiationRequest {
  baseUrl: string;
  latitude: string;
  longitude: string;
  startDate: string;
  endDate: string;
  /** Null requests horizontal irradiance only, exactly as before orientation existed */
  orientation: PanelOrientationParams | null;
}

async function requestRadiation(radiationRequest: RadiationRequest): Promise<HourlyRadiation | null> {
  const { baseUrl, latitude, longitude, startDate, endDate, orientation } = radiationRequest;
  const url = new URL(baseUrl);
  url.searchParams.set("latitude", latitude);
  url.searchParams.set("longitude", longitude);
  url.searchParams.set("timezone", TIME_ZONE);
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);
  if (orientation) {
    url.searchParams.set("hourly", "shortwave_radiation,global_tilted_irradiance");
    url.searchParams.set("tilt", orientation.tilt);
    url.searchParams.set("azimuth", orientation.azimuth);
  } else {
    url.searchParams.set("hourly", "shortwave_radiation");
  }

  const response = await fetch(url.toString());
  if (!response.ok) return null;

  const data = await response.json();
  if (!data?.hourly?.time) return null;
  return data.hourly as HourlyRadiation;
}

async function fetchRadiation(radiationRequest: RadiationRequest): Promise<HourlyRadiation | null> {
  const hourly = await requestRadiation(radiationRequest);
  if (hourly || !radiationRequest.orientation) return hourly;
  /* If an endpoint ever refuses the tilted variable, horizontal irradiance alone
     still keeps the production forecast working — only the efficiency verdict is lost. */
  return requestRadiation({ ...radiationRequest, orientation: null });
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const latitude = params.get("latitude");
    const longitude = params.get("longitude");
    const startDate = params.get("start_date");
    const requestedEndDate = params.get("end_date");

    if (!latitude || !longitude) {
      return NextResponse.json({ error: "Missing latitude/longitude" }, { status: 400 });
    }
    if (!startDate || !requestedEndDate) {
      return NextResponse.json({ error: "Missing start_date/end_date" }, { status: 400 });
    }

    /* Tilted irradiance is opt-in: both angles must be present, otherwise the
       request and the response are exactly what they were before. */
    const tiltParam = params.get("tilt");
    const azimuthParam = params.get("azimuth");
    let orientation: PanelOrientationParams | null = null;
    if (tiltParam !== null && azimuthParam !== null) {
      const tilt = parseAngle(tiltParam, 0, MAX_TILT_DEGREES);
      const azimuth = parseAngle(azimuthParam, -MAX_AZIMUTH_DEGREES, MAX_AZIMUTH_DEGREES);
      if (tilt === null || azimuth === null) {
        return NextResponse.json({ error: "Invalid tilt/azimuth" }, { status: 400 });
      }
      orientation = { tilt: String(tilt), azimuth: String(azimuth) };
    }

    /* Open-Meteo rejects the whole request when the range runs past its forecast
       horizon (16 days counting today), so one day too many used to lose every day. */
    const forecastCeiling = new Date();
    forecastCeiling.setDate(forecastCeiling.getDate() + FORECAST_FUTURE_WINDOW_DAYS);
    const forecastCeilingKey = toDateKey(forecastCeiling);
    const endDate = requestedEndDate > forecastCeilingKey ? forecastCeilingKey : requestedEndDate;
    if (startDate > endDate) {
      return NextResponse.json({ error: "Range is beyond the forecast horizon" }, { status: 400 });
    }

    /* Split the range at the point where the forecast endpoint stops having data */
    const forecastFloor = new Date();
    forecastFloor.setDate(forecastFloor.getDate() - FORECAST_PAST_WINDOW_DAYS);
    const forecastFloorKey = toDateKey(forecastFloor);

    const archiveEnd = endDate < forecastFloorKey ? endDate : forecastFloorKey;
    const forecastStart = startDate > forecastFloorKey ? startDate : forecastFloorKey;

    const requests: Promise<HourlyRadiation | null>[] = [];
    if (startDate < forecastFloorKey) {
      requests.push(fetchRadiation({ baseUrl: OPEN_METEO_ARCHIVE, latitude, longitude, startDate, endDate: archiveEnd, orientation }));
    }
    if (endDate >= forecastFloorKey) {
      requests.push(fetchRadiation({ baseUrl: OPEN_METEO_FORECAST, latitude, longitude, startDate: forecastStart, endDate, orientation }));
    }

    const results = await Promise.all(requests);
    const merged = new Map<string, number>();
    /* Kept as a separate series: the archive can lag a few days, leaving an hour
       with horizontal irradiance from one source and tilted only in the other. */
    const mergedTilted = new Map<string, number>();
    for (const hourly of results) {
      if (!hourly) continue;
      for (let i = 0; i < hourly.time.length; i++) {
        const time = hourly.time[i];
        const tiltedRadiation = hourly.global_tilted_irradiance?.[i];
        if (typeof tiltedRadiation === "number" && !mergedTilted.has(time)) {
          mergedTilted.set(time, tiltedRadiation);
        }
        const radiation = hourly.shortwave_radiation[i];
        /* Archive and forecast overlap by a day or two — the archive value wins
           because it is the measured reanalysis rather than a model run. */
        if (radiation === null || merged.has(time)) continue;
        merged.set(time, radiation);
      }
    }

    if (merged.size === 0) {
      return NextResponse.json({ error: "No radiation data available" }, { status: 502 });
    }

    const times = [...merged.keys()].sort();
    const shortwaveRadiation = times.map((time) => merged.get(time) ?? 0);
    if (!orientation || mergedTilted.size === 0) {
      return NextResponse.json({
        hourly: { time: times, shortwave_radiation: shortwaveRadiation },
      });
    }

    return NextResponse.json({
      hourly: {
        time: times,
        shortwave_radiation: shortwaveRadiation,
        /* Missing hours stay null (not 0) so the client can tell "no data" from
           "dark" and leave such days out of the efficiency figures. */
        global_tilted_irradiance: times.map((time) => mergedTilted.get(time) ?? null),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
