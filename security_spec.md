# Security Specification — KitPlan Firestore Persistence

## 1. Data Invariants
1. Every document in `/kitplan_workspaces/{workspaceId}` must have a valid alphanumeric/hyphen/underscore `workspaceId` (`1..128` characters) that matches `incoming().id == workspaceId`.
2. Every write to `/kitplan_workspaces/{workspaceId}` must include strictly the required keys (`id`, `name`, `description`, `color`, `passwordHash`, `isDefault`, `tasks`, `members`, `folders`, `notes`, `createdAt`, `updatedAt`) and only allowed keys (optionally `files`), with no shadow/unlisted keys (`hasAll` + `hasOnly`).
3. Every string field is strictly bounded by `.size()` checks (`name <= 200`, `description <= 2000`, `color <= 32`, `passwordHash <= 300`, `createdAt <= 64`, `updatedAt <= 64`).
4. Every list field is strictly bounded (`tasks <= 100`, `members <= 50`, `folders <= 200`, `notes <= 200`, `files <= 100`).
5. On `update`, `id`, `isDefault`, and `createdAt` are immutable (`incoming().id == existing().id && incoming().isDefault == existing().isDefault && incoming().createdAt == existing().createdAt`).
6. Every document in `/kitplan_workspaces/{workspaceId}/file_chunks/{chunkId}` must reference an existing parent workspace (`exists(/databases/$(database)/documents/kitplan_workspaces/$(workspaceId))`), bind `id == chunkId` and `workspaceId == workspaceId`, constrain `chunkIndex` (`0 <= chunkIndex < totalChunks <= 22` for the 10 MB limit), cap `dataBase64.size() <= 750000`, and keep `id`, `workspaceId`, `fileId`, `chunkIndex`, and `createdAt` immutable on update.

## 2. The "Dirty Dozen" Payloads
1. **Payload 1 (Shadow Field Injection)**: Includes an extra `isAdmin: true` key not in the schema allowlist.
2. **Payload 2 (ID Mismatch / Spoofing)**: Path `/kitplan_workspaces/ws-1` with payload `id: "ws-2"`.
3. **Payload 3 (Oversized ID / Path Poisoning)**: Path `/kitplan_workspaces/a_150_char_string...` exceeding 128 chars.
4. **Payload 4 (Regex Path Violation)**: Path `/kitplan_workspaces/ws$bad!id` containing disallowed special characters.
5. **Payload 5 (Missing Required Field)**: Omitting `tasks` or `passwordHash` on create.
6. **Payload 6 (Oversized Workspace Name)**: `name` string of 250 characters (`> 200`).
7. **Payload 7 (Oversized Description)**: `description` string of 2,500 characters (`> 2000`).
8. **Payload 8 (Unbounded Tasks Array)**: `tasks` array with 105 elements (`> 100`).
9. **Payload 9 (Type Confusion on Tasks)**: `tasks` set to `"not-a-list"` instead of a list.
10. **Payload 10 (Immortal Field Mutation - `createdAt`)**: Updating an existing workspace while changing `createdAt`.
11. **Payload 11 (Immortal Field Mutation - `isDefault`)**: Updating an existing non-default workspace to `isDefault: true`.
12. **Payload 12 (Oversized or Out-of-Range File Chunk)**: Writing a `file_chunks` document with `totalChunks: 40` (`> 22`, exceeding 10 MB cap) or `dataBase64` exceeding `750000` chars, or referencing a non-existent workspace.
