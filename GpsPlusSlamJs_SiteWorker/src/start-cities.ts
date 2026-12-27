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
  ["São Paulo", "BR", -23.5475, -46.6361, "America/Sao_Paulo"],
  ["New Delhi", "IN", 28.6519, 77.2315, "Asia/Kolkata"],
  ["Tokyo", "JP", 35.6896, 139.7006, "Asia/Tokyo"],
  ["London", "GB", 51.5055, -0.0754, "Europe/London"],
  ["New York", "US", 40.7677, -73.9807, "America/New_York"],
  ["Bengaluru", "IN", 12.9719, 77.5937, "Asia/Kolkata"],
  ["Hong Kong", "HK", 22.2819, 114.1585, "Asia/Hong_Kong"],
  ["Rio de Janeiro", "BR", -22.9492, -43.1545, "America/Sao_Paulo"],
  ["Sydney", "AU", -33.8568, 151.2153, "Australia/Sydney"],
  ["Singapore", "SG", 1.2897, 103.8501, "Asia/Singapore"],
  ["Melbourne", "AU", -37.814, 144.9633, "Australia/Melbourne"],
  ["Los Angeles", "US", 34.0522, -118.2437, "America/Los_Angeles"],
  ["Berlin", "DE", 52.5244, 13.4105, "Europe/Berlin"],
  ["Madrid", "ES", 40.4165, -3.7026, "Europe/Madrid"],
  ["Toronto", "CA", 43.6533, -79.3839, "America/Toronto"],
  ["Rome", "IT", 41.8902, 12.4922, "Europe/Rome"],
  ["Paris", "FR", 48.8584, 2.2945, "Europe/Paris"],
  ["Hamburg", "DE", 53.5507, 9.993, "Europe/Berlin"],
  ["Warsaw", "PL", 52.2298, 21.0118, "Europe/Warsaw"],
  ["Vienna", "AT", 48.2085, 16.3721, "Europe/Vienna"],
  ["Barcelona", "ES", 41.4036, 2.1744, "Europe/Madrid"],
  ["Stockholm", "SE", 59.3294, 18.0687, "Europe/Stockholm"],
  ["Munich", "DE", 48.1374, 11.5755, "Europe/Berlin"],
  ["Milan", "IT", 45.4643, 9.1895, "Europe/Rome"],
  ["Prague", "CZ", 50.088, 14.4208, "Europe/Prague"],
  ["Copenhagen", "DK", 55.6759, 12.5655, "Europe/Copenhagen"],
  ["Oslo", "NO", 59.9127, 10.7461, "Europe/Oslo"],
  ["Cologne", "DE", 50.9413, 6.9583, "Europe/Berlin"],
  ["Dublin", "IE", 53.3331, -6.2489, "Europe/Dublin"],
  ["Austin", "US", 30.2672, -97.7431, "America/Chicago"],
  ["San Francisco", "US", 37.7749, -122.4194, "America/Los_Angeles"],
  ["Seattle", "US", 47.6062, -122.3321, "America/Los_Angeles"],
  ["Amsterdam", "NL", 52.374, 4.8897, "Europe/Amsterdam"],
  ["Washington", "US", 38.8951, -77.0364, "America/New_York"],
  ["Vancouver", "CA", 49.2497, -123.1193, "America/Vancouver"],
  ["Helsinki", "FI", 60.1695, 24.9354, "Europe/Helsinki"],
  ["Boston", "US", 42.3584, -71.0598, "America/New_York"],
  ["Stuttgart", "DE", 48.7823, 9.177, "Europe/Berlin"],
  ["Manchester", "GB", 53.4809, -2.2374, "Europe/London"],
  ["Atlanta", "US", 33.749, -84.388, "America/New_York"],
  ["Zürich", "CH", 47.3667, 8.55, "Europe/Zurich"],
  ["Venice", "IT", 45.4341, 12.3388, "Europe/Rome"],
];
