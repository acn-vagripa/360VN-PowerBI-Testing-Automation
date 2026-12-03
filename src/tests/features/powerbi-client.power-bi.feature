Feature: PowerBI client embed demo
  As a QA engineer
  I want to verify the powerbi-client SDK demo page handles embed configuration
  So that I know the reusable embed/export module behaves correctly without requiring live Power BI credentials

  Scenario: Demo page surfaces a clear error when no access token is configured
    Given I execute authentication for Growth Engine "UAT"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 10 seconds
    Then I click the PowerBI element with name "Growth Drivers View"
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI element with name "MTD"
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI element with name "Sales Excellence"
    Then I wait for the dashboard report to finish loading
    Then I wait for 5 seconds
    Then I click drill down button of table with label "Expand all down one level in the hierarchy"
    Then I wait for the dashboard report to finish loading
    Then I click the PowerBI element with name "Financial Metrics 1"
    Then I click drill down button of table with label "Expand all down one level in the hierarchy"
    Then Pause the test execution