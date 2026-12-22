# Security Specification — AI STUDY MASTER (Stage 2)

## 1. Data Invariants
- Every record lives strictly under `/users/{userId}/...` where `{userId}` matches `request.auth.uid` and `request.auth.token.email_verified == true`.
- PII (`email`, `bio`, `academicRole`) is isolated under `/users/{userId}/private/profile` and never stored in public or shared documents.
- Every document write validates `incoming().uid == request.auth.uid`, strict key allowlists (`hasAll` + `hasOnly`), string length bounds, numeric bounds, enum allowlists, and `isValidId()` on path variables.
- Immutable ownership/timestamps (`uid`, `createdAt`) cannot be altered on updates; `createdAt` and `updatedAt` are validated strictly against `request.time`.
- Subcollections (`pages`, `messages`) verify parent document existence via `exists()` on create and match parent ID fields.
- Unrelated users can never read, list, create, update, or delete another user's records.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Cross-user read: User B requests `GET /users/userA/documents/doc1` -> **DENIED**
2. Cross-user list: User B lists `/users/userA/studyNotes` -> **DENIED**
3. Identity spoofing on create: User A writes `/users/userA/documents/doc1` with `uid: "userB"` -> **DENIED**
4. Shadow field injection: User A writes `/users/userA/private/profile` with extra `isAdmin: true` -> **DENIED**
5. Role privilege escalation: User A updates `/users/userA` changing `role` from `"student"` to `"admin"` -> **DENIED**
6. Unverified email write: User with `email_verified: false` writes `/users/userA/flashcards/fc1` -> **DENIED**
7. ID poisoning: User A writes doc with 300-char ID or invalid punctuation -> **DENIED**
8. Oversized payload: User A writes `StudyNote` with `content` > 15,000 chars -> **DENIED**
9. Client timestamp forgery: User A creates `StudyHistory` with backdated `createdAt` != `request.time` -> **DENIED**
10. Orphaned subcollection write: User A creates `messages/m1` under non-existent `conversations/missing` -> **DENIED**
11. Mutable immortal field: User A updates `Document` altering `createdAt` or `uid` -> **DENIED**
12. Array flooding: User A writes `AnalysisResult` with `keyPoints.size() > 50` -> **DENIED**
