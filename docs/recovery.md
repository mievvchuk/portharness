# Recovery after an interrupted write

Stop other writers first. Keep your original checkout, home, CLAUDE_CONFIG_DIR and CODEX_HOME. Use the same project root. Do not copy a backup into another user's home or share its contents.

## Inspect without changing files

```sh
portharness audit --backups --json
portharness backup list
portharness rollback BACKUP_ID
```

Snapshots live in `~/.portharness/backups/`. Each file is named by its SHA-256 digest with a .json extension. It contains the pre-operation text or absence, checksums, destination bindings, timestamp and operation. Version 1 and legacy unversioned snapshots are supported. Backup listing validates manifests and can stop at a damaged file. Audit reports problems by ordinal without printing filenames or contents.

Restore and rollback prepare and verify a snapshot before modifying target files. The exclusive `active.lock` marker contains the corresponding 64-character backup ID. The marker is written before destination writes and removed after verified completion. File data is flushed, with parent directory sync on supported POSIX systems. Windows directory durability and sudden power loss cannot be guaranteed.

## Resolve an interruption

1. Determine whether another PortHarness process is still applying changes. A marker alone cannot distinguish active work from a crash. Never remove a live lock.
2. Preserve the entire private backup directory and the current destination files in a restricted local location. Check ownership and permissions. If the marker, checksums or original data cannot be verified, stop and obtain a trusted independent copy. Do not guess a backup ID or edit manifests.
3. Read the marker locally and use its ID for rollback preview. Compare each entry. An original state is skipped. An expected post-write state can be reversed. A third state is a conflict. Newly created files may be removed only when the reviewed undo record permits it.
4. Once all writers are stopped and the snapshot and destinations have been reviewed, move the stale marker into the protected incident copy outside the backup directory. PortHarness never clears a stale lock automatically. Preview rollback again.
5. Use `portharness rollback BACKUP_ID --apply --approve PLAN_ID` with the new plan ID. Include `--approve-active` only for reviewed Skill or MCP operations. Preserve concurrent edits first. To deliberately replace them, preview again with `--accept-changes` and repeat that flag during approval. No flag skips plan approval.
6. Verify file contents privately, repeat the audit and compare with a trusted profile. A successful rollback creates its own snapshot when it changes files. Empty directories can remain.

## Failures

A caught write failure stops the batch and attempts reversal in reverse order. The error records the completed count and recovery outcome. If recovery is incomplete or marker cleanup fails, inspect the actual state before retrying. A terminated process may leave temporary files, a marker, or an unused snapshot. No recursive cleanup runs. Inspect artifacts manually and preserve evidence.

If credentials may have been exposed, revoke or rotate them through the relevant provider. Contact the maintainer using the [security policy](../SECURITY.md).
