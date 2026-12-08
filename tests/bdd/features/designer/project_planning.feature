Feature: Planning agentic and human resources over a project period
  Scenario: A human resource's editable hourly cost is spread across the months it is planned
    Given a project planned from 2027-01-01 to 2027-03-31
    And a researcher at 95.50 USD per hour for 40 hours from 2027-01-25 to 2027-02-07
    When I view the monthly cost schedule
    Then January shows 1910 USD of human cost
    And February shows 1910 USD of human cost
    And March shows no cost

  Scenario: Agentic and human costs are reported separately in each period
    Given a project planned from 2027-01-01 to 2027-01-31
    And a researcher at 10 USD per hour for 1 hours from 2027-01-05 to 2027-01-05
    And an ML pipeline at 3 USD per use from 2027-01-06 to 2027-01-06
    When I view the monthly cost schedule
    Then January shows 10 USD of human cost
    And January shows 3 USD of agentic cost

  Scenario: Annotations are never costed
    Given a project planned from 2027-01-01 to 2027-01-31
    And a text box on the canvas
    When I view the workflow estimate
    Then the estimate reports zero priced and zero unpriced elements
