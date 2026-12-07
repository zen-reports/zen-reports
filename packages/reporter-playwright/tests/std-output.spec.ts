import { test } from '@playwright/test';

// eslint-disable-next-line playwright/expect-expect -- Intentional stdout fixture
test(
  'outputs 10 lines to stdout',
  {
    annotation: [
      {
        type: 'stdout-test',
        description:
          'Generates 10 lines of stdout to verify the >3 lines preview modal functionality in zen-reporter',
      },
    ],
  },
  async () => {
    for (let i = 1; i <= 10; i++) {
      console.log(
        `[STDOUT Log Line ${i}/10] Application step completed successfully at index ${i}`
      );
    }
  }
);

// eslint-disable-next-line playwright/expect-expect -- Intentional stderr fixture
test(
  'outputs 10 lines to stderr',
  {
    annotation: [
      {
        type: 'stderr-test',
        description:
          'Generates 10 lines of stderr to verify the >3 lines preview modal functionality in zen-reporter',
      },
    ],
  },
  async () => {
    for (let i = 1; i <= 10; i++) {
      console.error(
        `[STDERR Warning Line ${i}/10] Detailed warning trace or non-fatal exception stack line ${i}`
      );
    }
  }
);

// eslint-disable-next-line playwright/expect-expect -- Intentional stdout JSON fixture
test(
  'outputs formatted multi-line json to stdout',
  {
    annotation: [
      {
        type: 'stdout-json-test',
        description:
          'Prints pretty-printed JSON to stdout to verify multi-line discrete line parsing in zen-reporter',
      },
    ],
  },
  async () => {
    const swapiData = {
      name: 'Luke Skywalker',
      height: '172',
      mass: '77',
      hair_color: 'blond',
      skin_color: 'fair',
      eye_color: 'blue',
      birth_year: '19BBY',
      gender: 'male',
      homeworld: 'https://swapi.dev/api/planets/1/',
      films: [
        'https://swapi.dev/api/films/1/',
        'https://swapi.dev/api/films/2/',
        'https://swapi.dev/api/films/3/',
        'https://swapi.dev/api/films/6/',
      ],
      species: [],
      vehicles: ['https://swapi.dev/api/vehicles/14/', 'https://swapi.dev/api/vehicles/30/'],
      starships: ['https://swapi.dev/api/starships/12/', 'https://swapi.dev/api/starships/22/'],
      created: '2014-12-09T13:50:51.644000Z',
      edited: '2014-12-20T21:17:56.891000Z',
      url: 'https://swapi.dev/api/people/1/',
    };
    console.log(JSON.stringify(swapiData, null, 2));
  }
);
