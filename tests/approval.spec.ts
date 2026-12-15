import { expect, test } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { displayTicket } from '../src/Services/Browser/src/owner';

const session = 'c'.repeat(32);
const secret = 'fixture-secret';

test('the display ticket works only for the same signed client before expiry', async ({ request }) => {
  const id = 'a'.repeat(32);
  const cookie = (value: string) =>
    'bc_client=' +
    value +
    '.' +
    createHmac('sha256', secret)
      .update('bc-client-v1:' + value)
      .digest('hex');
  const ticket = displayTicket('client:' + id, secret);
  const authorize = (Cookie: string, token: string) =>
    request.get('/api/v1/display', { headers: { Cookie, 'X-Forwarded-Uri': '/vnc/websockify?token=' + token } });
  expect((await authorize(cookie(id), ticket)).status()).toBe(204);
  expect((await authorize(cookie('b'.repeat(32)), ticket)).status()).toBe(403);
  expect((await authorize('bc_client=' + id, ticket)).status()).toBe(403);
  expect((await authorize(cookie(id), session)).status()).toBe(403);
  expect((await authorize(cookie(id), ticket.replace(/^\d+/, '1000000000000'))).status()).toBe(403);
});

for (const approved of [true, false]) {
  test('the run submits a separate ' + (approved ? 'approval' : 'denial'), async ({ page }) => {
    const stream = '/api/v1/runs/' + session + '/stream';
    await page.route('**/vnc/vnc.html*', (route) => route.fulfill({ body: 'Preview' }));
    await page.route('**' + stream, (route) =>
      route.fulfill({
        contentType: 'text/event-stream',
        body:
          'event: connected\ndata: {"apiVersion":1,"display_token":"preview-ticket"}\n\n' +
          'event: approval_required\ndata: {"apiVersion":1,"id":"pending","description":"Confirm the search"}\n\n',
      }),
    );
    await page.route('**/respond', (route) => route.fulfill({ json: { success: true } }));
    await page.goto('/run/' + session);
    const frame = page.getByTitle('Browser stream');
    await expect(frame).toHaveAttribute('src', /preview-ticket/);
    await expect(frame).not.toHaveAttribute('src', new RegExp(session));
    await expect(page.getByText('Confirm the search')).toBeVisible();
    const response = page.waitForRequest('**/respond');
    await page.getByRole('button', { name: approved ? 'Allow once' : 'Stop run' }).click();
    expect((await response).postDataJSON()).toEqual({ approvalId: 'pending', approved });
  });
}

test('display refresh requires the signed client and a same-site request', async ({ request }) => {
  const url = '/api/v1/runs/' + session + '/display';
  expect((await request.post(url)).status()).toBe(403);
  expect((await request.post(url, { headers: { Cookie: 'bc_client=' + 'a'.repeat(32) } })).status()).toBe(403);
  expect((await request.post(url, { headers: { Origin: 'https://other.example' } })).status()).toBe(403);
});

for (const compare of [false, true]) {
  test((compare ? 'Compare' : 'Run') + ' reconnects only the preview with a new ticket', async ({ page }) => {
    const run = '/api/v1/runs/' + session;
    let streams = 0;
    let renewals = 0;
    await page.route('**/vnc*/vnc.html*', (route) => route.fulfill({ body: 'Preview' }));
    await page.route('**' + run + '/stream', (route) => {
      streams++;
      return route.fulfill({
        contentType: 'text/event-stream',
        body: 'event: connected\ndata: {"apiVersion":1,"display_token":"expired-ticket"}\n\n',
      });
    });
    await page.route('**' + run + '/display', (route) => {
      expect(route.request().method()).toBe('POST');
      renewals++;
      return route.fulfill({ json: { display_token: 'fresh-ticket' } });
    });
    if (compare) {
      await page.route('**/api/v1/{runs,bu-runs}', (route) =>
        route.fulfill({ status: 201, json: { session_id: session } }),
      );
      await page.route('**/api/v1/bu-runs/*/stream', (route) =>
        route.fulfill({ contentType: 'text/event-stream', body: 'event: connected\ndata: {}\n\n' }),
      );
      await page.goto('/compare/ui-test');
      await page.getByPlaceholder('Same prompt, both agents, same model.').fill('Read the title');
      await page.getByLabel('API Key', { exact: true }).fill('test-key');
      await page.getByRole('button', { name: 'Run', exact: true }).click();
    } else {
      await page.goto('/run/' + session);
    }
    const preview = page.getByTitle(compare ? 'browserclaw browser stream' : 'Browser stream', { exact: true });
    await expect(preview).toHaveAttribute('src', /expired-ticket/);
    await page.getByRole('button', { name: 'Reconnect preview' }).click();
    await expect(preview).toHaveAttribute('src', /fresh-ticket/);
    expect(renewals).toBe(1);
    expect(streams).toBe(1);
  });
}
