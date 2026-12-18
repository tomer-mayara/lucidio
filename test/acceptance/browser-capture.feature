Feature: Browser capture in the Lucidio app

  The Lucidio app opens the AI product in its own browser. It reads the
  network traffic, outside the page's code. It writes one line to a local
  event log for each event: a prompt, an attachment, a response, a tool call,
  a tool response, a file upload, an error or a gap. The page must operate as
  it does without the app.

  The scenarios run against a local test site that acts as ChatGPT. Its page
  sends requests, and its server answers, in the same form as ChatGPT.

  "In this order" means: sorted by time, and then by seq.

  The wip tag marks a scenario that is not implemented yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  Scenario: The app opens the AI product
    When the employee starts the Lucidio app
    Then the app shows the start page of the AI product

  Scenario: The app keeps the sign-in state after a restart
    Given the employee signed in to the AI product in the Lucidio app
    When the employee restarts the Lucidio app
    Then the AI product shows that the employee is signed in

  Scenario Outline: A prompt and its answer are recorded as two linked lines
    Given the employee "alex@example.com" is signed in to the AI product
    And the employee selected the model "model-a"
    And the AI product sends its answers <how>
    When the employee sends the prompt "Summarize the expense report"
    And the AI product answers "Expenses rose by 4 percent."
    Then the event log has a prompt line and a response line, in this order
    And both lines have the same thread ID
    And both lines name the user "alex@example.com"
    And the prompt line has the model "model-a" and the text "Summarize the expense report"
    And the response line has the complete text "Expenses rose by 4 percent."
    And the event log has no attachment line

    Examples:
      | how                                   |
      | in the conversation stream            |
      | through a WebSocket, after a hand-off |

  Scenario: A line names the web app of ChatGPT and format version 2
    Given the employee "alex@example.com" is signed in to the AI product
    When the employee sends the prompt "Hello"
    Then the prompt line has the product "chatgpt-webapp" and the format version 2

  Scenario Outline: A stopped answer is recorded with a user-stopped error
    Given the AI product sends its answers <how>
    And the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the employee stops the answer
    Then the event log has a prompt line, a response line and an error line, in this order
    And the three lines have the same thread ID
    And the response line has the text "Once upon a time" and is not complete
    And the error line has the category "user-stopped"

    Examples:
      | how                                   |
      | in the conversation stream            |
      | through a WebSocket, after a hand-off |

  Scenario: A stop after the end of the answer is not an error
    Given the AI product answered the prompt "Hello" with "Hi" and finished the answer
    When the page sends the stop request for that answer
    Then the event log has a prompt line and a complete response line, in this order
    And the event log has no error line

  Scenario Outline: A tool call and the tool response are recorded as separate lines
    Given the AI product sends its answers <how>
    And the employee sent the prompt "What is the weather in Paris?" with web search on
    When the AI product calls the tool "web.run"
    And the tool responds "Paris: cloudy, 7 degrees" with a citation of "turn0search1"
    And the AI product thinks, and then answers "It is cloudy in Paris." with a citation of "turn0search1"
    Then the event log has a prompt line, a tool-call line, a tool-response line and a response line, in this order
    And the four lines have the same thread ID
    And the tool-call line names the tool "web.run"
    And the tool-response line has the output "Paris: cloudy, 7 degrees [cite: turn0search1]"
    And the response line has the complete text "It is cloudy in Paris. [cite: turn0search1]"
    And the event log has only one response line

    Examples:
      | how                                   |
      | in the conversation stream            |
      | through a WebSocket, after a hand-off |

  # Ticket ER23, the ChatGPT reader writes only the summaries that the page shows: the hidden thought gives no line and
  # uses no seq.
  Scenario Outline: The scratch pad of an answer is recorded
    Given the AI product sends its answers <how>
    And the employee sent the prompt "Write a 600-word story about a lighthouse keeper"
    When the AI product shows the note "I'll use the writing skill to draft the story."
    And the AI product shows the finished thought "Planned and selected a lighthouse mystery premise"
    And the AI product sends the thought "Compared two endings", and a later patch hides it
    And the AI product answers "Once upon a time", and shows the recap "Worked for 27s"
    Then the event log has a prompt line, three thinking lines and a response line, in this order
    And the thinking lines have the kinds note, thought and recap, with the texts "I'll use the writing skill to draft the story.", "Planned and selected a lighthouse mystery premise" and "Worked for 27s"
    And the seqs of these lines follow with no hole
    And the five lines have the same thread ID

    Examples:
      | how                                   |
      | in the conversation stream            |
      | through a WebSocket, after a hand-off |

  Scenario: A subagent and its final response are recorded and linked to the turn that started it
    Given the employee sent the prompt "Write a 600-word story about a lighthouse keeper"
    When the AI product starts the subagent "/root/story_review"
    And the subagent ends with the final response "The story is clear and complete."
    And the AI product answers "Here is your story."
    Then the event log has a tool-call line for the start of the subagent and a tool-response line for its end, before the response line of the turn
    And both lines name the subagent "/root/story_review", its thread and the thread of the turn
    And the thread of the subagent has a gap line with the reason "not-available"
    And the thread of the subagent has a response line with the text "The story is clear and complete."
    And both lines in the thread of the subagent are linked to the thread of the turn
    And no line has the sign-in token of the page

  Scenario: A subagent whose final response the app cannot get is recorded with an error line
    Given the AI product refuses each request for the work of a subagent
    And the employee sent the prompt "Write a 600-word story about a lighthouse keeper"
    When the AI product starts the subagent "/root/story_review"
    And the subagent ends with the final response "The story is clear and complete."
    And the AI product answers "Here is your story."
    Then the thread of the subagent has an error line with the category "auth", linked to the thread of the turn
    And the thread of the subagent has no response line
    And no line has the sign-in token of the page

  Scenario Outline: An attached file is recorded when it is uploaded
    Given the AI product uploads files <flow>
    When the employee attaches the file "expenses.csv" of 2048 bytes
    Then the event log has one file-upload line with the name "expenses.csv", the size 2048 and the media type "text/csv"
    And the file-upload line has the file ID that the AI product gave to the file
    And no line has the content of the file
    And no line has the upload address of the file or its signed query
    And the event log has no prompt line

    Examples:
      | flow                  |
      | with a reservation    |
      | with a create request |

  Scenario: The files of a prompt are recorded in an attachment line
    Given the employee attached the files "expenses.csv" and "budget, final.xlsx"
    When the employee sends the prompt "Compare these files"
    Then the event log has a prompt line and an attachment line, in this order
    And the two lines have the same thread ID and message ID
    And the attachment line lists "expenses.csv" and "budget, final.xlsx", in this order
    And each file in the attachment line has the file ID of its file-upload line

  Scenario Outline: A failed request is recorded as an error line
    Given the employee is in a conversation
    And the AI product <failure>
    When the employee sends the prompt "Hello"
    Then the event log has a prompt line and an error line, in this order
    And the error line has the category "<category>"
    And the error line has <cause>
    And the error line names the request of the prompt
    And both lines have the thread ID of the conversation
    And the event log has no response line

    Examples:
      | failure                                             | category | cause                    |
      | refuses the request because the sign-in has expired | auth     | the HTTP status 401      |
      | drops the connection                                | network  | the browser's error text |

  # Ticket T34, with the owner's rules of 18 December 2026. The samples of T33 show the traffic of a resume:
  # see "An answer after a broken stream" in test/fixtures/chatgpt/README.md. T34 removes the tag @wip.
  @wip
  Scenario: In ChatGPT, an answer that goes on at the resume address after a broken stream is recorded in one complete response line
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the stream of the answer breaks, and the page gets the rest " there was a sprint." at the resume address
    Then the event log has a prompt line and a complete response line, in this order
    And the response line has the complete text "Once upon a time there was a sprint."
    And the event log has no error line and no gap line

  @wip
  Scenario: In ChatGPT, an answer whose tries of the resume all fail keeps its text so far and gets one error line
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the stream of the answer breaks, and each try of the resume fails
    And the employee quits the Lucidio app
    Then the event log has a prompt line, a response line and an error line, in this order
    And the response line has the text "Once upon a time" and is not complete
    And the error line has the category "network"
    And the event log has only one error line and no gap line

  Scenario: The capture does not change what the AI product receives
    When the employee sends the prompt "Hello" with the capture on
    And the employee sends the prompt "Hello" with the capture off
    Then the AI product received the same requests and WebSocket frames both times, apart from IDs and times
    And the app wrote no event log with the capture off
    And the app attached no debugger with the capture off

  Scenario Outline: A request that the app cannot read is recorded as a gap
    Given the AI product <change>
    When the employee sends the prompt "Hello"
    Then the AI product answers as usual
    And the event log has a gap line with the reason "<reason>" and a message
    And the message does not contain "Hello"
    And the event log has no prompt line
    And the event log has no response line

    Examples:
      | change                                          | reason             |
      | changed the form of its conversation request    | unreadable-request |
      | moved its conversation request to a new address | unknown-request    |

  Scenario Outline: An answer that the app cannot read is recorded as a gap
    Given the AI product sends its answers <how>
    And the AI product changed the form of its answer stream
    When the employee sends the prompt "Hello"
    Then the AI product answers as usual
    And the event log has a prompt line and a gap line with the reason "unreadable-response", in this order
    And both lines have the same thread ID
    And the message does not contain "Hello"
    And the event log has no response line

    Examples:
      | how                                   |
      | in the conversation stream            |
      | through a WebSocket, after a hand-off |

  # Ticket ER28. The test site sends one comment line of 4 MiB and one character, so the event is cheap to make.
  Scenario: An event with no end and a long WebSocket text frame have a limit of memory: in ChatGPT, an event of the answer stream that is larger than 4 MiB ends the answer with its text so far and one gap
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the AI product sends an event of the answer stream that is larger than 4 MiB
    Then the event log has a prompt line, a response line and a gap line with the reason "unreadable-response", in this order
    And the three lines have the same thread ID
    And the response line has the text "Once upon a time" and is not complete
    And the gap line has the message "An event of the answer stream is larger than 4 MiB."
    And the event log has only one gap line

  Scenario: The capture starts again after the page crashes
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the page crashes
    Then the event log has a prompt line, a response line and a gap line with the reason "capture-stopped", in this order
    And the response line has the text "Once upon a time" and is not complete
    And the app shows the AI product again
    And a prompt that the employee sends after the crash is recorded

  Scenario: The capture starts again after the debugger detaches, and reads the answers on the open WebSocket
    Given the AI product sends its answers through a WebSocket, after a hand-off
    And the page of the AI product opened its WebSocket
    When the debugger of the page detaches
    Then the event log has a gap line with the reason "capture-stopped" and a message
    And the capture starts again
    And a prompt that the employee sends after the detach is recorded
    And the AI product sent that answer on the WebSocket that the page opened before the detach

  Scenario Outline: An answer that has not ended is recorded when the employee quits
    Given the AI product sends its answers <how>
    And the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the employee quits the Lucidio app
    Then the event log has a prompt line and a response line, in this order
    And the response line has the text "Once upon a time" and is not complete
    And the event log has no gap line

    Examples:
      | how                                   |
      | in the conversation stream            |
      | through a WebSocket, after a hand-off |

  # Ticket ER11. The page of the test site does not subscribe to the topic again after a reload. It is not known if
  # ChatGPT does: a live check of the owner tells. The scenario waits more than 60 seconds.
  Scenario: A reload during a ChatGPT answer on the WebSocket gives the response line
    Given the AI product sends its answers through a WebSocket, after a hand-off
    And the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the employee reloads the page
    And the page does not subscribe to the topic of the answer again in 60 seconds
    And the employee sends the prompt "Write a short poem"
    Then the event log has a prompt line, a response line and a prompt line, in this order
    And the response line has the text "Once upon a time" and is not complete
    And the seqs of these lines follow with no hole
    And the event log has no gap line
    And the event log has no error line

  Scenario: The test build records the traffic with no token and no ID
    Given the test build of the app records the traffic
    And the employee "alex@example.com" is signed in to the AI product
    And the AI product sends its answers through a WebSocket, after a hand-off
    And the employee attached the file "expenses.csv" of 2048 bytes
    When the employee sends the prompt "Hello"
    And the AI product answers "Hi there."
    And the employee quits the Lucidio app
    Then the traffic file has the conversation request with the prompt "Hello"
    And the traffic file has the answer stream and the frames of the answer
    And the traffic file has the upload to the storage host, with no body
    And the traffic file has the request for the sign-in session, with no body
    And no line of the traffic file has a token, the email, a UUID, a header or the signed query of the upload
    And the app wrote no event log
