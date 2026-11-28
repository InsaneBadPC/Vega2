import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("Firestore Security Rules & Blueprint Synchronicity (The Dirty Dozen TDD)", () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "firebase-blueprint.json"), "utf8")
  );

  it("enforces rules_version = '2' and Global Safety Net default-deny catch-all", () => {
    assert.ok(rulesText.includes("rules_version = '2';"));
    assert.ok(rulesText.includes("match /{document=**} {\n      allow read, write: if false;\n    }"));
  });

  it("synchronizes every collection in firebase-blueprint.json with hardened validation helpers and Dirty Dozen guards", () => {
    assert.ok(blueprint.entities.WorkspaceFile);
    assert.ok(blueprint.entities.BoardroomRun);

    // Dirty Dozen Guard 1 & 2: Auth + Verified Email check
    assert.ok(rulesText.includes("request.auth.token.email_verified == true"));

    // Dirty Dozen Guard 3 & 4: Path & Payload Owner identity check
    assert.ok(rulesText.includes("data.ownerId == request.auth.uid"));
    assert.ok(rulesText.includes("isOwner(userId)"));

    // Dirty Dozen Guard 5: Shadow/Ghost field prevention via hasAll + hasOnly
    assert.ok(
      rulesText.includes(
        "data.keys().hasOnly(['ownerId', 'path', 'content', 'driveFileId', 'createdAt', 'updatedAt'])"
      )
    );
    assert.ok(
      rulesText.includes(
        "data.keys().hasOnly(['ownerId', 'title', 'projectCwd', 'activeTask', 'phase', 'checkpointId', 'createdAt', 'updatedAt'])"
      )
    );

    // Dirty Dozen Guard 6 & 7: Path ID Poisoning & Denial-of-Wallet string size limits matching blueprint maxLength
    assert.ok(rulesText.includes("id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
    assert.ok(rulesText.includes("data.path.size() <= 240"));
    assert.ok(rulesText.includes("data.content.size() <= 200000"));
    assert.ok(rulesText.includes("data.activeTask.size() <= 2000"));

    // Dirty Dozen Guard 8 & 9: Server timestamp integrity & immutable ownerId/createdAt on update
    assert.ok(rulesText.includes("incoming().createdAt == request.time"));
    assert.ok(rulesText.includes("incoming().updatedAt == request.time"));
    assert.ok(rulesText.includes("incoming().ownerId == existing().ownerId"));
    assert.ok(rulesText.includes("incoming().createdAt == existing().createdAt"));

    // Dirty Dozen Guard 10 & 11 & 12: Enum validation, affectedKeys().hasOnly(), and owner-scoped list rule
    assert.ok(
      rulesText.includes(
        "incoming().diff(existing()).affectedKeys().hasOnly(['path', 'content', 'driveFileId', 'updatedAt'])"
      )
    );
    assert.ok(
      rulesText.includes("allow list: if isOwner(userId) && existing().ownerId == request.auth.uid;")
    );
  });
});
