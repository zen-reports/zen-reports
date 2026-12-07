/**
 * Console output fixtures for the Zen Vitest reporter.
 *
 * This is the Vitest port of `packages/reporter-playwright/tests/std-output.spec.ts`:
 * it exercises the `onUserConsoleLog` hook and the `stdout`/`stderr` arrays
 * surfaced on report test cases.
 *
 * Note: the reporter does not ingest Vitest test annotations yet, so the
 * `expect.annotate` equivalents from the Playwright spec are intentionally
 * not ported here.
 */
import { it } from 'vitest';

// eslint-disable-next-line vitest/expect-expect -- Intentional stdout/stderr fixture
it('logs multi-line stdout and stderr output', { tags: ['std-output'] }, () => {
  console.log('Starting SWAPI fetch demo');
  console.log('Endpoint: https://swapi.dev/api/people/1');
  console.log('Requesting data...');
  console.log('Received HTTP 200 OK');
  console.log('Character count: 1');
  console.log('Name: Luke Skywalker');
  console.log('Appears in 14 films');
  console.log('Parsing JSON response');
  console.log('Logging result for reporter capture');
  console.log('Done with stdout demo');

  console.error('First stderr line: simulated warning');
  console.error('Second stderr line: simulated error');
  console.error('Third stderr line: simulated trace');
  console.error('Fourth stderr line: simulated stack');
  console.error('Fifth stderr line: simulated context');
  console.error('Sixth stderr line: simulated details');
  console.error('Seventh stderr line: simulated cause');
  console.error('Eighth stderr line: simulated impact');
  console.error('Ninth stderr line: simulated resolution');
  console.error('Tenth stderr line: done with stderr demo');
});

// eslint-disable-next-line vitest/expect-expect -- Intentional stdout JSON fixture
it('logs pretty-printed JSON payload to stdout', { tags: ['std-output'] }, () => {
  const payload = {
    name: 'Luke Skywalker',
    height: 172,
    mass: 72,
    hair_color: 'blond',
    skin_color: 'fair',
    eye_color: 'blue',
    birth_year: '19BBY',
    gender: 'male',
    homeworld: 'Tatooine',
    films: ['A New Hope', 'The Empire Strikes Back', 'The Return of the Jedi'],
  };
  console.log(JSON.stringify(payload, null, 2));
});
