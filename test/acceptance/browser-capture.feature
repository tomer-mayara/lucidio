Feature: Browser capture in the Corp AI app

  The Corp AI app opens the AI product in its own browser. Below the page, the
  app reads each request and each response. For each prompt, it writes one
  record to a local event log. The page must operate as it does without the app.

  The scenarios without a tag run against a local test site. The test site
  sends requests in the same form as ChatGPT.

  The wip tag marks a scenario that is not implemented yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  The live tag marks a scenario that uses the real ChatGPT site and a test
  account. A person runs it by hand. CI does not run it.

  @wip
  Scenario: The app opens the AI product
    When the employee starts the Corp AI app
    Then the app shows the start page of the AI product
    And the event log shows that the capture started

  @wip
  Scenario: The app keeps the sign-in state after a restart
    Given the employee signed in to the AI product in the Corp AI app
    When the employee restarts the Corp AI app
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
  Scenario: An attached file is recorded by its name, size and fingerprint
    Given the employee attached the file "expenses.csv" of 2048 bytes
    When the employee sends the prompt "Check this file"
    Then the turn lists the attachment "expenses.csv" of 2048 bytes
    And the attachment has the SHA-256 of the file content
    And the event log does not contain the file content

  @wip
  Scenario: The capture does not change what the AI product receives
    When the employee sends the prompt "Hello" with the capture on
    And the employee sends the prompt "Hello" with the capture off
    Then the AI product received the same requests both times
    And the page found the same global names both times

  @wip
  Scenario: A request that the app cannot read is recorded as a gap
    Given the AI product changed the form of its conversation request
    When the employee sends the prompt "Hello"
    Then the AI product answers as usual
    And the event log has a capture gap for the conversation endpoint
    And the event log has no conversation turn

  @live
  Scenario: The capture operates on the real ChatGPT site
    Given a ChatGPT test account
    When the tester signs in to ChatGPT in the Corp AI app
    And the tester sends a prompt with an attached file
    Then the event log has a conversation turn with the prompt, the model, the attachment and the answer
    And sign-in, the prompt, the upload and the answer operate as they do in Chrome
