Feature: Growth Drivers Dashboard - Executive Summary

#  Executive Summary is already displayed when Growth Drivers Dashboard is loaded
  Scenario: Growth Drivers Dashboard - Executive Summary
    Given I execute authentication for Growth Engine "UAT"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I extract the Power BI KPI data to JSON with card titles
      | Card title          |
      | Sales (GiLC)        |
      | Revenue (GiLC)      |
      | Delivered CCI (YoY) |
      | GD Index            |
      | Chargeable FTE      |
      | Won CCI % (YoY)     |
    Then Pause the test execution