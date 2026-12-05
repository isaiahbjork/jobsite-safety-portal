// Autofill sources captured when a form starts: device GPS and current weather.
// Both degrade gracefully: GPS falls back to the project location, weather to the last
// reading cached on the device (or "unavailable" with a manual entry option).

import { kv } from "./device/db";
import type { GpsReading, Project, WeatherReading } from "./data/types";
import { describeWeather } from "./weather-codes";

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

export async function getWeather(project: Pick<Project, "id" | "gps">): Promise<WeatherReading> {
  const key = `weather:${project.id}`;
  const cached = await kv.get<WeatherReading>(key);
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  if (!offline) {
    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${project.gps.lat}&longitude=${project.gps.lng}` +
        `&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto`;
      const res = await withTimeout(fetch(url), 5000);
      if (!res.ok) throw new Error(String(res.status));
      const j = (await res.json()) as { current: { temperature_2m: number; relative_humidity_2m: number; weather_code: number; wind_speed_10m: number } };
      const reading: WeatherReading = {
        tempF: Math.round(j.current.temperature_2m),
        code: j.current.weather_code,
        description: describeWeather(j.current.weather_code),
        windMph: Math.round(j.current.wind_speed_10m),
        humidity: Math.round(j.current.relative_humidity_2m),
        observedAt: new Date().toISOString(),
        source: "live",
      };
      await kv.set(key, reading);
      return reading;
    } catch {
      /* fall through to the cached reading */
    }
  }
  if (cached) return { ...cached, source: "cached" };
  return { tempF: null, code: null, description: "Unavailable offline", windMph: null, humidity: null, observedAt: new Date().toISOString(), source: "unavailable" };
}

export function getPosition(project: Pick<Project, "gps">): Promise<GpsReading> {
  const fallback = (): GpsReading => ({ lat: project.gps.lat, lng: project.gps.lng, accuracyM: null, capturedAt: new Date().toISOString(), source: "project" });
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) return Promise.resolve(fallback());
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback()), 9000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({
          lat: +pos.coords.latitude.toFixed(6),
          lng: +pos.coords.longitude.toFixed(6),
          accuracyM: Math.round(pos.coords.accuracy),
          capturedAt: new Date(pos.timestamp).toISOString(),
          source: "device",
        });
      },
      () => {
        clearTimeout(timer);
        resolve(fallback());
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );
  });
}

/** Distance in metres, for "you're 2.3 km from the jobsite" warnings. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371e3;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
