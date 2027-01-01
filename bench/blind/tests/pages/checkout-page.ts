import type { Locator, Page } from '@playwright/test';

export class CheckoutPage {
  private readonly page: Page;
  readonly confirmation: Locator;

  constructor(page: Page) {
    this.page = page;
    this.confirmation = page.getByRole('status');
  }

  async open(): Promise<void> {
    await this.page.goto('/checkout');
  }

  async pay(name: string, email: string, card = '4111111111111111'): Promise<void> {
    await this.page.getByLabel('Name').fill(name);
    await this.page.getByLabel('E-mail').fill(email);
    await this.page.getByLabel('Card number').fill(card);
    await this.page.getByRole('button', { name: 'Pay now' }).click();
  }
}
