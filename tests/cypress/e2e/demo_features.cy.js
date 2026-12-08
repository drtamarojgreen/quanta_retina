// The demo previews the project designer in app/ with sample data.
describe('Project designer features in the demo', () => {
  beforeEach(() => cy.visit('docs/index.html'));

  it('says it is a static demo and lists what the full app adds', () => {
    cy.get('.demo-features').should('contain', 'Static demo with sample data')
      .and('contain', 'agentic, human & material resources').and('contain', 'finish-first / concurrent dependencies');
  });

  it('offers the full catalog, including people, with standard and editable cost badges', () => {
    cy.get('.palette-node').should('have.length', 47);
    cy.get('.palette-node[data-node-type=quanta_porto] .demo-badge').should('have.text', 'Standard');
    cy.get('.palette-node[data-node-type=clinical_advisor] .demo-badge').should('have.text', 'Editable');
    cy.get('.palette-node[data-node-type=text_box] .demo-badge').should('not.exist');
  });

  it('shows a person charged a fixed fee for the project', () => {
    cy.get('#node-clinical').should('have.class', 'kind-human').click();
    cy.get('#properties-content').should('contain', 'Human · Editable cost')
      .and('contain', '4,500 USD per project · Fixed fee for the project → 4,500 USD');
  });

  it('shows an element\'s materials with unit costs, quantities, and descriptions', () => {
    cy.get('#node-mlpipeline .demo-badge.materials').should('have.text', '📦 2');
    cy.get('#node-mlpipeline').click();
    cy.get('.demo-materials li').first().should('contain', 'EEG headset').and('contain', '4 × 350 USD = 1,400 USD').and('contain', 'Research-grade, 32 channels');
    cy.get('#properties-content').should('contain', 'Total 2,400 USD');
  });

  it('flags a finish-first connection whose successor starts too early, and lets the timing change', () => {
    cy.get('#text-conn-review-verify').should('contain', '⚠').and('contain', 'finish → start');
    cy.get('#conn-review-verify').click({ force: true });
    cy.get('#prop-edge-timing').should('have.value', 'finish_to_start');
    cy.get('.demo-warning').should('contain', 'Verification starts Mar 1 but must wait for Human Review to finish on Mar 12');
    cy.get('#prop-edge-timing').select('concurrent');
    cy.get('#text-conn-review-verify').should('not.contain', '⚠').and('not.contain', 'finish → start');
  });

  it('shows the plan timeline with costs split into agentic, human, and materials', () => {
    cy.get('#timeline-btn').click();
    cy.get('#canvas').should('have.class', 'hidden');
    cy.get('.demo-legend li').should('have.length', 3).last().should('contain', 'Materials');
    cy.get('.demo-bar.conflict').should('have.length', 2);
    cy.get('.demo-dependencies li.conflict').should('contain', 'Human Review → Verification');
    cy.get('.demo-cost-table tbody tr').first().find('td').eq(2).should('have.text', '898.29 USD');
    cy.get('#timeline-btn').click();
    cy.get('#canvas').should('not.have.class', 'hidden');
  });
});

describe('Importing an app export into the demo', () => {
  it('reads upper-case dependency kinds from the app', () => {
    cy.visit('docs/index.html', { onBeforeLoad(win) {
      win.localStorage.setItem('quantagraph_workflow_v2', JSON.stringify({
        nodes: [{ id: 'node-humanreview', type: 'human_reviewer', left: '100px', top: '100px', title: 'Human Review' },
                { id: 'node-verification', type: 'quanta_porto', left: '400px', top: '100px', title: 'Verification' }],
        connections: [{ id: 'conn-review-verify', from: 'node-humanreview', to: 'node-verification', type: 'orange_flow', dependency: 'FINISH_TO_START' }]
      }));
    } });
    cy.get('#text-conn-review-verify').should('contain', 'finish → start').and('contain', '⚠');
  });
});
