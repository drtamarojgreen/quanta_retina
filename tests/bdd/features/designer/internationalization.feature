Feature: The designer speaks the user's language
  Scenario: A Spanish-speaking planner sees Spanish messages
    Given my preferred language is Spanish
    When I save a project whose planned end comes before its start
    Then I am told "Fin previsto debe ser igual o posterior al inicio previsto"

  Scenario: Component names are localized, with English as the fallback
    Given my preferred language is Spanish
    Then the researcher component is called "Investigador"
    And a component without a Spanish name keeps its English name

  Scenario: An unsupported language falls back to English
    Given my preferred language is French
    When I save a project whose planned end comes before its start
    Then I am told "Planned end must be on or after the planned start"
