Feature: Workflow resource management
  Scenario: A Quanta node receives an administrator-managed standard rate
    Given an administrator published quanta_porto at 0.025 USD per token
    And I am signed in as a workflow editor
    When I add quanta_porto with an estimate of 800 tokens
    Then the node shows a standard rate of 0.025 USD per token
    And its estimated cost is 20 USD
    And the rate is read only

  Scenario: Existing nodes keep their pinned standard rate
    Given a workflow node uses standard rate version 1
    When an administrator publishes standard rate version 2
    Then the node still uses version 1
    When I explicitly refresh the node rate
    Then the node uses version 2

  Scenario: Missing rates remain visible in the estimate
    Given a workflow node has no configured rate
    When I view the workflow estimate
    Then the node says "Rate not configured"
    And the estimate reports one unpriced node

  Scenario: A custom node estimates a partial hour
    Given reactome_layer has a custom rate of 12 USD per hour
    When I estimate 1800 seconds
    Then the node estimated cost is 6 USD

  Scenario: The static documentation demo is independent
    Given the demo's compiled scripts in docs/js
    Then none of them call the Rails backend or the frontend server
    When I open docs/index.html as a local file
    Then the demonstration designer displays its palette and canvas
