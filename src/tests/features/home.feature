Feature: WS playground home page
  As a QA engineer
  I want to verify the sample application loads
  So that I know the automation setup works end to end

  Scenario: Home page loads with the expected title
    Given I open the home page
    Then the page title should contain "WS playground"

