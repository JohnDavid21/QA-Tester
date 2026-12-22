import { test, expect, url, login } from '../../checks/helpers.js';

// Start a test's name with a test case ID to update that case on the dashboard.
test('HOME-01 home page has a title', async ({ page }) => {
  await page.goto(url('/'));
  await expect(page).toHaveTitle(/\S/);
});

// Copy this pattern for your real flows, then remove ".skip".
test.skip('ORDER-01 a user can create an order', async ({ page }) => {
  await login(page, 'user'); // uses the "user" login saved on the dashboard
  await page.goto(url('/orders/create'));
  await page.getByLabel('Quantity').fill('2');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Order created')).toBeVisible();
});
