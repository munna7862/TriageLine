import type { Locator, Page } from '@playwright/test';

export class ShopPage {
  private readonly page: Page;
  readonly products: Locator;
  readonly note: Locator;

  constructor(page: Page) {
    this.page = page;
    this.products = page.getByRole('list', { name: 'Products' }).getByRole('listitem');
    this.note = page.getByRole('status');
  }

  async open(): Promise<void> {
    await this.page.goto('/');
  }

  async search(text: string): Promise<void> {
    await this.page.getByRole('searchbox', { name: 'Search' }).fill(text);
  }

  async add(product: string): Promise<void> {
    await this.products.filter({ hasText: product }).getByRole('button', { name: 'Add to cart' }).click();
  }
}
