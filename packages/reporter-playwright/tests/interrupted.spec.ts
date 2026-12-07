import { test } from '@playwright/test';

// eslint-disable-next-line playwright/expect-expect -- Intentional interrupted fixture
test.fail(
  'should be interrupted',
  {
    tag: ['@interrupted'],
  },

  async ({}, testInfo) => {
    console.log('Simulating test interruption via testInfo...');
    testInfo.status = 'interrupted';
    throw new Error('Test execution was interrupted');
  }
);
