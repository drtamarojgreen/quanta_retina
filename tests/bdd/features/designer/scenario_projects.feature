Feature: Planning projects that mix technical and logistical work
  Projects pair agentic components (LLM agents, vision models) with people and logistics
  (procurement, fit-out, civil works) and with materials (furniture, cameras, poles), and may
  be costed in several currencies and budgeted in one.

  Scenario: A customer support center where agents work alongside LLM agents
    Given the "customer-support-center" example project is imported
    Then it has 13 elements and 10 connections
    And it plans 7 people, 5 agentic components, and 1 annotation
    And its materials cost 84800 USD
    And people cost 216600 USD and agentic components 6300 USD
    And the estimate totals 307700 USD
    And 2 standard-cost components are unpriced until an administrator publishes their rates
    And people account for more than two thirds of the estimated cost
    And the only schedule conflict is "IT and telephony setup starts 2027-04-19 but must wait for Office fit-out to finish on 2027-05-14"

  Scenario: A government project to build a smart intersection with cameras and LLMs
    Given the "smart-intersection" example project is imported
    Then it has 13 elements and 11 connections
    And it plans 8 people, 4 agentic components, and 1 annotation
    And its materials cost 165300 USD
    And people cost 264000 USD and agentic components 3707.2 USD
    And the estimate totals 433007.2 USD
    And 2 standard-cost components are unpriced until an administrator publishes their rates
    And the plan has no schedule conflicts
    And every element is planned inside the project window
    And August 2027 is the most expensive month

  Scenario: Customer service hubs in three countries, budgeted in a fourth currency
    Given the "international-service-hubs" example project is imported
    Then it has 12 elements and 12 connections
    And its costs are kept apart by currency: 120,900 EUR, 15,960,000 JPY, 1,564,000 MXN and 83,400 USD
    And at its exchange rates the whole project costs 411616 USD, of which materials 106520 USD
    And every month of the schedule has a total in USD
    And the plan has no schedule conflicts
    When the project's currency changes to EUR
    Then 1 USD is worth 0.925925925926 EUR and 1 JPY 0.006203703704 EUR
    And the whole project costs about 381125.93 EUR
    When the project drops its exchange rate for MXN
    Then there is no total in EUR, and MXN needs an exchange rate

  Scenario: An example project reads in Spanish too
    Given my preferred language is Spanish
    And the "smart-intersection" example project is imported
    Then the vision model component is called "Modelo de visión"
