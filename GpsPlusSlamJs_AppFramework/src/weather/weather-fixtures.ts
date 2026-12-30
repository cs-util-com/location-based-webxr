/**
 * Real answers of both services for public city centres, asked around
 * midnight UTC on 2026-12-30 and shortened to the fields and hours the tests
 * read. Test-only.
 */

/** MET Norway: snow, then sleet, then two stamps 6 hours apart. */
export const MET_ANSWER = {
  type: 'Feature',
  properties: {
    timeseries: [
      {
        time: '2026-12-30T13:00:00Z',
        data: {
          instant: {
            details: {
              air_temperature: -1.4,
              cloud_area_fraction: 98.2,
              cloud_area_fraction_high: 7.7,
              cloud_area_fraction_low: 76.3,
              cloud_area_fraction_medium: 89.0,
              fog_area_fraction: 0.0,
              relative_humidity: 87.2,
              wind_from_direction: 79.0,
              wind_speed: 2.2,
            },
          },
          next_1_hours: {
            summary: {
              symbol_code: 'snow',
            },
            details: {
              precipitation_amount: 0.6,
            },
          },
          next_6_hours: {
            summary: {
              symbol_code: 'lightsleet',
            },
            details: {
              precipitation_amount: 1.7,
            },
          },
        },
      },
      {
        time: '2026-12-30T14:00:00Z',
        data: {
          instant: {
            details: {
              air_temperature: -1.2,
              cloud_area_fraction: 100.0,
              cloud_area_fraction_high: 13.2,
              cloud_area_fraction_low: 97.3,
              cloud_area_fraction_medium: 99.5,
              fog_area_fraction: 0.0,
              relative_humidity: 93.2,
              wind_from_direction: 71.0,
              wind_speed: 2.4,
            },
          },
          next_1_hours: {
            summary: {
              symbol_code: 'lightsnow',
            },
            details: {
              precipitation_amount: 0.4,
            },
          },
          next_6_hours: {
            summary: {
              symbol_code: 'lightsleet',
            },
            details: {
              precipitation_amount: 1.7,
            },
          },
        },
      },
      {
        time: '2026-12-30T15:00:00Z',
        data: {
          instant: {
            details: {
              air_temperature: -0.6,
              cloud_area_fraction: 100.0,
              cloud_area_fraction_high: 9.6,
              cloud_area_fraction_low: 100.0,
              cloud_area_fraction_medium: 99.3,
              fog_area_fraction: 0.1,
              relative_humidity: 95.5,
              wind_from_direction: 76.0,
              wind_speed: 3.4,
            },
          },
          next_1_hours: {
            summary: {
              symbol_code: 'sleet',
            },
            details: {
              precipitation_amount: 0.7,
            },
          },
          next_6_hours: {
            summary: {
              symbol_code: 'lightsleet',
            },
            details: {
              precipitation_amount: 1.7,
            },
          },
        },
      },
      {
        time: '2027-01-08T06:00:00Z',
        data: {
          instant: {
            details: {
              air_temperature: -1.4,
              cloud_area_fraction: 100.0,
              cloud_area_fraction_high: 85.2,
              cloud_area_fraction_low: 100.0,
              cloud_area_fraction_medium: 92.2,
              relative_humidity: 91.1,
              wind_from_direction: 197.8,
              wind_speed: 1.6,
            },
          },
          next_6_hours: {
            summary: {
              symbol_code: 'cloudy',
            },
            details: {
              precipitation_amount: 0.0,
            },
          },
        },
      },
      {
        time: '2027-01-08T12:00:00Z',
        data: {
          instant: {
            details: {
              air_temperature: -0.5,
              cloud_area_fraction: 60.5,
              cloud_area_fraction_high: 50.4,
              cloud_area_fraction_low: 12.9,
              cloud_area_fraction_medium: 23.0,
              relative_humidity: 79.2,
              wind_from_direction: 200.9,
              wind_speed: 1.6,
            },
          },
          next_6_hours: {
            summary: {
              symbol_code: 'partlycloudy_day',
            },
            details: {
              precipitation_amount: 0.0,
            },
          },
        },
      },
    ],
  },
};

/** Bright Sky: two measured hours, then a forecast. */
export const BRIGHT_SKY_ANSWER = {
  weather: [
    {
      timestamp: '2026-12-28T01:00:00+00:00',
      source_id: 56911,
      precipitation: 0.0,
      sunshine: null,
      temperature: 2.7,
      wind_direction: 197,
      wind_speed: 7.9,
      cloud_cover: null,
      relative_humidity: 100,
      visibility: 35200,
      condition: null,
    },
    {
      timestamp: '2026-12-28T06:00:00+00:00',
      source_id: 56911,
      precipitation: 0.0,
      sunshine: null,
      temperature: 2.1,
      wind_direction: 231,
      wind_speed: 5.0,
      cloud_cover: 100,
      relative_humidity: 100,
      visibility: 4000,
      condition: 'dry',
    },
    {
      timestamp: '2026-12-30T16:00:00+00:00',
      source_id: 2207,
      precipitation: 0.1,
      sunshine: 0,
      temperature: -1.2,
      wind_direction: 27,
      wind_speed: 9.3,
      cloud_cover: 77,
      relative_humidity: null,
      visibility: 14900,
      condition: 'snow',
    },
    {
      timestamp: '2026-12-30T17:00:00+00:00',
      source_id: 2207,
      precipitation: 0.1,
      sunshine: 0,
      temperature: -1.1,
      wind_direction: 28,
      wind_speed: 9.3,
      cloud_cover: 81,
      relative_humidity: null,
      visibility: 13700,
      condition: 'snow',
    },
    {
      timestamp: '2027-01-01T00:00:00+00:00',
      source_id: 2207,
      precipitation: 0.3,
      sunshine: 0,
      temperature: 0.4,
      wind_direction: 34,
      wind_speed: 14.8,
      cloud_cover: 100,
      relative_humidity: null,
      visibility: 10700,
      condition: 'sleet',
    },
    {
      timestamp: '2027-01-05T00:00:00+00:00',
      source_id: 2207,
      precipitation: 0.0,
      sunshine: 0,
      temperature: -5.5,
      wind_direction: 23,
      wind_speed: 9.3,
      cloud_cover: 94,
      relative_humidity: null,
      visibility: 19500,
      condition: 'dry',
    },
  ],
  sources: [
    {
      id: 56911,
      observation_type: 'current',
    },
    {
      id: 2207,
      observation_type: 'forecast',
    },
  ],
};

/** Bright Sky outside its reach: no amount in any hour. */
export const BRIGHT_SKY_WITHOUT_AMOUNTS = {
  weather: [
    {
      timestamp: '2026-12-29T21:00:00+00:00',
      source_id: 142,
      precipitation: null,
      sunshine: null,
      temperature: 7.6,
      wind_direction: 308,
      wind_speed: 24.1,
      cloud_cover: 60,
      relative_humidity: null,
      visibility: 18400,
      condition: 'dry',
    },
    {
      timestamp: '2026-12-29T22:00:00+00:00',
      source_id: 142,
      precipitation: null,
      sunshine: null,
      temperature: 6.3,
      wind_direction: 317,
      wind_speed: 22.2,
      cloud_cover: 66,
      relative_humidity: null,
      visibility: 15900,
      condition: 'dry',
    },
    {
      timestamp: '2026-12-30T06:00:00+00:00',
      source_id: 142,
      precipitation: null,
      sunshine: null,
      temperature: 3.8,
      wind_direction: 337,
      wind_speed: 16.7,
      cloud_cover: 99,
      relative_humidity: null,
      visibility: 9600,
      condition: 'rain',
    },
  ],
  sources: [
    {
      id: 142,
      observation_type: 'forecast',
    },
  ],
};
