Feature: Browser capture in the Lucidio app

  The Lucidio app opens the AI product in its own browser. From the network
  traffic, outside the page's code, the app reads each request and each
  response. It writes one line to a local event log for each prompt,
  attachment, response, tool call, tool response, file upload, error and gap.
  Each line names the employee in charge, has a time with milliseconds, and has
  the thread ID when the app knows it. The page must operate as it does without
  the app.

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
  Scenario: A prompt and its answer are recorded as two linked lines
    Given the employee "alex@example.com" is signed in to the AI product
    And the employee selected the model "model-a"
    When the employee sends the prompt "Summarize the expense report"
    And the AI product answers "Expenses rose by 4 percent."
    Then the event log has a prompt line and then a response line
    And both lines have the same thread ID
    And both lines name the employee "alex@example.com"
    And the response line has a later time than the prompt line
    And the prompt line has the model "model-a" and the text "Summarize the expense report"
    And the response line has the complete text "Expenses rose by 4 percent."
    And the event log has no attachment line

  @wip
  Scenario: A stopped answer is recorded with a user-stopped error
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the employee stops the answer
    Then the event log has a prompt line, a response line and an error line, in this order
    And the three lines have the same thread ID
    And the response line has the text "Once upon a time" and is not complete
    And the error line has the category "user-stopped"

  @wip
  Scenario: A stop after the end of the answer is not an error
    Given the AI product answered the prompt "Hello" with "Hi" and finished the answer
    When the page sends the stop request for that answer
    Then the event log has a prompt line and then a complete response line
    And the event log has no error line

  @wip
  Scenario: A tool call and the tool response are recorded as separate lines
    Given the employee sent the prompt "What is the weather in Paris?" with web search on
    When the AI product calls the tool "web.run"
    And the tool responds "Paris: cloudy, 7 degrees"
    And the AI product thinks, and then answers "It is cloudy in Paris."
    Then the event log has a prompt line, a tool-call line, a tool-response line and a response line, in this order
    And the four lines have the same thread ID
    And the tool-call line names the tool "web.run"
    And the tool-response line has the output "Paris: cloudy, 7 degrees"
    And the event log has only one response line

  @wip
  Scenario: An attached file is recorded when it is uploaded
    Given the employee is in a conversation
    When the employee attaches the file "expenses.csv" of 2048 bytes
    Then the event log has one file-upload line for "expenses.csv" of 2048 bytes
    And the file-upload line has the thread ID of the conversation
    And the file-upload line has the SHA-256 of the file content
    And the event log does not contain the file content
    And the event log has no prompt line

  @wip
  Scenario: The files of a prompt are recorded in an attachment line
    Given the employee attached the files "expenses.csv" and "budget, final.xlsx"
    When the employee sends the prompt "Compare these files"
    Then the event log has a prompt line and an attachment line
    And the two lines have the same thread ID, time and message ID
    And the attachment line lists "expenses.csv" and "budget, final.xlsx", in this order
    And each file in the attachment line has the file ID of its file-upload line

  @wip
  Scenario Outline: A failed request is recorded as an error line
    Given the employee is in a conversation
    And the AI product <failure>
    When the employee sends the prompt "Hello"
    Then the event log has a prompt line and then an error line
    And the error line has the category "<category>"
    And both lines have the same thread ID

    Examples:
      | failure                                             | category |
      | refuses the request because the sign-in has expired | auth     |
      | drops the connection                                | network  |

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
    And the event log has a gap line with the reason "<reason>" for that request
    And the message of the gap line starts with "<message start>"
    And the message of the gap line does not contain "Hello"
    And the event log has no prompt line

    Examples:
      | change                                          | reason             | message start        |
      | changed the form of its conversation request    | unreadable-request | Cannot read request: |
      | moved its conversation request to a new address | unknown-request    | Unknown request:     |

  @wip
  Scenario: An answer that the app cannot read is recorded as a gap
    Given the AI product changed the form of its answer stream
    When the employee sends the prompt "Hello"
    Then the AI product answers as usual
    And the event log has a prompt line and then a gap line with the reason "unreadable-response"
    And the message of the gap line starts with "Cannot read response:"
    And the event log has no response line

  @wip
  Scenario: The capture starts again after the page crashes
    Given the employee uses the AI product in the Lucidio app
    When the page crashes
    Then the event log has a gap line with the reason "capture-stopped"
    And the app shows the AI product again
    And a prompt that the employee sends after the crash is recorded
