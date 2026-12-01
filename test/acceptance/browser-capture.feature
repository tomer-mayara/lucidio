Feature: Browser capture in the Lucidio app

  The Lucidio app opens the AI product in its own browser. From the network
  traffic, outside the page's code, the app reads each request and each
  response. It writes records to a local event log. The page must operate as
  it does without the app.

  The scenarios run against a local test site. The test site acts as ChatGPT,
  and sends requests in the same form as ChatGPT.

  The wip tag marks a scenario that is not implemented yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  @wip
  Scenario: The app opens the AI product
    When the employee starts the Lucidio app
    Then the app shows the start page of the AI product

  @wip
  Scenario: The app keeps the sign-in state after a restart
    Given the employee signed in to the AI product in the Lucidio app
    When the employee restarts the Lucidio app
    Then the AI product shows that the employee is signed in

  @wip
  Scenario: A prompt is recorded with the model and the answer
    Given the employee selected the model "model-a"
    When the employee sends the prompt "Summarize the expense report"
    And the AI product answers "Expenses rose by 4 percent."
    Then the event log has one conversation turn
    And the turn has the model "model-a"
    And the turn has the prompt "Summarize the expense report"
    And the turn has the complete answer "Expenses rose by 4 percent."

  @wip
  Scenario: A stopped answer is recorded as not complete
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the employee stops the answer
    Then the event log has one conversation turn
    And the turn has the answer "Once upon a time"
    And the turn says that the answer stopped

  @wip
  Scenario: An attached file is recorded when it is uploaded
    When the employee attaches the file "expenses.csv" of 2048 bytes
    Then the event log has one file upload for "expenses.csv" of 2048 bytes
    And the upload has the SHA-256 of the file content
    And the event log does not contain the file content
    And the event log has no conversation turn

  @wip
  Scenario: A prompt lists the files that it uses
    Given the employee attached the file "expenses.csv"
    When the employee sends the prompt "Check this file"
    Then the event log has one conversation turn
    And the turn lists "expenses.csv" with the file ID of its upload

  @wip
  Scenario: The capture does not change what the AI product receives
    When the employee sends the prompt "Hello" with the capture on
    And the employee sends the prompt "Hello" with the capture off
    Then the AI product received the same requests both times

  @wip
  Scenario Outline: A request that the app cannot read is recorded as a gap
    Given the AI product <change>
    When the employee sends the prompt "Hello"
    Then the AI product answers as usual
    And the event log has an unreadable-request gap for that request
    And the event log has no conversation turn

    Examples:
      | change                                          |
      | changed the form of its conversation request    |
      | moved its conversation request to a new address |

  @wip
  Scenario: The capture starts again after the page crashes
    Given the employee uses the AI product in the Lucidio app
    When the page crashes
    Then the event log has a capture-stopped gap
    And the app shows the AI product again
    And a prompt that the employee sends after the crash is recorded
