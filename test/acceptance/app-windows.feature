Feature: More than one window in the Lucidio app

  The employee can open more than one window, to use more than one AI product
  at the same time. Each window has its own title menu and its own pages.
  Two windows can show the same product, and then they use one sign-in. A
  closed window stops only the capture of its own pages. The app quits when
  the last window closes.

  The scenarios run against two local test sites: one acts as ChatGPT, and
  one acts as Claude. A development setting gives the products that the app
  offers.

  The wip tag marks a scenario that has no step code yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  Background:
    Given the Lucidio app offers ChatGPT and Claude

  Scenario: One window changes the default without changing its neighbor
    Given the first window shows ChatGPT and the second shows Claude
    And both menus are unpinned and Claude was selected last
    And the employee pinned the menu in the first window
    When the employee opens a new window
    Then the new window shows Claude with shortcuts pinned
    And the second window still shows Claude without shortcuts

  Scenario: Selecting a web product in an unpinned window preserves the pinned default
    Given two windows show ChatGPT
    And the employee pinned the menu in the first window
    And the employee selected "Claude" under Web in the title menu of the second window
    When the employee opens a new window
    Then the new window shows Claude with shortcuts pinned
    And the second window still shows Claude without shortcuts

  Scenario: Unpinning changes the default for future windows only
    Given the Lucidio app shows ChatGPT
    And the employee pinned the menu in the first window
    And the employee opened a new window
    And the employee selected "Claude" under Web in the title menu of the second window
    And the second window shows Claude with shortcuts pinned
    And the employee unpinned the menu in the first window
    When the employee opens a new window
    Then the new window shows Claude without shortcuts
    And the second window still shows Claude with shortcuts pinned

  Scenario: The View menu opens the picker in the correct window
    Given two windows show ChatGPT
    And the second window was opened last
    When the employee chooses "Switch Agent…" in the View menu
    Then the picker opens in the second window only
    And ChatGPT is marked under Web

  Scenario: Two windows show two AI products at the same time
    Given the Lucidio app shows ChatGPT
    And the employee opened a new window
    When the employee selects "Claude" under Web in the title menu of the new window
    Then one window shows ChatGPT and the other window shows Claude

  Scenario: A new window uses the sign-in of its AI product
    Given the employee signed in to ChatGPT in the Lucidio app
    When the employee opens a new window
    Then ChatGPT in the new window shows that the employee is signed in

  Scenario: A prompt in one of two windows is recorded one time
    Given two windows show ChatGPT
    When the employee sends the prompt "Hello" in the second window
    Then the event log has one prompt line with the text "Hello"

  Scenario: An answer that has not ended is recorded when the employee closes its window
    Given two windows show ChatGPT
    And ChatGPT started to answer the prompt "Write a long story" in the first window
    And ChatGPT sent the first part "Once upon a time" in the first window
    When the employee closes the first window
    Then the response line has the text "Once upon a time" and is not complete
    And the event log has no gap line

  Scenario: The app records the other windows after the employee closes a window
    Given two windows show ChatGPT
    And the employee closed the first window
    When the employee sends the prompt "Hello" in the second window
    Then the event log has one prompt line with the text "Hello"

  Scenario: Restart with choices from two different windows
    Given the first window shows ChatGPT and the second shows Claude
    And both menus are unpinned and Claude was selected last
    And the employee pinned the menu in the first window
    When the employee restarts the Lucidio app
    Then the Lucidio app shows Claude with the shortcuts pinned

  Scenario: New windows still inherit choices when saving fails
    Given the Lucidio app shows ChatGPT
    And the app cannot save preferences
    And the employee selected "Claude" under Web in the title menu
    And the app reported a preference save failure without private details
    And the employee pinned the title menu
    When the employee opens a new window
    Then both windows show Claude with shortcuts pinned
    And the app reported a preference save failure without private details
