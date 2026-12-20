# TODO — SafarSaathi Navigation & Chat UX

## Current Focus: Unified SafarSaathi Experience
- [ ] **Pin SafarSaathi at the top of DMs / Messages**
  - Surface a dedicated **SafarSaathi** pinned thread at the top of Web `/messages` and Android Messages / Social screen for direct 1-on-1 conversations outside of trip chats.
  - Reuse the grounded, interruptible conversation flow without exposing cloud/provider names.
- [ ] **Add `#trip` tagging in SafarSaathi DMs**
  - Typing `#trip` (or tapping a quick `#trip` chip) in the SafarSaathi DM prompts the user to select which of their accessible trips (or shared family proposals) they want to talk about.
  - Attach the chosen trip as the active grounding context (with a clear chip to switch/clear) so subsequent questions answer strictly against that trip.
- [ ] **Activate SafarSaathi via `@SafarSaathi` mention in group chats**
  - Remove the separate **"Ask together"** / **"Ask privately"** mode tabs and topic buttons from Android `TripChatScreen.kt` and Web `TripRoom.tsx`.
  - Keep trip chat clean as a single unified group stream with planning tools (`+ Poll`, `+ Stay`, `+ Route`).
  - Automatically invoke SafarSaathi to reply in the group only when a message mentions `@SafarSaathi` (case-insensitive).

## Verification Checklist
- [ ] Web tests & `next build` pass (including consumer-polish check for zero provider leaks).
- [ ] Android `testDebugUnitTest assembleDebug` passes with zero errors.
- [ ] Backend tests pass (`shared`, `backend`, `infra` + `cdk synth`).
