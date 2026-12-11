Feature: More than one window in the Lucidio app

  The employee can open more than one window, to use more than one AI product
  at the same time. Each window has its own product bar and its own pages.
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

  @wip
  Scenario: Two windows show two AI products at the same time
    Given the Lucidio app shows ChatGPT
    And the employee opened a new window
    When the employee selects "Claude" in the product bar of the new window
    Then one window shows ChatGPT and the other window shows Claude

  @wip
  Scenario: A new window uses the sign-in of its AI product
    Given the employee signed in to ChatGPT in the Lucidio app
    When the employee opens a new window
    Then ChatGPT in the new window shows that the employee is signed in

  @wip
  Scenario: A prompt in one of two windows is recorded one time
    Given two windows show ChatGPT
    When the employee sends the prompt "Hello" in the second window
    Then the event log has one prompt line with the text "Hello"

  @wip
  Scenario: An answer that has not ended is recorded when the employee closes its window
    Given two windows show ChatGPT
    And ChatGPT started to answer the prompt "Write a long story" in the first window
    And ChatGPT sent the first part "Once upon a time" in the first window
    When the employee closes the first window
    Then the response line has the text "Once upon a time" and is not complete
    And the event log has no gap line

  @wip
  Scenario: The app records the other windows after the employee closes a window
    Given two windows show ChatGPT
    And the employee closed the first window
    When the employee sends the prompt "Hello" in the second window
    Then the event log has one prompt line with the text "Hello"
