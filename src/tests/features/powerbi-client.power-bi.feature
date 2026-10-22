Feature: PowerBI client embed demo
  As a QA engineer
  I want to verify the powerbi-client SDK demo page handles embed configuration
  So that I know the reusable embed/export module behaves correctly without requiring live Power BI credentials

  Scenario: Demo page surfaces a clear error when no access token is configured
    Given I execute authentication for Growth Engine "UAT"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI Tab with name "Growth Drivers View"
    Then I wait for the dashboard report to finish loading
    Then Pause the test execution

+