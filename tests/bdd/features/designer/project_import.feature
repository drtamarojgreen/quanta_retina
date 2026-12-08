Feature: Importing a project file is all or nothing
  Scenario: A valid file creates the whole project
    Given I am signed in as a workflow editor
    When I import a file with a researcher, a Quanta Porto agent, and a finish-before connection between them
    Then a project named "Imported plan" exists with 2 elements and 1 connection

  Scenario: A file with any invalid element imports nothing
    Given I am signed in as a workflow editor
    When I import a file whose third element has the date "2027-02-30"
    Then the import is rejected listing "Element 3 (typo): planned start “2027-02-30” is not a date (use YYYY-MM-DD)"
    And no project named "Imported plan" exists
    And no elements or connections were saved
