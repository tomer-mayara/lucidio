@macos
Feature: The internal release to the owner's team

  A person of the owner's team installs the Lucidio app from the private
  release, with the team guide and with no MDM. The person writes the policy
  file of the team, with only the log sink, and uses a personal ChatGPT
  account. The records go to the team sink.

  The manual tag marks a scenario that a person does by hand with the guide,
  on a Mac with Apple silicon. The owner ran each scenario on the owner's Mac
  in work items 3 and 5 of the plan of this release.

  The wip tag marks a scenario that has no step code. CI does not run it.
  Remove the tag when you start to implement the scenario.

  @manual @wip
  Scenario: A person installs the app from a download in a browser
    Given a Mac with Apple silicon and no Lucidio app
    And the person downloaded the package of the release with a web browser
    And its SHA-256 is the same as in the owner's message
    When the person does the install steps of the team guide
    Then the app is in "/Applications/Lucidio.app"
    And the folder "/Library/Application Support/Lucidio" has the owner root and the mode 755
    And the person did not change a Gatekeeper setting of the Mac

  @manual @wip
  Scenario: A policy with only the log sink sends the records to the team sink
    Given the person installed the app
    And the policy file has only the log sink of the team and records.text true
    When the person opens the app the first time
    And signs in to a personal ChatGPT account
    And sends the prompt "Hello"
    Then the team sink gets the prompt line and the response line of the person's account email
    And the body of the prompt record has the text "Hello"
    And the folder event-log of the person has no line file 2 minutes later

  @manual @wip
  Scenario: A wrong key keeps the lines on the laptop
    Given the person installed the app
    And the policy file has a key that the team sink refuses
    When the person sends the prompt "Hello"
    Then the team sink gets no record of the person
    And the line files stay in the folder event-log
    When the person puts a policy file with the correct key
    Then the team sink gets the lines that the laptop kept

  @manual @wip
  Scenario: A new version keeps the sign-in and the policy
    Given version 1 of the app runs with the policy of the team
    And the person is signed in
    When the person installs version 2 with the steps of the team guide
    And allows Lucidio to use its keychain item
    Then the person is still signed in
    And the team sink gets records with the version 2

  @manual @wip
  Scenario: A person goes back to the earlier version
    Given version 2 of the app runs with the policy of the team
    And the person is signed in
    When the person installs version 1 with the steps of the team guide
    And allows Lucidio to use its keychain item if macOS asks
    Then the app in "/Applications/Lucidio.app" has the version 1
    And the person is still signed in
    And the team sink gets records with the version 1

  @manual @wip
  Scenario: The remove steps leave nothing of the app
    Given the person installed the app and the policy file
    When the person does the remove steps of the team guide
    Then the Mac has no Lucidio app, no package receipt of Lucidio and no policy folder
    And the Mac has no data folder of Lucidio and no keychain item of Lucidio
