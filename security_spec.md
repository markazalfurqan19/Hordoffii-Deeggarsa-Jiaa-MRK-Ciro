# Security Specification — Sirna Buusii Miseensaa Al-Furqaan

## 1. Data Invariants
1. All Firestore reads and writes require authentication (`request.auth != null`), except `/test/{docId}` connectivity probe. Verified Google accounts (`request.auth.token.email_verified == true`) and reserved synthetic username accounts (`@users.alfurqaan.local`) are isolated so unverified arbitrary emails cannot spoof hardcoded owners or email-based roles.
2. **RBAC Role Hierarchy**:
   - `owner`: Full authority including managing `/admins/{adminId}` roles and all system resources. Hardcoded owners strictly require `request.auth.token.email_verified == true`.
   - `admin`: Full access across members, monthly pledges, monthly obligations, contributions, notifications, settings, and read access to audit logs. Cannot alter `/admins`.
   - `finance_officer`: Can read all members, pledges, obligations, contributions, notifications, settings, and audit logs; can create/update/verify/void contributions, create/amend pledges, generate obligations, and create/update notifications. Cannot modify `/settings` or `/admins`, and cannot delete members/pledges/contributions.
   - `auditor`: Strict read-only (`get`, `list`) access across `/members`, `/monthly_pledges`, `/pledge_history`, `/monthly_obligations`, `/contributions`, `/notifications`, `/settings`, and `/audit_logs`. Denied all write operations.
   - Standard user (`member` / unprivileged): Can only read records they created (`createdBy == request.auth.uid` or `recordedBy == request.auth.uid`) or member records explicitly linked to their verified account email (`memberAccountEmail == request.auth.token.email`).
3. **Users (`/users/{userId}`)**: Strict self-only `get`/`create`/`update` (`userId == request.auth.uid`) or `isOwner()` oversight; `list` and `delete` restricted strictly to `isOwner()`. No role or privilege fields exist in `/users`.
4. **Members (`/members/{memberId}`)**: Require `createdBy == request.auth.uid` on create, immutable `createdBy` on update, valid `status` and `category`, and strict key/size checks matching `SCHEMA_LIMITS`.
5. **Monthly Pledges (`/monthly_pledges/{pledgeId}`)**: Positive `monthlyAmountETB > 0`, valid `status` (`active`, `suspended`, `completed`, `cancelled`), `createdBy == request.auth.uid` on create, immutable `createdBy` and `pledgeReference` on update, writable only by `isFinanceOfficer()` (and deletable only by `isAdmin()`).
6. **Pledge History (`/pledge_history/{historyId}`)**: Strictly append-only (`update` and `delete` denied for all users). Creatable only by `isFinanceOfficer()` with `changedBy == request.auth.uid`.
7. **Monthly Obligations (`/monthly_obligations/{obligationId}`)**: Non-negative amounts (`expectedAmountETB >= 0`, `paidAmountETB >= 0`, `pendingAmountETB >= 0`, `remainingAmountETB >= 0`), valid `status`, writable by `isFinanceOfficer()`, deletable only by `isAdmin()`.
8. **Contributions (`/contributions/{contributionId}`)**: Positive `amountETB > 0`, `recordedBy == request.auth.uid` on create, immutable `recordedBy`, verification/voiding (`status == 'verified'`, `status == 'voided'`) restricted to `isFinanceOfficer()`, deletion restricted to `isAdmin()`.
9. **Notifications (`/notifications/{notificationId}`)**: Creatable/updatable by `isFinanceOfficer()`, deletable only by `isAdmin()`, readable by `isAuditor()` or the creator (`createdBy == request.auth.uid`).
10. **Audit Logs (`/audit_logs/{logId}`)**: Strictly append-only (`update` and `delete` denied for all users), enforces `timestamp == request.time`, `actorUid == request.auth.uid`, restricts admin actions to `isOwner()`, settings/delete actions to `isAdmin()`, and financial verification/reversal/pledge actions to `isFinanceOfficer()`.
11. **Member Sequence Counter (`/counters/member_sequence`)**: Zero-PII integer counter readable via `get` by authenticated users so member self-registration and admin registration share one monotonic sequence without exposing `/members` PII. Non-finance users can only create with `lastSequence == 1` or update monotonically (`lastSequence == existing().lastSequence + 1`).
12. Every document ID and string/array field enforces strict `hasAll` / `hasOnly`, type checks, `.size()` caps, and bounded arrays (`<= 10`).

## 2. Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read of `/members/ALF-M-001` or `/monthly_pledges/PLG-1`.
2. Signed-in user with `email_verified: false` claiming hardcoded owner email reading `/admins`.
3. Standard user attempting to `list` `/users` or read another user's `/users/{otherUid}` profile.
4. Auditor attempting to create or update a `/contributions` or `/monthly_pledges` document.
5. Finance Officer attempting to update `/settings/center` or `/admins/{email}`.
6. Non-staff member attempting to read another member's `/members` or `/monthly_obligations` document.
7. Non-staff user creating a pledge with `createdBy` set to another user's UID (Identity Spoofing).
8. Updating or deleting an immutable `/pledge_history/{historyId}` or `/audit_logs/{logId}` entry.
9. Contribution creation with `amountETB: 0` or `amountETB: -250`.
10. Non-staff user setting contribution status directly to `verified` or `voided` on update.
11. Injecting a shadow field `role: "owner"` into `/users/{uid}` or `bypassVerification: true` into `/monthly_pledges`.
12. Injecting a 2000-character string into `pledgeReference` or `memberId`, or passing an unbounded array to `/settings/center`.

