Feature: The product bar in the Lucidio app

  The Lucidio app can offer more than one AI product. Then each window has a
  product bar with the name of each product. The employee selects a product
  in the bar or in the menu of the app. Each product keeps its page, its
  sign-in and its capture while another product shows. An app that offers
  only one product shows no product bar.

  The scenarios run against two local test sites: one acts as ChatGPT, and
  one acts as Claude. A development setting gives the products that the app
  offers. A packaged app offers only the released products.

  The wip tag marks a scenario that has no step code yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  @wip
  Scenario: A development build with only Claude opens Claude
    Given the Lucidio app offers only Claude
    When the employee starts the Lucidio app
    Then the app shows the start page of Claude

  @wip
  Scenario: The app shows a bar with each AI product
    Given the Lucidio app offers ChatGPT and Claude
    When the employee starts the Lucidio app
    Then the product bar shows "ChatGPT" and "Claude"
    And the app shows the start page of ChatGPT

  @wip
  Scenario: An app with one AI product shows no product bar
    Given the Lucidio app offers only ChatGPT
    When the employee starts the Lucidio app
    Then the app shows no product bar

  @wip
  Scenario: The employee selects another AI product
    Given the Lucidio app offers ChatGPT and Claude
    And the Lucidio app shows ChatGPT
    When the employee selects "Claude" in the product bar
    Then the app shows the start page of Claude

  @wip
  Scenario: The app does not load a product before the employee selects it
    Given the Lucidio app offers ChatGPT and Claude
    When the employee starts the Lucidio app
    Then Claude received no request

  @wip
  Scenario: A product keeps its page while the employee uses another product
    Given the Lucidio app offers ChatGPT and Claude
    And the employee typed the draft "Hello" in ChatGPT
    And the employee selected "Claude" in the product bar
    When the employee selects "ChatGPT" in the product bar
    Then ChatGPT still shows the draft "Hello"

  @wip
  Scenario: The sign-in of one product does not sign in the other
    Given the Lucidio app offers ChatGPT and Claude
    And the employee signed in to ChatGPT in the Lucidio app
    When the employee selects "Claude" in the product bar
    Then Claude shows that the employee is signed out

  @wip
  Scenario: An answer that comes while the employee uses another product is recorded
    Given the Lucidio app offers ChatGPT and Claude
    And the employee sent the prompt "Write a story" in ChatGPT
    And the employee selected "Claude" in the product bar
    When ChatGPT answers "Once upon a time."
    Then the event log has a response line with the product "chatgpt-webapp" and the complete text "Once upon a time."

  @wip
  Scenario: The app starts with the product that the employee used last
    Given the Lucidio app offers ChatGPT and Claude
    And the employee selected "Claude" in the product bar
    When the employee restarts the Lucidio app
    Then the Lucidio app shows Claude

  @wip
  Scenario: The employee selects an AI product in the menu
    Given the Lucidio app offers ChatGPT and Claude
    And the Lucidio app shows ChatGPT
    When the employee selects "Claude" in the menu of the app
    Then the app shows the start page of Claude
