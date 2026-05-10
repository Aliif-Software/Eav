/**
 * Invoice Demo — E2E Tests
 *
 * Runs against a live dev server at http://localhost:4200.
 * All selectors use [data-cy] attributes for resilience to style/class changes.
 */
describe('Invoice Demo', () => {
  beforeEach(() => {
    cy.visit('/');
  });

  it('should load the invoice page', () => {
    cy.contains('h1', 'Invoice').should('be.visible');
    cy.contains('SYNCED').should('be.visible');
  });

  describe('Line item calculations', () => {
    it('adds an item and shows it in the table', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].description-input"]').should('exist');
    });

    it('calculates line total from quantity × unit price', () => {
      cy.get('[data-cy="add-item-btn"]').click();

      cy.get('[data-cy="items[0].quantity-input"]').clear().type('2');
      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('100');

      // Trigger blur to ensure form emits valueChanges
      cy.get('[data-cy="items[0].unitPrice-input"]').blur();

      cy.get('[data-cy="items[0].lineTotal-computed"]').should('contain', '200');
    });

    it('updates the order summary subtotal', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('2');
      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('100').blur();

      cy.contains('Subtotal').siblings().should('contain', '200');
    });

    it('calculates tax at 8% of taxable amount', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('1');
      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('100').blur();

      cy.contains('Tax (8%)').siblings().should('contain', '8.00');
    });

    it('shows the discount section when subtotal exceeds 1000', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('1');
      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('1100').blur();

      cy.contains('Loyalty Discount').should('be.visible');
    });

    it('removes an item and updates totals', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('2');
      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('50').blur();

      // Remove the item via the row's delete button
      cy.get('tr.group').first().trigger('mouseover');
      cy.get('tr.group').first().find('button[title="Remove item"]').click();

      cy.contains('No Items').should('be.visible');
    });
  });

  describe('Validation', () => {
    it('shows required error when customer name is cleared and blurred', () => {
      cy.get('[data-cy="customerName-input"]').clear().blur();
      cy.contains('Required').should('be.visible');
    });

    it('shows email error for invalid email', () => {
      cy.get('[data-cy="customerEmail-input"]').clear().type('notanemail').blur();
      cy.contains('Invalid email').should('be.visible');
    });
  });
});
