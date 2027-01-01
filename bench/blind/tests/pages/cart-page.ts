import type { Locator, Page } from '@playwright/test';

export class CartPage {
  private readonly page: Page;
  readonly lines: Locator;
  readonly total: Locator;
  readonly checkoutButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.lines = page.locator('#lines tr');
    this.total = page.getByTestId('total');
    this.checkoutButton = page.getByRole('button', { name: 'Checkout' });
  }

  async open(): Promise<void> {
    await this.page.goto('/cart');
  }
}
