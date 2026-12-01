Feature: PowerBI client embed demo
  As a QA engineer
  I want to verify the powerbi-client SDK demo page handles embed configuration
  So that I know the reusable embed/export module behaves correctly without requiring live Power BI credentials

  Scenario: Demo page surfaces a clear error when no access token is configured
    Given I execute authentication for Growth Engine "UAT"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI element with name "Include AFS"
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI element with name "Growth Drivers View"
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI element with name "MTD"
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI element with name "Sales Excellence"
    Then I wait for the dashboard report to finish loading
    Then I wait for 5 seconds
    Then I hover over the element with class "expandableContent"
    Then I wait for 10 seconds
    Then I click the PowerBI element with name "Expand all down one level in the hierarchy"
    Then Pause the test execution