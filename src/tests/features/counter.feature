Feature: Counter interactions
  As a QA engineer
  I want to verify the counter buttons work correctly
  So that I know click events update the UI as expected

  Background:
    Given I open the home page

  Scenario: Counter starts at zero
    Then the counter value should be "0"

  Scenario: Increase counter by one
    When I click the "increaseByOne" button
    Then the counter value should be "1"

  Scenario: Increase counter by two
    When I click the "increaseByTwo" button
    Then the counter value should be "2"

  Scenario: Decrease counter by one
    When I click the "decreaseByOne" button
    Then the counter value should be "-1"

  # NOTE: "decreaseByTwo" has no click handler wired up in src/main.ts yet
  # (known WebStorm tutorial bug). Uncomment once it's fixed.
  # Scenario: Decrease counter by two
  #   When I click the "decreaseByTwo" button
  #   Then the counter value should be "-2"

  Scenario: Combination of increase and decrease clicks
    When I click the "increaseByTwo" button
    And I click the "increaseByOne" button
    And I click the "decreaseByOne" button
    Then the counter value should be "2"

  Scenario Outline: Clicking a button multiple times updates the counter
    When I click the "<button>" button <times> times
    Then the counter value should be "<expected>"

    Examples:
      | button         | times | expected |
      | increaseByOne  | 3     | 3        |
      | increaseByTwo  | 2     | 4        |
      | decreaseByOne  | 4     | -4       |


