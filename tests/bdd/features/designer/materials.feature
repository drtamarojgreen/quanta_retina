Feature: Material resources on project elements
  Scenario: Materials are costed as unit cost times quantity and added to the plan
    Given a project planned from 2027-01-01 to 2027-02-28
    And an ML pipeline at 10 USD per use from 2027-01-22 to 2027-02-21
    When the ML pipeline needs 4 "EEG headset" materials at 350 USD each, described as "Research-grade, 32 channels"
    Then the material is stored with its title, description, unit cost, and quantity
    And the project estimate is 1410 USD, of which 1400 USD is materials
    And January shows 451.612903 USD of material cost

  Scenario: Annotations cannot carry materials
    Given a project planned from 2027-01-01 to 2027-02-28
    And a text box on the canvas
    When I try to add a material to the text box
    Then the material is rejected with "Annotations cannot carry materials"
