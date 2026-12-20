# Family review

## Try it with two accounts

1. Finish onboarding with a traveler account and a parent account. Add the parent to the traveler’s circle using their account email. If the contact was added before signup, remove it and add it again to link the account.
2. Save the trip. Open Family on Android or the trip preview on the web. Choose a linked contact, review the name and cost settings and publish.
3. Refresh the parent inbox. Ask about heating on the first version. On Android, the traveler can turn the question into a checklist item.
4. Record an answer and share the updated plan. Switch hotels and share again. Compare the new version with the last one sent to that account. The heating check should reopen while an unchanged fare stays answered.
5. Revoke the newest version. The parent’s inbox should return to the previous active version. Revoke each remaining version to end in-app proposal access.

## API and storage

The client sends the trip revision the traveler reviewed. The service reconstructs the proposal from the saved trip, omits private checklist items and source links, and freezes each shared check’s status. Hiding costs also omits answer text, which can contain prices. Review free text before sending. The app cannot infer private details in a title, note or itinerary.

| Operation | Behavior |
| --- | --- |
| POST and GET `/v1/trips/{tripId}/versions` | A traveler with membership publishes to an active circle account or reads the group’s history. POST requires `expectedRevision` and `recipientSub`. |
| GET `/v1/family/trips` | Lists the latest available version for each trip shared with the signed-in recipient. Index updates can take a moment. |
| GET `/v1/trips/{tripId}/versions/{versionNumber}` | Returns the requested copy and compares it with the previous active copy for that recipient. Trip members can review the group’s history. |
| POST on the same path plus `/feedback` | Appends an authenticated reply to this version only. |
| DELETE on the numbered version | Withdraws one copy. Previously downloaded or forwarded content remains outside the app’s control. |

API Gateway passes Cognito identity to Lambda. DynamoDB checks the draft revision, creates the numbered version and updates the recipient grant in one transaction. Concurrent publishers can receive HTTP 409. Refresh and review before trying again. Feedback uses a conditional list append. Bedrock questions from a parent use the authorized snapshot. A member asking without a version uses the working draft.

## Operational limits

- The inbox is the delivery record. The shared SNS topic carries generic events. It does not provide recipient-specific push delivery. Treat it as an internal topic.
- Quick updates are shared across the trip’s active recipients. They are separate from the versioned plan.
- Trip deletion reserves its ID and blocks further grant-based reads. Historical rows remain in DynamoDB. A retention and purge policy is still needed.
- Version history returns all snapshots. Each version and its replies must fit DynamoDB’s 400 KB item limit. Paginate the API and move replies to separate items before supporting large histories.
- Roll out the API and clients together. Older publishing clients may omit the required revision. Check two real Cognito accounts in staging before release.

## Local integration check

Start DynamoDB Local on loopback. Build the shared workspace and run the tests from the repo root with the actual port.

```sh
npm run build -w shared
DYNAMODB_LOCAL_PORT=18998 npm test -w backend
```

The database test creates and deletes a disposable table. Without the port, only that test is skipped.
