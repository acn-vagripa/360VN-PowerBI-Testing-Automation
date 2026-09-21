Feature: Power BI Automation

  Scenario: Power BI Automation Dashboard
    Given I open the Growth Engine URL
    Then I wait for the page to load
    Then I wait for the element with selector "[id='lightbox']" to be visible
    When the page title should contain "Sign in to your account"
    Then I type "T245413.331@accenture.com" into the "Email, phone, or Skype" field
    Then I click the "idSIButton9" button
    Then I type "VC+1b0HQl=94yxm,!h3i" into the "Password" field
    Then I click the "idSIButton9" button
    Then I wait for the page to load
    Then I wait for the dashboard report to finish loading
    Then I wait for 60 seconds
    Then I extract dashboard data to CSV
    Then I wait for 15 seconds

