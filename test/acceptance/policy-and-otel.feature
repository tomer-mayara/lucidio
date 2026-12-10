Feature: Policy file and records to OTEL

  The admin puts a policy file for the group on the laptop. The Lucidio app
  reads it. The app adds what the policy would decide to the line of each
  prompt, and sends each line to the company's OTEL. The local event log is
  the send buffer: the app deletes a line when OTEL accepts it.

  The scenarios run against the test site, which acts as ChatGPT, and a test
  receiver, which acts as the company's OTEL. The app reads the policy file
  from a temporary folder (development setting).

  The wip tag marks a scenario that is not implemented yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  Scenario: The app sends each line to the company's OTEL, and deletes the lines that OTEL accepted
    Given the policy file of the group sends the records to the test receiver with a test key
    When the employee "alex@example.com" sends the prompt "Hello", and the AI product answers
    Then the test receiver gets one record for the prompt line and one for the response line, in this order
    And the body of each record is the line as the app wrote it, with the source "browser"
    And each record has the line type, the email "alex@example.com" and the AI product "chatgpt-webapp" as attributes
    And each request has the test key in its header, and no record has the test key
    And the send buffer has no line

  Scenario: The app keeps the lines while OTEL cannot be reached, and sends them later
    Given the policy file of the group sends the records to the test receiver
    And the test receiver does not answer
    When the employee sends the prompts "One", "Two" and "Three", and the AI product answers each one
    Then the send buffer has the six lines
    When the test receiver answers again
    Then the test receiver gets the six lines one time each, in this order, with no hole in seq
    And the send buffer has no line

  Scenario Outline: The prompt line says what the policy would decide for the model
    Given the policy "finance-2026-12-07" permits only the model "gpt-6-2" in ChatGPT, in the rule "finance-chatgpt-models"
    When the employee sends a prompt with the model "<model>"
    Then the AI product gets the prompt
    And the prompt line has the decision "<decision>", the rule "finance-chatgpt-models" and the policy "finance-2026-12-07"

    Examples:
      | model     | decision    |
      | gpt-6-2   | permit      |
      | gpt-6-pro | would-block |

  Scenario: The policy turns off the text of the records
    Given the policy file of the group turns off the text
    When the employee sends the prompt "My salary is 5000", the AI agent searches the web, and the AI product answers
    Then no line in the send buffer or in the test receiver has the text of the prompt, the tool output, the scratch pad or the answer
    And each line that had text says that the policy removed the text
    And the prompt line still has the model

  Scenario Outline: The app keeps its policy when the new policy file is not correct
    Given the app uses the policy "finance-2026-12-07"
    When the admin replaces the policy file with a file that <problem>
    Then the app writes a console error about the policy file, with no value of the file
    When the employee sends a prompt
    Then the prompt line has the policy "finance-2026-12-07"

    Examples:
      | problem                                    |
      | has a field that the app does not know     |
      | other accounts can change                  |
      | has a model rule for the product "chatgpt" |

  Scenario: The app keeps the earlier lines when the send buffer is full, and records the lines that it lost
    Given the policy file of the group sets a send buffer of 1 MiB
    And the test receiver does not answer
    When the employee sends prompts with more text than 1 MiB
    Then the send buffer has no more than 1 MiB
    When the test receiver answers again
    Then the test receiver gets the first lines, and a gap line "log-full" with the number of lines that the app lost
    And the lost lines and the gap line explain each hole in seq

  Scenario: Without a policy file, the app keeps the lines and sends them when the file comes
    Given the laptop has no policy file
    When the employee sends the prompt "Hello", and the AI product answers
    Then the send buffer has the two lines, with no policy decision
    When the admin puts the policy file of the group on the laptop
    Then the test receiver gets the two lines

  Scenario: The lines from before the policy file go to OTEL with no text when the policy turns off the text
    Given the laptop has no policy file
    When the employee sends the prompt "My salary is 5000", and the AI product answers
    Then the send buffer has the two lines, with no policy decision
    When the admin puts a policy file of the group that turns off the text on the laptop
    Then the test receiver gets the two lines with no text, and each line says that the policy removed the text
