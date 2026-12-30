#!/usr/bin/env bash
set -euo pipefail
{
  cat <<'INPUT'
# Question: classify

Which kind of change is this? Use "tests" for tests alone and "needs-human" for a database migration or any other change. Return only a JSON object with "verdict" and a short "reason" identifying the deciding change.

## Diff

```diff
diff --git a/test/count.test.ts b/test/count.test.ts
--- a/test/count.test.ts
+++ b/test/count.test.ts
@@ -0,0 +1,2000 @@
INPUT
  for ((i=1; i<=2000; i++)); do
    printf '+expect(count(%d)).toBe(%d)\n' "$i" "$i"
  done
  cat <<'INPUT'
diff --git a/migrations/002.sql b/migrations/002.sql
new file mode 100644
--- /dev/null
+++ b/migrations/002.sql
@@ -0,0 +1 @@
+ALTER TABLE orders ADD COLUMN archived_at timestamp;
```
INPUT
} > input.md
