// The structural restrictions recorded in tests/sdd/sorrel_checkins.md (PR-1, PR-2, AR-1,
// AR-2), verified in the static demo. Each check first proves its gesture really happened
// (a positive control), so a zero result means something.
const CONNECTIONS = "#svg-layer > path[id^='conn-']";
const PREVIEWS = '#svg-layer > path:not([id])';

function startConnectionFrom(nodeId) {
  cy.get(`#${nodeId} .connection-port.output`).trigger('mousedown', { button: 0, buttons: 1 });
  cy.get('#canvas').trigger('mousemove', { clientX: 900, clientY: 700, buttons: 1 });
}

describe('Structural restrictions in the demo', () => {
  beforeEach(() => {
    cy.visit('docs/index.html');
    cy.get(CONNECTIONS).should('have.length', 17);
  });

  it('PR-1: connecting the same pair twice adds one connection named conn-<from>-<to>', () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      startConnectionFrom('node-reactome');
      cy.get('#node-sparql .connection-port.input').trigger('mouseup', { button: 0 });
    }
    cy.get(CONNECTIONS).should('have.length', 18);
    cy.get('#conn-node-reactome-node-sparql').should('have.length', 1);
    cy.get(CONNECTIONS).then($paths => {
      const ids = [...$paths].map(path => path.id);
      expect(new Set(ids).size, 'connection ids are unique').to.equal(ids.length);
    });
  });

  it('PR-2: releasing a connection drag on empty canvas leaves no preview path', () => {
    startConnectionFrom('node-reactome');
    cy.get(PREVIEWS).should('have.length', 1); // positive control: the drag started
    cy.get('#canvas').trigger('mouseup', { clientX: 900, clientY: 700, button: 0 });
    cy.get(PREVIEWS).should('have.length', 0);
    cy.get(CONNECTIONS).should('have.length', 17);
  });

  it('AR-1: a connection drag released outside the canvas ends it', () => {
    startConnectionFrom('node-reactome');
    cy.get(PREVIEWS).should('have.length', 1);
    cy.get('header h1').trigger('mouseup', { button: 0 });
    cy.get(PREVIEWS).should('have.length', 0);
    cy.get('#canvas').should($canvas => expect($canvas[0].style.cursor).not.to.equal('crosshair'));
    cy.get('#canvas').trigger('mousemove', { clientX: 950, clientY: 720 });
    cy.get(PREVIEWS).should('have.length', 0);
  });

  it('AR-2: wheel and pan movement never write to localStorage', () => {
    cy.window().then(win => cy.spy(win.Storage.prototype, 'setItem').as('setItem'));
    cy.get('#world').invoke('attr', 'style').then(before => {
      for (let i = 0; i < 10; i += 1) cy.get('#canvas').trigger('wheel', { deltaY: -120, clientX: 800, clientY: 600 });
      cy.get('#world').invoke('attr', 'style').should('not.equal', before); // positive control: it zoomed
    });
    cy.get('@setItem').should('not.have.been.called');

    cy.get('#world').invoke('attr', 'style').then(before => {
      cy.get('#canvas').trigger('mousedown', { button: 0, buttons: 1, clientX: 1100, clientY: 700 });
      for (let step = 1; step <= 10; step += 1) cy.get('#canvas').trigger('mousemove', { buttons: 1, clientX: 1100 - step * 8, clientY: 700 - step * 5 });
      cy.get('#world').invoke('attr', 'style').should('not.equal', before); // positive control: it panned
      cy.get('@setItem').should('not.have.been.called');
      cy.get('#canvas').trigger('mouseup', { button: 0 });
    });
  });
});
