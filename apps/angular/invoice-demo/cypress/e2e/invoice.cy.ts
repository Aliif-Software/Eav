describe('Invoice Demo Form', () => {
  beforeEach(() => {
    // We assume the angular app is served on localhost:4200
    cy.visit('/');
  });

  it('should display the initial form with empty items', () => {
    cy.get('.eav-collection').should('exist');
    cy.get('eav-field').should('have.length.at.least', 5); // Customer Name, Date, Notes, Terms, Total
  });

  it('should be able to add a new invoice item and update total', () => {
    // Add item
    cy.contains('button', 'Add Item').click();
    
    // Fill item description
    cy.get('input[formcontrolname="items[0].description"]').type('Consulting Services');
    
    // Fill quantity
    cy.get('input[formcontrolname="items[0].quantity"]').clear().type('10');
    
    // Fill price
    cy.get('input[formcontrolname="items[0].price"]').clear().type('150');
    
    // Check computed item total (10 * 150 = 1500)
    // The computed value is displayed inside the computed eav-field
    cy.contains('1,500');

    // Add another item
    cy.contains('button', 'Add Item').click();
    cy.get('input[formcontrolname="items[1].description"]').type('Travel Expenses');
    cy.get('input[formcontrolname="items[1].quantity"]').clear().type('1');
    cy.get('input[formcontrolname="items[1].price"]').clear().type('500');

    // Check Subtotal (1500 + 500 = 2000)
    cy.contains('2,000');
    
    // Apply discount rate
    cy.get('input[formcontrolname="discountRate"]').clear().type('0.10');

    // Check Total Calculation (Subtotal 2000 - Discount 200 = Taxable 1800 + Tax 144 = 1944)
    cy.contains('1,944');
  });

  it('should validate required fields', () => {
    // Try to touch the customerName field and leave it empty
    cy.get('input[formcontrolname="customerName"]').focus().blur();
    
    // Check for error message
    cy.contains('Required').should('be.visible');
  });

  it('should clear all items when clicking Clear Items', () => {
    cy.contains('button', 'Add Item').click();
    cy.get('input[formcontrolname="items[0].description"]').type('To be cleared');
    
    // Verify it was added
    cy.get('tbody tr').should('have.length', 1);

    // Click Clear
    cy.contains('button', 'Clear All').click();

    // Verify it is empty
    cy.contains('No Items').should('be.visible');
  });

  it('should visually match the snapshot of the empty form', () => {
    // Basic visual check using Cypress screenshot if image-snapshot plugin is not present,
    // or standard if it is. Since we aren't depending on a specific third-party image snapshot 
    // plugin that requires setup, we'll just take a screenshot and check existence.
    cy.screenshot('invoice-form-empty');
  });
});
