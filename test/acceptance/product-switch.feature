Feature: Switch web agents from the window title

  With more than one web product, each window has a title menu. An employee
  can also select a product in the application menu. Each product keeps its
  page, sign-in and capture while another product shows. A window with one
  product has no switcher.

  The scenarios run against two local test sites: one acts as ChatGPT, and
  one acts as Claude. A development build offers both by default. A product
  list can override that choice. A packaged app offers only released products.

  The wip tag marks a scenario that has no step code yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  Scenario: A development build with only Claude opens Claude
    Given the Lucidio app offers only Claude
    When the employee starts the Lucidio app
    Then the app shows the start page of Claude

  Scenario: See available agents without leaving the conversation
    Given the development app uses its default web products
    And the Lucidio app shows ChatGPT
    When the employee opens the title menu
    Then Web lists "ChatGPT" and "Claude" with a check beside "ChatGPT"
    And the ChatGPT page stays in place
    And Claude received no request

  Scenario: Pin shortcuts without moving the draft
    Given the Lucidio app offers ChatGPT and Claude
    And the employee typed the draft "Hello" in ChatGPT
    When the employee pins the title menu
    Then the picker closes and the title row shows ChatGPT and Claude shortcuts
    And the ChatGPT page keeps its size, position and draft
    And Claude received no request

  Scenario: Unpin shortcuts without moving the draft
    Given the Lucidio app offers ChatGPT and Claude
    And the employee typed the draft "Hello" in ChatGPT
    And the employee pinned the title menu
    When the employee unpins the menu from the title row
    Then the compact ChatGPT title returns without shortcuts
    And the ChatGPT page keeps its size, position and draft
    And Claude received no request

  Scenario: Switch directly from the pinned row
    Given the employee is using ChatGPT with Claude Web in the pinned row
    When the employee selects the Claude Web shortcut
    Then Claude opens in the same window without showing the picker
    And the shortcuts stay in place

  Scenario: An app with one AI product shows no switcher
    Given the Lucidio app offers only ChatGPT
    When the employee starts the Lucidio app
    Then the app shows no title menu

  Scenario: Choose Claude from the window title
    Given the Lucidio app offers ChatGPT and Claude
    And the Lucidio app shows ChatGPT
    When the employee selects "Claude" under Web in the title menu
    Then the app shows the start page of Claude
    And the title shows Claude Web with the picker closed
    And the page starts directly below the title row

  Scenario: The app does not load a product before the employee selects it
    Given the Lucidio app offers ChatGPT and Claude
    When the employee starts the Lucidio app
    Then Claude received no request

  Scenario: A product keeps its page while the employee uses another product
    Given the Lucidio app offers ChatGPT and Claude
    And the employee typed the draft "Hello" in ChatGPT
    And the employee selected "Claude" under Web in the title menu
    When the employee selects "ChatGPT" under Web in the title menu
    Then ChatGPT still shows the draft "Hello"

  Scenario: The sign-in of one product does not sign in the other
    Given the Lucidio app offers ChatGPT and Claude
    And the employee signed in to ChatGPT in the Lucidio app
    When the employee selects "Claude" under Web in the title menu
    Then Claude shows that the employee is signed out

  Scenario: An answer that comes while the employee uses another product is recorded
    Given the Lucidio app offers ChatGPT and Claude
    And the employee sent the prompt "Write a story" in ChatGPT
    And the employee selected "Claude" under Web in the title menu
    When ChatGPT answers "Once upon a time."
    Then the event log has a response line with the product "chatgpt-webapp" and the complete text "Once upon a time."

  Scenario: The app starts with the product that the employee used last
    Given the Lucidio app offers ChatGPT and Claude
    And the employee selected "Claude" under Web in the title menu
    When the employee restarts the Lucidio app
    Then the Lucidio app shows Claude

  Scenario: Restart with the last web product and pin choice
    Given the Lucidio app offers ChatGPT and Claude
    And the employee pinned the title menu in ChatGPT
    And the employee selected the Claude Web shortcut
    When the employee restarts the Lucidio app
    Then the Lucidio app shows Claude with the shortcuts pinned

  Scenario: The employee selects an AI product in the menu
    Given the Lucidio app offers ChatGPT and Claude
    And the Lucidio app shows ChatGPT
    When the employee selects "Claude" in the menu of the app
    Then the app shows the start page of Claude

  Scenario: Restart after unpinning the menu
    Given the Lucidio app offers ChatGPT and Claude
    And the employee pinned the title menu in ChatGPT
    And the employee selected the Claude Web shortcut
    And the employee unpinned the menu from the title row
    When the employee restarts the Lucidio app
    Then the compact Claude title returns without shortcuts
