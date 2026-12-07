Feature: Tool calls through the test relay

  Phase 0 task 6 of the product brief. An AI product calls a test MCP server
  through a test relay. The relay sends each call to the laptop over a
  WebSocket. The laptop part answers with test tools, and writes a call
  record.

  The scenarios use a test client that acts as the AI product. It sends the
  requests of the MCP specification, with the _meta fields that OpenAI
  documents.

  Scenario Outline: A read call through the test relay is recorded with its contents and its times
    Given the test relay runs, and the laptop part is linked to it
    And the test client uses the MCP version <version>
    When the test client lists the tools and calls "lookup_record" for the record "R-1"
    Then the test client gets the record "R-1" with the status "open"
    And the call record has a request line, a reply line and a timing line for each request of the test client
    And the request line of the call has the tool "lookup_record", its arguments and the names of the _meta fields
    And the timing line of the call has the time that the relay added

    Examples:
      | version    |
      | 2025-11-25 |
      | 2026-07-28 |

  @wip
  Scenario: A write call changes only the memory of the laptop part
    Given the test relay runs, and the laptop part is linked to it
    When the test client calls "update_record_status" for the record "R-1" with the status "closed"
    Then the test client gets the old status "open" and the new status "closed"
    And a call of "lookup_record" for the record "R-1" gives the status "closed"
    And after a restart of the laptop part, "lookup_record" for the record "R-1" gives the status "open"

  @wip
  Scenario: The records have no token, no header value and no location
    Given the test relay runs, and the laptop part is linked to it with a test link key
    When the test client calls "lookup_record" with a test bearer token, the location "Lisbon" and a conversation ID
    Then no file of the call record has the bearer token, the link key, a header value, "Lisbon" or the conversation ID
    And the request line has the header names, the names of the location fields and a placeholder for the conversation ID
    And the console of the relay has no arguments, no result and no ID

  @wip
  Scenario: The relay returns an error when no laptop is linked
    Given the test relay runs, and no laptop part is linked to it
    When the test client calls "lookup_record" for the record "R-1"
    Then the test client gets the error "The laptop is not connected." in less than 1 second
    And the console of the relay shows the call with the status 503

  @wip
  Scenario: A laptop with a wrong link key gets no calls
    Given the test relay runs
    When a laptop part tries to link with a wrong key
    Then the relay closes that link
    And the call record of that laptop part has a refused link
    And a call of the test client gets the error "The laptop is not connected."

  # Decision D6.
  @wip
  Scenario: The call record and the traffic file give one ID the same placeholder
    Given the app records the traffic, and the laptop part writes the call record, with the same placeholder key
    And the AI product shows the conversation "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10"
    When the test client calls "lookup_record" with the same ID as the conversation ID
    Then the traffic file and the call record have the same placeholder for that ID
    And no file has the ID or the placeholder key
