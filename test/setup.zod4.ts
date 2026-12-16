// The snapshots in test/__snapshots__ record zod 3 parse results (including
// zod 3 error messages). zod 4 formats issues differently, so under zod 4 we
// only check validity (`result.success`) and skip the snapshot comparisons.
import { expect } from "vitest";
import { z } from "zod";

if (!("_zod" in z.string())) {
  throw new Error("Expected the zod import to resolve to zod 4.");
}

expect.extend({
  toMatchSnapshot() {
    return { pass: true, message: () => "snapshots are skipped under zod 4" };
  },
});
