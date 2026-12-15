import { expect, test, type Page, type Route } from '@playwright/test';

const prompt = 'Open https://example.com and report the main heading.';
const answer = 'Example Domain';

function stream(route: Route, ...events: Array<[string, Record<string, unknown>]>) {
  return route.fulfill({
    contentType: 'text/event-stream',
    body: events
      .map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify({ apiVersion: 1, ...data })}\n\n`)
      .join(''),
  });
}

async function submitRun(page: Page, apiKey: string) {
  await page.getByPlaceholder('What should the browser do?').fill(prompt);
  await page.getByLabel('API Key', { exact: true }).fill(apiKey);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
}

test('the homepage keeps both header actions in reach on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const library = page.getByRole('region', { name: 'Text, not screenshots' });
  const video = library.locator('video');
  await video.scrollIntoViewIfNeeded();
  await expect(video).toBeInViewport({ ratio: 1 });
  const navigation = page.getByRole('navigation');
  await expect(navigation.getByRole('link', { name: 'Download', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(navigation.getByRole('link', { name: 'Try it live' })).toBeInViewport({ ratio: 1 });
});

test('start a run from the home page and read its answer and skill', async ({ page }) => {
  const launch = Promise.withResolvers<void>();
  await page.route('**/api/v1/runs', async (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toMatchObject({ prompt, llm_config: { api_key: 'test-key' } });
    await launch.promise;
    await route.fulfill({ status: 201, json: { session_id: 'heading-run' } });
  });
  const finish = Promise.withResolvers<void>();
  await page.route('**/api/v1/runs/heading-run/stream', async (route) => {
    await finish.promise;
    await stream(
      route,
      [
        'step',
        { step: 0, action: 'read_page', reasoning: 'Read the heading', page_title: answer, url: 'https://example.com' },
      ],
      [
        'skill_generated',
        {
          skill: {
            title: 'Read a heading',
            description: 'Find the page heading.',
            steps: [],
            markdown: '# Read a heading',
          },
        },
      ],
      ['completed', { answer, llm_calls: 2 }],
    );
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Let the agent click through for you.' })).toBeVisible();
  for (const region of ['navigation', 'contentinfo'] as const) {
    await expect(page.getByRole(region).getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute(
      'href',
      'https://github.com/idan-rubin/browserclaw',
    );
  }
  const navigation = page.getByRole('navigation');
  const downloadLink = navigation.getByRole('link', { name: 'Download', exact: true });
  await expect(downloadLink).toBeVisible();
  await expect(downloadLink).toHaveAttribute('href', 'https://github.com/idan-rubin/browserclaw-desktop/releases/latest');
  await navigation.getByRole('link', { name: 'Try it live' }).click();
  await submitRun(page, 'test-key');
  await expect(page.getByRole('dialog')).toContainText('Starting run');
  launch.resolve();
  await expect(page).toHaveURL(/\/run\/heading-run$/);
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(page.getByTitle('Browser stream')).toHaveCount(0);
  finish.resolve();
  await expect(page.getByText('Run completed', { exact: true })).toBeVisible();
  await expect(page.getByText(answer, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Steps' })).toBeVisible();
  await expect(page.getByText('Duration', { exact: true })).toBeVisible();
  await expect(page.getByText('Total steps', { exact: true })).toBeVisible();
  await expect(page.getByText('Pages visited', { exact: true })).toBeVisible();
  await expect(page.getByText('Read a heading', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .md' }).click();
  expect((await download).suggestedFilename()).toBe('read-a-heading.md');
  await expect(page.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
});

test('create a skill and retry a failed run with the original prompt', async ({ page }) => {
  await page.route('**/api/v1/runs', (route) =>
    route.fulfill({ status: 503, json: { error: 'Service unavailable' } }),
  );
  await page.goto('/skills');
  await page.getByRole('link', { name: 'Create your own skill' }).click();
  await expect(page).toHaveURL(/\/try$/);
  await submitRun(page, 'test-key');
  await page.getByRole('link', { name: 'Try again' }).click();
  await expect(page.getByPlaceholder('What should the browser do?')).toHaveValue(prompt);
});

test('an incomplete run shows both the reason and the partial findings', async ({ page }) => {
  await page.route('**/api/v1/runs/incomplete/stream', (route) =>
    stream(route, [
      'failed',
      { error: 'Could not verify the remaining entries', answer: 'Two entries were verified.' },
    ]),
  );
  await page.goto('/run/incomplete');
  await expect(page.getByText('Run failed', { exact: true })).toBeVisible();
  await expect(page.getByText('Could not verify the remaining entries')).toBeVisible();
  await expect(page.getByText('Partial findings', { exact: true })).toBeVisible();
  await expect(page.getByText('Two entries were verified.')).toBeVisible();
});

test('Compare lets the second agent finish after the first one fails', async ({ page }) => {
  const canceled: string[] = [];
  await page.route('**/api/v1/{runs,bu-runs}', (route) =>
    route.fulfill({ status: 201, json: { session_id: 'comparison' } }),
  );
  await page.route('**/api/v1/{runs,bu-runs}/comparison', async (route) => {
    if (route.request().method() === 'DELETE') canceled.push(route.request().url());
    await route.fulfill({ status: 204 });
  });
  await page.route('**/api/v1/runs/comparison/stream', (route) =>
    stream(route, ['failed', { error: 'The lookup was incomplete', answer: 'Found one entry.' }]),
  );
  const finishSecond = Promise.withResolvers<void>();
  await page.route('**/api/v1/bu-runs/comparison/stream', async (route) => {
    await finishSecond.promise;
    await stream(route, ['completed', { answer: 'All three entries are available.' }]);
  });

  await page.goto('/compare/ui-test');
  await page.getByPlaceholder('Same prompt, both agents, same model.').fill(prompt);
  await page.getByLabel('API Key', { exact: true }).fill('test-key');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByText('The lookup was incomplete', { exact: false })).toBeVisible();
  await expect(page.getByText('Found one entry.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Running…' })).toBeDisabled();
  finishSecond.resolve();
  await expect(page.getByText('All three entries are available.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run again' })).toBeEnabled();
  expect(canceled).toEqual([]);
});

test('live agent reads the heading from example.com', async ({ page }) => {
  const apiKey = process.env.BC_AGENT_E2E_ANTHROPIC_KEY;
  test.skip(!apiKey, 'Requires a running local stack on port 3000 and BC_AGENT_E2E_ANTHROPIC_KEY.');
  test.setTimeout(180_000);
  await page.goto('http://localhost:3000/try');
  await submitRun(page, apiKey!);
  await page.addLocatorHandler(page.getByRole('button', { name: 'Allow once' }), async () => {
    await expect(page.getByText(/Action: navigate/)).toContainText('Send: "https://example.com/"');
    await page.getByRole('button', { name: 'Allow once' }).click();
  });
  await expect(page.getByText('Run completed', { exact: true })).toBeVisible({ timeout: 150_000 });
  await expect(page.getByText('Answer', { exact: true }).locator('..')).toContainText(/Example Domain/i);
});
