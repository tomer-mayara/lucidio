Feature: Capture of the Claude web app in the Lucidio app

  The Lucidio app records the Claude web app as it records ChatGPT. The event
  log has the same line types for the two AI products. Each line names its
  product: "claude-webapp" for the Claude web app. Until the packaged app
  offers Claude, only a development build can offer it.

  The scenarios run against a local test site that acts as Claude. Its page
  sends requests, and its server answers, in the same form as Claude.

  The manual tag marks a scenario that the owner does by hand, in step G1, G2
  or G3 of the plan of this work. In Claude, the owner uses the test account
  of Claude, with test prompts and test files only. "The sample list" is the
  list of step G1 in that plan.

  The wip tag marks a scenario that has no step code. CI does not run it.
  Remove the tag when you start to implement the scenario.

  Scenario: A streamed answer of Claude to a request that the app does not know is recorded as a gap
    Given the Lucidio app offers only Claude
    When the page of Claude sends a request that the app does not know
    And Claude answers the request with a stream
    Then the event log has a gap line with the reason "unknown-request" and the product "claude-webapp"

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
    Given the owner is signed in to a new test account of Claude, with no connector and no connected device
    And the owner started a development build that offers only Claude, with the traffic recorder on
    When the owner does each step of the sample list
    Then the traffic file has the requests of each step
    And the traffic file has the text of each prompt and of each answer
    And the traffic file has the tree of each compressed message of an answer stream
    And the traffic file has a body only for the paths that Claude lists
    And the traffic file has no token, no cookie, and no name or email of a real person

  @manual @wip
  Scenario: The owner signs in to Claude with Google in a sign-in window
    Given the owner started a development build that offers ChatGPT and Claude
    And Claude shows that the owner is signed out
    When the owner presses "Continue with Google" in Claude
    And the owner signs in to the test account in the window that opens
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
