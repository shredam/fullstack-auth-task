import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Corr3ct-horse-battery!';

/** A fresh account per test, so tests can run in parallel against one database. */
export function uniqueEmail(label = 'user'): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export async function signUp(page: Page, email = uniqueEmail(), name = 'Playwright User') {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to the application.' })).toBeVisible();
  return { email, name };
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export const signInHeading = (page: Page) =>
  page.getByRole('heading', { name: 'Sign in to your account' });

export const welcomeHeading = (page: Page) =>
  page.getByRole('heading', { name: 'Welcome to the application.' });
