/**
 * The larger cities a visitor's first view may open at, the most populous
 * first. Each one's map tiles are stored, and its first view was looked at:
 * without both a visitor can wait a minute over empty ground.
 *
 * Places, names and time zones: GeoNames (https://www.geonames.org), CC BY 4.0.
 */

/** Name, country (ISO 3166-1), latitude, longitude, time zone (IANA). */
export type StartCity = readonly [
  name: string,
  country: string,
  lat: number,
  lng: number,
  timeZone: string,
];

export const START_CITIES: readonly StartCity[] = [
  ["Tokyo", "JP", 35.6896, 139.7006, "Asia/Tokyo"],
  ["London", "GB", 51.5055, -0.0754, "Europe/London"],
  ["New York", "US", 40.7677, -73.9807, "America/New_York"],
  ["Hong Kong", "HK", 22.2819, 114.1585, "Asia/Hong_Kong"],
  ["Rio de Janeiro", "BR", -22.9492, -43.1545, "America/Sao_Paulo"],
  ["Sydney", "AU", -33.8568, 151.2153, "Australia/Sydney"],
  ["Rome", "IT", 41.8902, 12.4922, "Europe/Rome"],
  ["Paris", "FR", 48.8584, 2.2945, "Europe/Paris"],
  ["Vienna", "AT", 48.2085, 16.3721, "Europe/Vienna"],
  ["Barcelona", "ES", 41.4036, 2.1744, "Europe/Madrid"],
  ["Munich", "DE", 48.1374, 11.5755, "Europe/Berlin"],
  ["Cologne", "DE", 50.9413, 6.9583, "Europe/Berlin"],
  ["Venice", "IT", 45.4341, 12.3388, "Europe/Rome"],
];
