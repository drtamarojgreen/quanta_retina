Feature: Graph Loading
  As a user, I want to load different graph versions to see different visualizations.

  Background:
    Given the graph renderer is initialized

  Scenario: Loading the simple 4-node graph with detailed checks
    When I load graph version 0
    Then the graph should have 4 nodes
    And the graph should have 3 edges
    And node with id 0 should have label "Initial Thought"
    And an edge should exist between node 0 and node 1

  Scenario: Loading the intermediate 8-node graph
    When I load graph version 1
    Then the graph should have 8 nodes
    And the graph should have 9 edges

  Scenario: Loading the complex 16-node graph
    When I load graph version 2
    Then the graph should have 16 nodes
    And the graph should have 24 edges

  Scenario Outline: Every graph version is structurally sound
    When I load graph version <version>
    Then every edge should connect two existing nodes
    And node ids should be unique
    And no edge should connect a node to itself

    Examples:
      | version |
      | 0       |
      | 1       |
      | 2       |
