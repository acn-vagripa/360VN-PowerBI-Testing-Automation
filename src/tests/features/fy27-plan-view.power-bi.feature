Feature: FY27 Plan View | Growth Drivers Dashboard

  Scenario: FY27 Plan View
    Given I execute authentication for Growth Engine "UAT"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 5 seconds
    Then I click the PowerBI element with name "FY27 Plan View"
    Then I wait for the dashboard report to finish loading
    Then I wait for 5 seconds
    Then I open the dropdown filter "Market/Market Unit/Country"
    Then I wait for 2 seconds
    Then I expand the dropdown item "Americas"
    Then I wait for 2 seconds
    Then I select the dropdown item "Canada"
    Then I wait for 2 seconds
    Then I extract the Power BI matrix data to JSON
    Then Pause the test execution