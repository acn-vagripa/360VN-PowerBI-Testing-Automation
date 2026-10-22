Feature: Growth Engine Dashboard

  @uat
  Scenario: Power BI Automation Dashboard - UAT
    Given I execute authentication for Growth Engine "UAT"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 20 seconds
    Then I click date filter button "QTD"
    Then I wait for 10 seconds
    Then I extract dashboard data via DOM to CSV
    Then I wait for 5 seconds

  # NOTE: uses the same URL as UAT for now - real Prod URL not yet available
  @prod
  Scenario: Power BI Automation Dashboard - Prod
    Given I execute authentication for Growth Engine "Prod"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 20 seconds
    Then I extract dashboard data via DOM to CSV
    Then I wait for 5 seconds

  @ocr
  Scenario: OCR fallback
    Given I execute authentication for Growth Engine "UAT"
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 20 seconds
    Then I extract dashboard data via OCR to CSV
    Then I wait for 5 seconds



