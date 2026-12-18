@macos
Feature: The Lucidio app for macOS

  IT installs the Lucidio package on the laptops with MDM. In pilot mode,
  the person installs it with admin rights. The package puts the app in
  /Applications and makes the folder of the policy file. To go back, IT
  installs the previous version.

  These scenarios run only on a Mac. The macos-app tag marks a scenario
  that "bun run test:macos" runs. It starts the packaged app from a
  temporary folder, and the app stops before it opens a data folder. The
  manual tag marks a scenario that installs the package with sudo, as MDM
  does. The owner does it by hand on the owner's Mac, with ChatGPT and a
  test receiver that acts as the company's OTEL.

  The wip tag marks a scenario that has no code yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  @manual @wip
  Scenario: The installer puts the app and the policy folder in place
    Given a Mac with no Lucidio app
    When IT installs the Lucidio package
    Then the app is in "/Applications/Lucidio.app"
    And only root can change the files of the app
    And the folder "/Library/Application Support/Lucidio" has the owner root and the mode 755
    And the folder has no policy file

  @manual @wip
  Scenario: A new version keeps the policy file
    Given IT installed the Lucidio app
    And the policy file of the group is in its folder
    When IT installs a new version of the Lucidio package
    Then the policy file did not change, and has the same owner and mode

  @manual @wip
  Scenario: An install repairs the owner and the mode of the policy folder
    Given IT installed the Lucidio app
    And the policy file of the group is in its folder
    And an account with sudo gave the policy folder another owner and the mode 775
    When IT installs a new version of the Lucidio package
    Then the folder "/Library/Application Support/Lucidio" has the owner root and the mode 755
    And the policy file did not change, and has the same owner and mode

  @manual @wip
  Scenario: A program that runs as the employee cannot change the policy
    Given IT installed the Lucidio app
    And the policy file of the group is in its folder
    When a program that runs as the employee tries to change, replace or remove the policy file
    And it tries to replace the policy folder
    Then each change fails
    And the app uses the policy of the group

  @manual @wip
  Scenario: Going back to the previous version keeps the sign-in, the policy and the lines
    Given version 2 of the app runs with the policy of the group
    And the person is signed in
    And the app cannot reach the company's OTEL, so it keeps the lines of version 2
    When IT installs version 1 again
    And the person opens the app
    Then the person is still signed in
    And the app uses the same policy
    When the app can reach the company's OTEL again
    Then OTEL gets each line of version 2, with the version 2
    And OTEL gets each line of version 1, with the version 1

  @manual @wip
  Scenario: The installed app does not use the development settings
    Given IT installed the Lucidio app
    And the environment has a development setting for each LUCIDIO variable
    When the employee opens the app
    Then the app opens ChatGPT at "https://chatgpt.com"
    And the app captures the prompts in its own data folder
    When the employee opens the title menu
    Then Web lists "ChatGPT" and "Claude" with a check beside "ChatGPT"
    When the employee selects "Claude" under Web in the title menu
    Then the app opens Claude at "https://claude.ai"

  @macos-app
  Scenario: The packaged app does not start with a debug switch
    Given the packaged Lucidio app
    When a program starts the app with "--remote-debugging-port=9222"
    Then the app stops with an error before it opens a window
    And no program can connect to port 9222

  @macos-app
  Scenario: The packaged app does not run a script as Node
    Given the packaged Lucidio app
    When a program starts the app with ELECTRON_RUN_AS_NODE and a script
    Then the script does not run

  @manual @wip
  Scenario: The app starts the new version after IT installs it
    Given version 1 of the app runs
    When IT installs version 2
    Then version 1 closes its event log
    And version 2 starts with the same data folder
    And version 2 does not stop because another app holds the data folder
