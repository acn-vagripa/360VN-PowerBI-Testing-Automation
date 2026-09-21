Feature: Playground form inputs
  As a QA engineer
  I want to verify the different input types and events work correctly
  So that the form behaves as expected

  Background:
    Given I open the home page

  Scenario: Fill text, email and password fields
    When I type "master" into the "username" field
    And I type "master@example.com" into the "email" field
    And I type "SuperSecret123" into the "password" field
    Then the "username" field should have value "master"
    And the "email" field should have value "master@example.com"
    And the "password" field should have value "SuperSecret123"

  Scenario: Set a number field
    When I type "30" into the "age" field
    Then the "age" field should have value "30"

  Scenario: Set a date field
    When I type "2026-09-15" into the "birthday" field
    Then the "birthday" field should have value "2026-09-15"

  Scenario: Adjust the range slider
    When I set the "volume" range to "75"
    Then the "volume" field should have value "75"

  Scenario: Pick a favorite color
    When I set the "favorite-color" color to "#00ff00"
    Then the "favorite-color" field should have value "#00ff00"

  Scenario: Select a radio button
    When I check the "subscribe-yes" checkbox
    Then the "subscribe-yes" checkbox should be checked

  Scenario: Toggle the terms checkbox
    When I check the "accept-terms" checkbox
    Then I wait for 5 seconds
    Then the "accept-terms" checkbox should be checked
    When I uncheck the "accept-terms" checkbox
    Then I wait for 5 seconds
    Then the "accept-terms" checkbox should not be checked

  Scenario: Choose a country from the dropdown
    When I select "vn" from the "country" dropdown
    Then the "country" field should have value "vn"

  Scenario: Write a bio in the textarea
    When I type "Automation enthusiast" into the "bio" field
    Then the "bio" field should have value "Automation enthusiast"

  Scenario: Hover over the submit button
    When I hover over the "submit-form" button

  Scenario: Submit the form and see the result
    When I type "master" into the "username" field
    And I click the "submit-form" button
    Then the form result should contain "Submitted! Username: master"

  Scenario: Reset the form clears the result
    When I type "master" into the "username" field
    And I click the "submit-form" button
    And I click the "reset-form" button
    Then the "username" field should have value ""

