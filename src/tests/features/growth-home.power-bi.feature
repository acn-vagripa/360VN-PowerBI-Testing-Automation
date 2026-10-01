Feature: Growth Engine Dashboard

  #  - DOM text fallback (no export permission)
  Scenario: Power BI Automation Dashboard - UAT
    Given I open the Growth Engine URL for "UAT"
    Then I wait for the page to load
    Then I wait for the element with selector "[id='lightbox']" to be visible
    When the page title should contain "Sign in to your account"
    Then I type "T245413.331@accenture.com" into the "Email, phone, or Skype" field
    Then I click the "idSIButton9" button
    Then I type "G(mR2dYXagvv$Y)Pd6jV" into the "Password" field
    Then I click the "idSIButton9" button
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 30 seconds
    Then I extract dashboard data via DOM to CSV
    Then I wait for 5 seconds

  # NOTE: uses the same URL as UAT for now - real Prod URL not yet available
  Scenario: Power BI Automation Dashboard - Prod
    Given I open the Growth Engine URL for "Prod"
    Then I wait for the page to load
    Then I wait for the element with selector "[id='lightbox']" to be visible
    When the page title should contain "Sign in to your account"
    Then I type "T245413.331@accenture.com" into the "Email, phone, or Skype" field
    Then I click the "idSIButton9" button
    Then I type "G(mR2dYXagvv$Y)Pd6jV" into the "Password" field
    Then I click the "idSIButton9" button
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 30 seconds
    Then I extract dashboard data via DOM to CSV
    Then I wait for 5 seconds



