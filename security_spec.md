# Security Specification — TurnosPro Firestore Rules

## 1. Data Invariants
1. Every document lives strictly inside `/users/{userId}/...` and can only be read or written by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Every resource stores an immutable `ownerId` equal to `userId` (`request.auth.uid`) and an immutable `id` matching its document ID path variable.
3. All document IDs (`userId`, `teamId`, `shiftId`, `memberId`, `weekId`, `entryId`) must satisfy `^[a-zA-Z0-9_-]+$` with length `<= 128`.
4. All strings and arrays have strict `.size()` bounds to prevent resource exhaustion, and `hasOnly`/`hasAll` blocks shadow/ghost fields.
5. Subcollections under `/users/{userId}/teams/{teamId}/...` verify parent team existence and ownership (`get(...)` Master Gate).

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/u1/teams/default`.
2. Cross-user read of `/users/u2/teams/default` by `u1`.
3. Cross-user list of `/users/u2/teamMembers` by `u1`.
4. Spoofed `ownerId` on create (`ownerId: "victim_uid"` while signed in as `u1`).
5. Unverified email token (`email_verified: false`) writing `/users/u1/teamMembers/m1`.
6. Ghost/shadow field injection (`{ ..., isAdmin: true }`) on `ShiftType` create or update.
7. Mutating immutable `ownerId` or `isDefault` during a `Team` update.
8. Oversized string (`name` > 80 chars or `instructions` > 1000 chars).
9. Oversized or non-string array element in `TeamMember.allowedShiftIds`.
10. Invalid document ID (`teamId: "bad/../id"` or length > 128).
11. Out-of-range `dayIndex` (`dayIndex: 9` or `-1` on `ScheduleEntry`).
12. Deleting the default team (`isDefault == true`).
