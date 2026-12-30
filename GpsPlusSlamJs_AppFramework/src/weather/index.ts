/**
 * The weather of a place and an hour as plain numbers, from free services
 * that allow commercial use, kept on the device for use without a network.
 */
export {
  createWeatherSource,
  type WeatherFetch,
  type WeatherSource,
  type WeatherSourceOptions,
  type WeatherStatus,
} from './weather-source.js';
export {
  weatherState,
  WEATHER_STATE_LIMITS,
  type WeatherState,
} from './weather-state.js';
export type {
  WeatherCredit,
  WeatherHour,
  WeatherPlace,
  WeatherServiceId,
} from './weather-types.js';
