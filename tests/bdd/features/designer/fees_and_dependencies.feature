Feature: Human costs and dependencies between project elements
  Scenario: A person can be charged a fixed fee for the whole project
    Given a project planned from 2027-01-01 to 2027-03-31
    And a researcher charged 4500 USD per project for 40 hours of planned effort
    When I estimate the researcher
    Then the researcher costs 4500 USD regardless of the hours

  Scenario: People are charged only by the hour or by the project
    Given a project planned from 2027-01-01 to 2027-03-31
    When I try to charge a researcher 0.01 USD per token
    Then the cost is rejected with "People are charged per hour or per project"

  Scenario: A finish-before dependency flags a successor that starts too early
    Given a project planned from 2027-01-01 to 2027-03-31
    And "Design" is planned from 2027-01-04 to 2027-01-15
    And "Build" is planned from 2027-01-15 to 2027-01-29
    When "Design" must finish before "Build" starts
    Then the connection reports "Build starts 2027-01-15 but must wait for Design to finish on 2027-01-15"
    When "Build" is replanned from 2027-01-18 to 2027-01-29
    Then the connection reports no conflict

  Scenario: Concurrent elements are expected to overlap
    Given a project planned from 2027-01-01 to 2027-03-31
    And "Design" is planned from 2027-01-04 to 2027-01-15
    And "Build" is planned from 2027-02-01 to 2027-02-12
    When "Design" runs concurrently with "Build"
    Then the connection reports "Design and Build are concurrent but their planned dates do not overlap"

  Scenario: A circular finish-before chain is refused
    Given a project planned from 2027-01-01 to 2027-03-31
    And "Design", "Build" and "Review" are in the project
    And "Design" must finish before "Build" starts
    And "Build" must finish before "Review" starts
    When I try to make "Review" finish before "Design" starts
    Then the connection is rejected as a circular finish-before chain

  Scenario: A project fee is billed in shares and never beyond the whole fee
    Given a project planned from 2027-01-01 to 2027-03-31
    And a researcher charged 4500 USD per project for 40 hours of planned effort
    When half of the researcher's fee is billed twice
    Then 4500 USD has been billed for the researcher
    And billing another share of the researcher's fee is refused
