import { expect, test } from '@playwright/test';
import { PASSWORD, signIn, signInHeading, signUp, uniqueEmail, welcomeHeading } from './helpers';

test.describe('sign up, sign in, sign out', () => {
  test('a new user signs up and lands on the application', async ({ page }) => {
    const { email, name } = await signUp(page);
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
    await expect(page.getByText(`Good to see you, ${name}.`)).toBeVisible();
  });

  test('the session survives a reload', async ({ page }) => {
    await signUp(page);
    await page.reload();
    await expect(welcomeHeading(page)).toBeVisible();
  });

  test('logging out ends the session, and signing in starts a new one', async ({ page }) => {
    const { email } = await signUp(page);

    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(signInHeading(page)).toBeVisible();

    // The app page is no longer reachable.
    await page.goto('/');
    await expect(signInHeading(page)).toBeVisible();

    await signIn(page, email);
    await expect(welcomeHeading(page)).toBeVisible();
  });

  test('wrong credentials get one generic message', async ({ page }) => {
    const { email } = await signUp(page);
    await page.getByRole('button', { name: 'Log out' }).click();

    await signIn(page, email, 'Wr0ng-password!');
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password');

    await signIn(page, uniqueEmail('nobody'), PASSWORD);
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
  });

  test('a duplicate email is reported next to the email field', async ({ page, browser }) => {
    const { email } = await signUp(page);

    const other = await browser.newPage();
    await other.goto('/signup');
    await other.getByLabel('Email').fill(email.toUpperCase());
    await other.getByLabel('Name').fill('Someone Else');
    await other.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await other.getByRole('button', { name: 'Create account' }).click();
    await expect(other.getByText('An account with this email already exists')).toBeVisible();
    await other.close();
  });

  test('client-side validation runs before anything is sent', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/auth/signup')) requests.push(req.url());
    });

    await page.goto('/signup');
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByLabel('Name').fill('ab');
    await page.getByLabel('Password', { exact: true }).fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByText('Please enter a valid email address')).toBeVisible();
    await expect(page.getByText('Name must be at least 3 characters')).toBeVisible();
    expect(requests).toHaveLength(0);
  });

  test('after signing in, the user returns to the page they asked for', async ({ page }) => {
    const { email } = await signUp(page);
    await page.getByRole('button', { name: 'Log out' }).click();

    await page.goto('/?tab=security#sessions');
    await expect(signInHeading(page)).toBeVisible();

    await signIn(page, email);
    await expect(welcomeHeading(page)).toBeVisible();
    expect(
      new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash,
    ).toBe('/?tab=security#sessions');
  });
});

test.describe('several tabs', () => {
  test('logging out in one tab signs out the other tabs too', async ({ context }) => {
    const first = await context.newPage();
    await signUp(first);

    const second = await context.newPage();
    await second.goto('/');
    await expect(welcomeHeading(second)).toBeVisible();

    await first.getByRole('button', { name: 'Log out' }).click();
    await expect(signInHeading(first)).toBeVisible();
    await expect(signInHeading(second)).toBeVisible();
  });

  test('signing in in one tab signs in the other tabs too', async ({ context }) => {
    const first = await context.newPage();
    const { email } = await signUp(first);
    await first.getByRole('button', { name: 'Log out' }).click();

    const second = await context.newPage();
    await second.goto('/signin');
    await expect(signInHeading(second)).toBeVisible();

    await signIn(first, email);
    await expect(welcomeHeading(first)).toBeVisible();
    await expect(welcomeHeading(second)).toBeVisible();
  });
});
