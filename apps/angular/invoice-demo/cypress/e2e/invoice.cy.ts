/**
 * Invoice Demo: E2E Tests
 *
 * Runs against a live dev server at http://localhost:4200. All selectors use [data-cy] attributes
 * for resilience to style/class changes.
 */
describe('Invoice Demo', () => {
  beforeEach(() => {
    cy.visit('/');
  });

  it('should load the invoice page', () => {
    cy.contains('h1', 'Invoice').should('be.visible');
    cy.contains('Complete the form').should('be.visible');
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

      cy.contains('span.text-dim', /^Tax$/).siblings().should('contain', '8.00');
    });

    it('hides the discount section when subtotal is <= 1000 and shows it when subtotal exceeds 1000', () => {
      cy.contains('Discount (').should('not.exist');

      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('1');
      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('500').blur();
      cy.contains('Discount (').should('not.exist');

      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('1100').blur();
      cy.contains('Discount (').should('be.visible');
      cy.contains('-0.00').should('not.exist');

      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('800').blur();
      cy.contains('Discount (').should('not.exist');
    });

    it('removes an item and updates totals', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('2');
      cy.get('[data-cy="items[0].unitPrice-input"]').clear().type('50').blur();

      // Remove the item via the row's delete button
      cy.get('tbody tr').first().find('button[title="Remove"]').click();

      cy.contains('No items added yet').should('be.visible');
    });
  });

  describe('Validation', () => {
    it('shows required error when customer name is cleared and blurred', () => {
      cy.get('[data-cy="customerName-input"]').clear().blur();
      cy.contains('Customer name is required').should('be.visible');
    });

    it('shows email error for invalid email', () => {
      cy.get('[data-cy="customerEmail-input"]').clear().type('notanemail').blur();
      cy.contains('Invalid email address').should('be.visible');
    });

    it('enforces strict value > 0 validation on line item quantity', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('0').blur();
      cy.contains('Quantity must be greater than 0').should('be.visible');

      cy.get('[data-cy="items[0].quantity-input"]').clear().type('2').blur();
      cy.contains('Quantity must be greater than 0').should('not.exist');
    });
  });

  describe('History and sparse-index row identity', () => {
    it('restores removed row 0 on undo and reapplies sparse removal on redo', () => {
      cy.get('[data-cy="add-item-btn"]').click();
      cy.get('[data-cy="add-item-btn"]').click();

      cy.get('[data-cy="items[0].description-input"]').clear().type('Design').blur();
      cy.get('[data-cy="items[0].quantity-input"]').clear().type('3').blur();
      cy.get('[data-cy="items[1].description-input"]').clear().type('Engineering').blur();
      cy.get('[data-cy="items[1].quantity-input"]').clear().type('7').blur();

      // Remove row 0 while row 1 stays intact at sparse index 1
      cy.get('eav-collection tbody tr').first().find('button[title="Remove"]').click();
      cy.get('eav-collection tbody tr').should('have.length', 1);
      cy.get('[data-cy="items[1].description-input"]').should('have.value', 'Engineering');
      cy.get('[data-cy="items[1].quantity-input"]').should('have.value', '7');

      // Undo restores both rows and their exact field values
      cy.get('[data-cy="undo-btn"]').should('not.be.disabled').click();
      cy.get('eav-collection tbody tr').should('have.length', 2);
      cy.get('[data-cy="items[0].description-input"]').should('have.value', 'Design');
      cy.get('[data-cy="items[0].quantity-input"]').should('have.value', '3');
      cy.get('[data-cy="items[1].description-input"]').should('have.value', 'Engineering');
      cy.get('[data-cy="items[1].quantity-input"]').should('have.value', '7');

      // Redo leaves only the surviving sparse row with its intact values
      cy.get('[data-cy="redo-btn"]').should('not.be.disabled').click();
      cy.get('eav-collection tbody tr').should('have.length', 1);
      cy.get('[data-cy="items[1].description-input"]').should('have.value', 'Engineering');
      cy.get('[data-cy="items[1].quantity-input"]').should('have.value', '7');
    });
  });
});
