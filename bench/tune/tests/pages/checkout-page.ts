import type { Page } from '@playwright/test';

export class CheckoutPage {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async open(): Promise<void> {
    await this.page.goto('/checkout');
  }

  async pay(): Promise<void> {
    // The button is called "Pay now".
    await this.page.getByRole('button', { name: 'Send my order' }).click();
  }
}
