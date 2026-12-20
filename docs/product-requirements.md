# Jaau Kya? product requirements

Jaau Kya? helps adult travelers plan together and present a clear, dated trip proposal to their families.

## Core flow

1. A traveler makes an itinerary, adds companions and records dated quotes.
2. The group compares options, sees per-person costs and assigns checks.
3. The traveler shares a versioned proposal with a chosen family member.
4. The family member asks a question or requests a change.
5. A revised plan shows changed costs and which earlier answers need another check.

The demo starts with Manali. A family member asks about heating, a traveler records the hotel's response, and switching properties reopens the heating check while preserving an unchanged return fare.

## Acceptance rules

| Requirement | Expected behavior |
| --- | --- |
| Price provenance | Distinguish estimates, user-entered quotes and missing amounts. Unbooked quotes never imply confirmed inventory. |
| Plan comparison | Preserve unrelated answers when a stay, service or traveler count changes. Reopen answers tied to the changed inputs. |
| Family review | Show the specific proposal version, consented traveler names and shared checklist answers. Keep private evidence and draft alternatives out. |
| Communication | Present arrival and departure as manually shared updates. Display planned times as estimates or agreements. |
| Travel conditions | Link to authorities or operators where useful. No weather, road-access or physical safety verdicts. |
| Access | Require configured Cognito, authenticated sessions and trip-scoped permissions for cloud data. |
| Voice | Offer text as the default path. Browser voice uses Transcribe where configured. Android dictation depends on the available speech service. |

## Release gaps

- Clients need a real friend invitation and acceptance flow. The roster and the server membership operation are separate today.
- Route checklist submissions through the authenticated answer endpoint so the server can attribute who performed each check.
- Keep Explore and Community as secondary destinations. Administration serves authorized operators.
- Verify the full wizard, sharing, account recovery and two-account collaboration on real devices with a configured AWS environment.

## Visual assets

AI-generated illustrations for Himachal Pradesh, Kerala and Meghalaya appear in both clients. Goa, Rajasthan and West Bengal reuse existing generated destination illustrations. Other regions use their existing vector artwork. The art illustrates destinations and should never be presented as a photograph or current conditions.
