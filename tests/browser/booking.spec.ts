import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { removeBrowserAccount } from '../../apps/api/test/browser-fixture';

test('customer can create an account, reload, log out and log back in', async ({ page }) => {
  const email = 'browser-' + randomUUID() + '@example.com';
  try {
    const password = randomUUID();
    const dialog = page.getByRole('dialog');
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await dialog.getByLabel('First name').fill('Anika');
    await dialog.getByLabel('Last name').fill('Test');
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByLabel('Password', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Create account' }).click();
    const profile = page.getByRole('link', { name: /Anika/ });
    await expect(profile).toBeVisible();
    const action = (name: string) => page.getByRole('button', { name, exact: true });
    await page.getByLabel('Round trip').check();
    await action('Search flights').click();
    await page.getByLabel('Non-stop', { exact: true }).check();
    await action('Select').first().click();
    await action('Select').first().click();
    await page.getByLabel('Full name').fill('Test Person');
    await page.getByLabel('Date of birth').fill('1995-01-01');
    await action('Review booking').click();
    await action('Continue to payment').click();
    await page.getByRole('button', { name: /Pay .*Test mode/ }).click();
    await action('Simulate decline').click();
    await expect(page.locator('p[role=alert]')).toContainText('declined');
    await action('Simulate success').click();
    await expect(page.getByText('Test payment confirmed')).toBeVisible();
    await page.reload();
    await expect(profile).toBeVisible();
    await page.getByRole('link', { name: 'My trips' }).click();
    await expect(page).toHaveURL(/my-trips$/);
    await expect(dialog).toHaveCount(0);
    const main = page.locator('main');
    await main.getByRole('searchbox').fill('nomatch123');
    await expect(main).toContainText('No matching bookings');
    await main.getByRole('searchbox').clear();
    await page.locator('main summary').first().click();
    await expect(main).toContainText('Test Person');
    await expect(main.getByText('E-ticket PDF')).toBeVisible();
    await action('Cancel booking').click();
    await action('Confirm cancellation').click();
    await expect(main).toContainText('Booking cancelled');
    await profile.click();
    await expect(page).toHaveURL(/profile$/);
    await expect(main).toContainText(email);
    await action('Edit name').click();
    await main.getByLabel('Last name').fill('Kapoor');
    await action('Save changes').click();
    await expect(main).toContainText('Anika Kapoor');
    await page.reload();
    await expect(main).toContainText('Anika Kapoor');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await action('Log out').click();
    await page.waitForURL('/');
    await page.getByRole('button', { name: 'Log in' }).click();
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByLabel('Password', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Log in' }).click();
    await profile.click();
    await action('Log out').click();
    await page.waitForURL('/');
    await expect(page.getByRole('button', { name: 'Sign up' })).toBeVisible();
  } finally {
    await removeBrowserAccount(email);
  }
});

for (const width of [390, 1440]) {
  test('flight and charter planning at width ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(button('Sign up')).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await button('Plan a trip to Goa').click();
    await page.getByLabel('Round trip').check();
    await button('Search flights').click();
    const dialog = page.getByRole('dialog');
    await button('Save trip').click();
    await expect(dialog).toContainText('Goa');
    await button('Save trip').click();
    await expect(page).toHaveURL(/my-trips[?]tab=saved/);
    await page.reload();
    await expect(page.locator('main')).toContainText('Goa');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('link', { name: /Open plan/ }).click();
    await expect(page).toHaveURL(/plan=/);
    await expect(page.locator('main')).toContainText('Goa');
    await page.goBack();
    await button('Remove trip to Goa').click();
    await expect(page.locator('main')).toContainText('No saved trips');
    await page.getByRole('link', { name: 'AeroVia home' }).click();
    await button('Private charter').click();
    await button('Swap airports').click();
    await button('Browse aircraft').click();
    await expect(page.getByText('Aircraft catalogue')).toBeVisible();
    await expect(page.getByRole('heading', { name: /New Delhi.*Bengaluru/ })).toBeVisible();
  });
}

test('charter comparison, deposit and remaining payment', async ({ page }) => {
  const email = 'browser-' + randomUUID() + '@example.com';
  try {
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await page.goto('/');
    await button('Sign up').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('First name').fill('Demo');
    await dialog.getByLabel('Last name').fill('Guest');
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByLabel('Password', { exact: true }).fill(randomUUID());
    await button('Create account').click();
    await expect(page.getByRole('link', { name: /Demo · Profile/ })).toBeVisible();
    await button('Private charter').click();
    await button('Browse aircraft').click();
    await button('Request quotations').click();
    await button('Choose Citation CJ3').click();
    await page.getByRole('button', { name: /Reserve ·/ }).click();
    await page.getByRole('button', { name: /Pay .*Test mode/ }).click();
    await button('Simulate success').click();
    await button('Pay remaining balance').click();
    await page.getByRole('button', { name: /Pay .*Test mode/ }).click();
    await button('Simulate success').click();
    await expect(page.getByText(/Fully paid/)).toBeVisible();
    await page.reload();
    await page.getByRole('link', { name: 'My trips' }).click();
    await page.getByRole('link', { name: 'Private charters' }).click();
    await page.locator('main summary').first().click();
    await expect(page.locator('main')).toContainText('Fully paid');
  } finally {
    await removeBrowserAccount(email);
  }
});

test('demo operator can view fleet and maintenance controls', async ({ page }) => {
  const { readFileSync } = await import('node:fs');
  const [email, password] = readFileSync('.env.operators', 'utf8').trim().split('\n')[0].split(' ');
  await page.goto('/');
  await page.getByRole('button', { name: 'Log in' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByLabel('Password', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('button', { name: 'Fleet', exact: true }).click();
  await expect(page.getByText('Operator dashboard')).toBeVisible();
  await page.locator('summary').filter({ hasText: 'Citation CJ3' }).first().click();
  await expect(page.getByRole('button', { name: 'Block availability' })).toBeVisible();
});

test('admin can inspect revenue and review queues', async ({ page }) => {
  const { readFileSync } = await import('node:fs');
  const [email, password] = readFileSync('.env.admin', 'utf8').trim().split('\n')[0].split(' ');
  await page.goto('/');
  await page.getByRole('button', { name: 'Log in' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByLabel('Password', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('link', { name: 'Admin', exact: true }).click();
  await expect(page.getByText('Net collected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await expect(page.getByText('PostgreSQL · up')).toBeVisible();
  await expect(page.getByText('Redis · up')).toBeVisible();
  await page.getByRole('button', { name: 'Users', exact: true }).click();
  await page.getByLabel('Search', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('article').filter({ hasText: email })).toHaveCount(1);
  for (const name of ['Operators', 'Bookings', 'Payments', 'Activity']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByText(/records · Page 1/)).toBeVisible();
  }
});

test('page responses rotate nonces and disallow framing', async ({ request }) => {
  for (const path of ['/', '/admin', '/profile', '/my-trips']) {
    const first = await request.get(path);
    const headers = first.headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    const policy = headers['content-security-policy'];
    expect(policy).toContain("frame-ancestors 'none'");
    const nonce = policy.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    expect(await first.text()).toContain('nonce="' + nonce + '"');
    expect((await request.get(path)).headers()['content-security-policy']).not.toBe(policy);
  }
});

test('airline round trip stays bundled through passenger review', async ({ page }) => {
  const data = (data: unknown) => ({ json: { success: true, data } });
  await page.route('**/api/v1/flights/mode', (r) => r.fulfill(data({ inventory: 'test' })));
  await page.route('**/api/v1/flights/search', (r) => {
    const trip = r.request().postDataJSON();
    const flight = (from: string, to: string, date: string, number: string) => ({
      id: 0,
      airline: 'Sample Air',
      number,
      from,
      to,
      date,
      start: 600,
      minutes: 120,
      total: 15000,
      expires: new Date(Date.now() + 600000).toISOString(),
      segments: [
        {
          from,
          to,
          depart: date + 'T10:00:00',
          arrive: date + 'T12:00:00',
          number,
          operator: 'Sample Air',
        },
      ],
    });
    const outbound = flight('BLR', 'DEL', trip.departure, 'XX101');
    const inbound = flight('DEL', 'BLR', trip.returning, 'XX102');
    return r.fulfill(
      data({ inventory: 'test', searchId: randomUUID(), legs: [[{ ...outbound, inbound }]] }),
    );
  });
  await page.goto('/');
  await page.getByLabel('Round trip').check();
  await page.getByRole('button', { name: 'Search flights' }).click();
  await expect(page.getByText(/Duffel test inventory/)).toBeVisible();
  await expect(page.getByText(/DEL → BLR · XX102/)).toBeVisible();
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByLabel('Title', { exact: false }).selectOption('ms');
  await page.getByLabel('Given names').fill('Mira');
  await page.getByLabel('Family name').fill('Shah');
  await page.getByLabel('Date of birth').fill('1995-01-01');
  await page.getByLabel('Mobile with country code').fill('+919999999999');
  await page.getByRole('button', { name: 'Review booking' }).click();
  await expect(page.getByText(/ms Mira Shah/)).toBeVisible();
  await expect(page.getByText('₹15,000', { exact: true })).toBeVisible();
});
