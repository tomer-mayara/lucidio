Feature: Capture of the Claude web app in the Lucidio app

  The Lucidio app records the Claude web app as it records ChatGPT. The event
  log has the same line types for the two AI products. Each line names its
  product: "claude-webapp" for the Claude web app. Until the packaged app
  offers Claude, only a development build can offer it.

  The scenarios run against a local test site that acts as Claude. Its page
  sends requests, and its server answers, in the same form as Claude.

  The manual tag marks a scenario that the owner does by hand, in step G1, G2
  or G3 of the plan of this work. In Claude, the owner uses the owner's
  account of Claude, with test prompts and test files only. "The sample list"
  is the list of step G1 in that plan.

  The wip tag marks a scenario that has no step code. CI does not run it.
  Remove the tag when you start to implement the scenario.

  Scenario: A streamed answer of Claude to a request that the app does not know is recorded as a gap
    Given the Lucidio app offers only Claude
    When the page of Claude sends a request that the app does not know
    And Claude answers the request with a stream
    Then the event log has a gap line with the reason "unknown-request" and the product "claude-webapp"

  Scenario: A streamed answer of a connector to the page of Claude is not recorded as a gap
    Given the Lucidio app offers only Claude
    When the page of Claude sends a request to a connector
    And Claude answers the request with a stream
    Then the event log has no gap line

  Scenario: A prompt in Claude is recorded
    Given the Lucidio app offers only Claude
    And the employee selected the model "claude-a" in Claude
    When the employee sends the prompt "Summarize the expense report" in Claude
    Then the event log has a prompt line with the product "claude-webapp"
    And the prompt line has the model "claude-a" and the text "Summarize the expense report"

  Scenario: A later prompt in a conversation of Claude has the model of the conversation
    Given the Lucidio app offers only Claude
    And the employee sent a prompt with the model "claude-a" in a new conversation of Claude
    When the employee sends the prompt "Now say it in French" in the same conversation
    Then the last prompt line has the model "claude-a"

  Scenario: A prompt after a change of the model in Claude has the new model
    Given the Lucidio app offers only Claude
    And the employee sent a prompt with the model "claude-a" in a new conversation of Claude
    When the employee selects the model "claude-b" in Claude
    And the employee sends the prompt "Now say it in French" in the same conversation
    Then the last prompt line has the model "claude-b"

  Scenario: A model rule for Claude applies to a prompt in Claude
    Given the Lucidio app offers only Claude
    And the policy permits only the model "claude-a" in Claude
    When the employee sends a prompt with the model "claude-b" in Claude
    Then the prompt line has the decision "would-block"

  Scenario: The capture does not change what Claude receives
    Given the Lucidio app offers only Claude
    When the employee sends the prompt "Hello" in Claude with the capture on
    And the employee sends the prompt "Hello" in Claude with the capture off
    Then Claude received the same requests both times, apart from IDs and times

  Scenario: The lines of Claude name the user
    Given the Lucidio app offers only Claude
    And the employee "alex@example.org" is signed in to Claude
    When the employee sends the prompt "Hello" in Claude
    Then the prompt line names the user "alex@example.org"

  Scenario: After a sign-out whose response the app cannot read, the next prompt names no user
    Given the Lucidio app offers only Claude
    And the employee "alex@example.org" is signed in to Claude
    And Claude fails the account request after the sign-out
    When the employee signs out of Claude
    Then the event log has a gap line with the reason "not-available"
    And the gap line is the only gap line, for the sign-out of Claude, and names the user "alex@example.org"
    And the gap line has the message "The browser did not give the response body."
    When the employee sends the prompt "Hello" in Claude
    Then the prompt line names the user "unknown"

  Scenario Outline: A failed request to Claude is recorded as an error line
    Given the Lucidio app offers only Claude
    When the employee sends a prompt in Claude, and Claude answers with <failure>
    Then the event log has an error line with the category "<category>"

    Examples:
      | failure             | category |
      | the status 401      | auth     |
      | a closed connection | network  |

  Scenario: A prompt request of Claude that the app cannot read is recorded as a gap
    Given the Lucidio app offers only Claude
    When the page of Claude sends a prompt request with no text
    Then the event log has a gap line with the reason "unreadable-request"
    And the event log has no prompt line

  Scenario: A file that goes to Claude is recorded
    Given the Lucidio app offers only Claude
    When the employee attaches the file "expenses.csv" of 2048 bytes in Claude
    Then the event log has a file-upload line with the name "expenses.csv" and the size 2048

  Scenario: The files of a prompt in Claude are recorded in an attachment line
    Given the Lucidio app offers only Claude
    And the employee attached the file "expenses.csv" in Claude
    When the employee sends the prompt "Compare these files" in Claude
    Then the event log has a prompt line and an attachment line with the file "expenses.csv"

  Scenario: The answer of Claude is recorded and linked to its prompt
    Given the Lucidio app offers only Claude
    When the employee sends the prompt "Summarize the expense report" in Claude
    And Claude answers "Expenses rose by 4 percent."
    Then the event log has a prompt line and a response line, in this order
    And both lines have the same thread ID
    And the response line has the complete text "Expenses rose by 4 percent."

  Scenario: A prompt in a conversation of Claude that the employee opens again has the model of the conversation
    Given the Lucidio app offers only Claude
    And Claude has a conversation with the model "claude-b"
    When the employee opens that conversation in Claude
    And the employee sends the prompt "Go on" in that conversation
    Then the last prompt line has the model "claude-b"

  Scenario: A prompt in Claude has the model of its own conversation
    Given the Lucidio app offers only Claude
    And the employee sent a prompt with the model "claude-a" in a new conversation of Claude
    And the employee sent a prompt with the model "claude-b" in a second new conversation of Claude
    When the employee goes back to the first conversation in Claude
    And the employee sends the prompt "Go on" in that conversation
    Then the last prompt line has the model "claude-a"

  Scenario: A stopped answer in Claude is recorded as not complete
    Given the Lucidio app offers only Claude
    And Claude started to answer the prompt "Write a long story"
    And Claude sent the first part "Once upon a time"
    When the employee stops the answer in Claude
    And Claude sends the last part ", there was a keeper." and ends the answer
    Then the event log has a prompt line, a response line and an error line, in this order
    And the three lines have the same thread ID
    And the response line has the text "Once upon a time, there was a keeper." and is not complete
    And the error line has the category "user-stopped"

  Scenario: A stop after the end of an answer of Claude is not an error
    Given the Lucidio app offers only Claude
    And Claude answered the prompt "Hello" with "Hi" and ended the answer
    When the page of Claude sends the stop request for that answer
    Then the event log has a prompt line and a complete response line, in this order
    And the event log has no error line

  Scenario: An answer of Claude that has not ended is recorded when the employee quits
    Given the Lucidio app offers only Claude
    And Claude started to answer the prompt "Write a long story"
    And Claude sent the first part "Once upon a time"
    When the employee quits the Lucidio app
    Then the event log has a prompt line and a response line, in this order
    And the response line has the text "Once upon a time" and is not complete
    And the event log has no gap line

  Scenario: An answer of Claude that the app cannot read is recorded as a gap
    Given the Lucidio app offers only Claude
    And Claude changed the form of its answer stream
    When the employee sends the prompt "Hello" in Claude
    Then the event log has a prompt line and a gap line with the reason "unreadable-response", in this order
    And both lines have the same thread ID
    And the event log has no response line

  # Ticket ER28. The test Claude sends one comment line of 4 MiB and one character, so the event is cheap to make.
  Scenario: An event with no end and a long WebSocket text frame have a limit of memory: in Claude, an event of the answer stream that is larger than 4 MiB ends the answer with its text so far and one gap
    Given the Lucidio app offers only Claude
    And Claude started to answer the prompt "Write a long story"
    And Claude sent the first part "Once upon a time"
    When Claude sends an event of the answer stream that is larger than 4 MiB
    Then the event log has a prompt line, a response line and a gap line with the reason "unreadable-response", in this order
    And the three lines have the same thread ID
    And the response line has the text "Once upon a time" and is not complete
    And the gap line has the message "An event of the answer stream is larger than 4 MiB."
    And the event log has only one gap line

  Scenario: A tool call and the tool response in Claude are recorded as separate lines
    Given the Lucidio app offers only Claude
    When the employee sends a prompt in Claude that makes Claude search the web for "weather in Paris"
    And the search finds the page "Weather in Paris" at "https://example.com/paris"
    And Claude answers "It is cloudy in Paris."
    Then the event log has a prompt line, a tool-call line, a tool-response line and a response line, in this order
    And the four lines have the same thread ID
    And the tool-call line names the tool "search_web"
    And the tool-call line has the input "weather in Paris"
    And the tool-response line names the tool "search_web"
    And the tool-response line has the output "Weather in Paris — https://example.com/paris"
    And the response line has the complete text "It is cloudy in Paris."

  Scenario: The thinking that the page of Claude shows is recorded
    Given the Lucidio app offers only Claude
    When the employee sends the prompt "Compare the two files" in Claude
    And Claude shows its thinking "I compare the two files." and then answers "They are the same."
    Then the event log has a prompt line, a thinking line and a response line, in this order
    And the three lines have the same thread ID
    And the thinking line has the kind "thought" and the text "I compare the two files."

  Scenario: Each part of the thinking of Claude starts on a new line of the thinking line
    Given the Lucidio app offers only Claude
    When the employee sends the prompt "Compare the two files" in Claude
    And Claude shows its thinking in the parts "Reading the first file." and "Reading the second file.", and then answers "They are the same."
    Then the event log has a prompt line, a thinking line and a response line, in this order
    And the text of the thinking line is the first part, one new line, and the second part

  Scenario: A file that the page of Claude sends inside a prompt is recorded
    Given the Lucidio app offers only Claude
    And the employee attached the file "expenses.csv" in Claude
    And the employee attached the file "notes.md" of 300 bytes in Claude, which the page keeps for the prompt
    When the employee sends the prompt "Compare these files" in Claude
    Then the event log has a file-upload line of the file "notes.md" with the size 300, the media type "text/markdown" and no file ID
    And the event log has an attachment line with the files "expenses.csv" and "notes.md", in this order
    And the file-upload line of the file "notes.md" comes right after the attachment line, with the time of the prompt line
    And no line of the event log has the text of the file "notes.md"

  @wip
  Scenario: The output of a command of Claude is in its tool-response line, and not in the response line
    Given the Lucidio app offers only Claude
    When the employee sends a prompt in Claude that makes Claude run the command "wc -w note.md"
    And the command gives the output "12 note.md"
    And Claude answers "Your note has 12 words."
    Then the event log has a prompt line, a tool-call line, a tool-response line and a response line, in this order
    And the tool-call line has the input "wc -w note.md"
    And the tool-response line has the output "12 note.md"
    And the response line has the complete text "Your note has 12 words."

  Scenario: A text that the employee pastes into a prompt of Claude is in the prompt line
    Given the Lucidio app offers only Claude
    And the employee pasted the text "The report has four parts: α, β, γ and δ." into the prompt box of Claude, which the page keeps as a file with no name
    When the employee sends the prompt "How many words has this text?" in Claude
    Then the text of the prompt line is the typed text, one new line, and the pasted text
    And the event log has no file-upload line and no attachment line

  @wip
  Scenario: A stream of Claude that lists the messages of a conversation gives no gap line
    Given the Lucidio app offers only Claude
    And Claude has a conversation with the model "claude-b"
    When the employee opens that conversation in Claude
    And the employee sends the prompt "One more" in that conversation
    And Claude answers "Here is one more."
    Then the event log has no gap line
    And the last prompt line has the model "claude-b"
    And the response line has the complete text "Here is one more."

  @wip
  Scenario: A prompt after a load of the page of Claude at a conversation has the model of the conversation
    Given the Lucidio app offers only Claude
    And Claude has a conversation with the model "claude-b"
    When the employee loads the page of Claude at that conversation
    And the employee sends the prompt "Go on" in that conversation
    Then the event log has no gap line
    And the last prompt line has the model "claude-b"

  @manual @wip
  Scenario: The owner signs in to Claude in the Lucidio app with Google
    Given the owner started a development build with the address of Claude, with the capture off
    When the owner signs in to the test account of Claude with Google
    And the owner restarts the app
    Then Claude shows that the owner is signed in

  @manual @wip
  Scenario: The owner signs in to Claude with the link in an email
    Given the owner started a development build with the address of Claude, with the capture off
    When the owner asks Claude for the sign-in email
    And the owner opens the link in the default browser, and types the code in the app
    Then Claude shows that the owner is signed in

  @manual @wip
  Scenario: The owner records a traffic sample of Claude
    Given the owner is signed in to the owner's account of Claude
    And the owner started a development build that offers only Claude, with the traffic recorder on
    When the owner does each step of the sample list of G1c
    Then the traffic file has the requests of each step
    And the traffic file has the text of each prompt and of each answer
    And the traffic file has the tree of each compressed message of an answer stream
    And the traffic file has a body only for the paths that Claude lists
    And the traffic file has no cookie, no email address and no known form of a token

  @manual @wip
  Scenario: The owner signs in to Claude with Google in a sign-in window
    Given the owner started a development build that offers ChatGPT and Claude
    And Claude shows that the owner is signed out
    When the owner presses "Continue with Google" in Claude
    And the owner signs in to the owner's account in the window that opens
    Then the window closes
    And Claude shows that the owner is signed in

  @manual @wip
  Scenario: The sign-in to Claude stays after a restart
    Given the owner signed in to Claude with Google in a sign-in window
    When the owner restarts the app
    Then Claude shows that the owner is signed in

  @manual @wip
  Scenario: The log sink gets the lines of the two AI products
    Given the owner is signed in to ChatGPT in one window and to Claude in a second window
    When the owner does each step of the sample list in Claude
    And the owner sends the prompt "Hello" in ChatGPT
    Then the log sink gets the lines of each step, with the product "claude-webapp"
    And the log sink gets a prompt line and a response line with the product "chatgpt-webapp"

  @manual @wip
  Scenario: A long answer is recorded while the owner uses the other AI product
    Given the owner sent a prompt for a long answer in ChatGPT
    When the owner selects Claude in the same window before the answer ends, and waits
    Then the log sink gets the response line of ChatGPT with the complete text

  @manual @wip
  Scenario: Two windows with the same AI product record a prompt one time
    Given two windows show ChatGPT
    When the owner sends the prompt "Hello" in the second window
    Then the log sink gets one prompt line with the text "Hello"

  @macos @manual @wip
  Scenario: The installed app offers the two AI products
    Given the owner installed the package of the release on the owner's Mac
    When the owner sends the prompt "Hello" in ChatGPT and in Claude
    Then the log sink gets a prompt line for each AI product, with format version 2
