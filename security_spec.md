# Security Specification (`security_spec.md`) — Vega2

## 1. Data Invariants
1. **Strict Owner Isolation**: Every document under `/users/{userId}/workspaceFiles/{fileId}` and `/users/{userId}/boardrooms/{roomId}` must belong exclusively to the authenticated user whose `request.auth.uid == userId` and `request.resource.data.ownerId == request.auth.uid`.
2. **Verified Email Requirement**: All writes require `request.auth.token.email_verified == true`.
3. **Path Variable Hardening**: All path parameters (`userId`, `fileId`, `roomId`) on single-document operations (`get`, `create`, `update`, `delete`) must satisfy `isValidId()` (`<= 128` chars, `^[a-zA-Z0-9_\-]+$`).
4. **Strict Key & Size Enforcement**: Every entity validation helper enforces exact `keys().hasAll(...)` and `keys().hasOnly(...)` along with bounded `.size()` checks on every string field.
5. **Temporal & Identity Immutability**: `ownerId` and `createdAt` are immutable on update; `createdAt` and `updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: `auth = null`, creating `/users/u1/workspaceFiles/f1` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: `auth.uid = 'u1', email_verified = false` -> `PERMISSION_DENIED`.
3. **Cross-Tenant Identity Spoofing**: `auth.uid = 'attacker'` writing to `/users/victim/workspaceFiles/f1` -> `PERMISSION_DENIED`.
4. **Payload Owner Mismatch**: `auth.uid = 'u1'` writing `{ ownerId: 'u2', ... }` to `/users/u1/workspaceFiles/f1` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Adding `isAdmin: true` to `WorkspaceFile` create payload -> `PERMISSION_DENIED`.
6. **Path ID Poisoning**: 250-char or special-char `fileId` (`../../evil`) -> `PERMISSION_DENIED`.
7. **Denial-of-Wallet Oversized String**: `content` exceeding 200,000 characters or `path` exceeding 240 characters -> `PERMISSION_DENIED`.
8. **Forged Client Timestamp on Create**: `createdAt` not matching `request.time` -> `PERMISSION_DENIED`.
9. **Immutable Field Mutation on Update**: Changing `ownerId` or `createdAt` during `update` -> `PERMISSION_DENIED`.
10. **Invalid Enum Phase in BoardroomRun**: Setting `phase: 'HACKED'` outside allowed Agent OS phases -> `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: Updating `title` to a number or boolean -> `PERMISSION_DENIED`.
12. **Blanket Collection Read by Non-Owner**: `auth.uid = 'u2'` attempting `list` or `get` on `/users/u1/workspaceFiles` -> `PERMISSION_DENIED`.
