# Backup Schema Versioning

- Status: public migration-kernel contract for Issue #713
- Parent: Issue #724
- Production Backup V2 owner: Issue #730

## Version domains

TABBIN keeps three version domains independent:

| Version           | Meaning                                       | Owner                         |
| ----------------- | --------------------------------------------- | ----------------------------- |
| `appVersion`      | Extension release provenance                  | Manifest / release process    |
| `schemaVersion`   | Public backup import and export data contract | Backup schema registry        |
| `databaseVersion` | IndexedDB object stores and indexes           | IndexedDB upgrade transaction |

`appVersion` is diagnostic metadata. It never selects a backup parser or
migration, and semver comparison is not a compatibility rule.

`schemaVersion` selects a public backup schema and its ordered migration path.
It is independent of how the logical data is stored.

`databaseVersion` changes when the physical IndexedDB schema changes. It does
not appear in `BackupEnvelope`, and an object-store dump is not a backup format.

## Backup envelope

Versioned backup input has this generic envelope:

```ts
type BackupEnvelope<TData> = {
  readonly schemaVersion: number
  readonly appVersion: string
  readonly exportedAt: string
  readonly data: TData
}
```

The production current contract is `BackupEnvelopeV2`:

```ts
type BackupEnvelopeV2 = {
  readonly schemaVersion: 2
  readonly appVersion: string
  readonly exportedAt: string
  readonly data: {
    readonly savedTabs: {
      readonly urls: readonly PersistenceV2Url[]
      readonly collections: readonly PersistenceV2Collection[]
      readonly memberships: readonly PersistenceV2CollectionMembership[]
      readonly categories: readonly PersistenceV2CollectionCategory[]
      readonly groups: readonly PersistenceV2CollectionGroup[]
    }
    readonly conversations: readonly PersistenceJsonRecord[]
    readonly messages: readonly PersistenceMessageRecord[]
    readonly analyticsViews: readonly PersistenceJsonRecord[]
    readonly userSettings: UserSettings
  }
}
```

Backup V2 is a logical, JSON-safe projection selected by the Storage Placement
Matrix. It is never an IndexedDB database, object-store, index, cache, migration
metadata, recovery snapshot, revision, transaction log, or other internal
control state.

The concrete runtime contract and canonical mapper live in
`src/contexts/backup/application/BackupV2Schema.ts` and
`BackupMapper.ts` (backup Context, exposed via
`src/contexts/backup/public-api.ts`). The current Options export entry point is composed in
`src/app/composition/optionsBackupV2Export.ts`. Schema-less backup export is
not part of the production or test support surface.

## Consistent and deterministic export

The IndexedDB-backed portion of a backup is read by
`IndexedDbPersistenceSnapshotReader` in one readonly transaction spanning the
saved-tab, conversation, message, and analytics stores. The mapper then removes
the internal revision and canonicalizes logical records, entity arrays, and
JSON object keys. Equivalent logical snapshots therefore produce identical
`data`; only the caller-provided `exportedAt` changes with the clock.

User settings remain owned by `chrome.storage.local` and are read after the
IndexedDB snapshot. Browser storage engines cannot participate in one atomic
transaction, so Backup V2 does not claim cross-engine atomicity for settings.
The schema still validates the combined public envelope strictly and rejects
non-JSON-safe values without silently repairing them.

Export validation order is:

```text
one IndexedDB logical snapshot
  -> #712 saved-tabs integrity check
  -> strict public mapping and canonical ordering
  -> omit items over a per-item or payload-size limit, and report them
  -> logical resource limits
  -> JSON serialization
  -> serialized-byte limit
```

The shared resource limits live in
`src/lib/persistence/backupResourcePolicy.ts`. A healthy backup is not rejected
by the former fixed 10 MiB file limit; both export and import use the shared
128 MiB serialized limit plus entity, nested-array, and UTF-8 byte limits.

Local data has no matching limits at save time, so one item can exceed them.
`backupExportOmission.ts` keeps such an item from blocking the export:

- A tab is left out, with its placements, when its URL or title is too long.
- Only the value is left out for a site icon or a note.
- An attachment or AI tool record is left out of its message when it exceeds the
  per-item or the total limit. Newer chats are kept first under the total limit.

The export use case returns these omissions next to the envelope, and every
export surface must show them. The file format does not change. Any other
exceeded limit still rejects the export, and the error names the limit.

The result also lists the domains and projects from before the omission. A domain
that lost all its tabs is removed from the envelope, but the preview still lists
it, so its omissions are shown unless the user clears it.

Import enforces all limits on the file itself. Data already on the device is
checked only against the serialized limit, both when it is merged for an
unselected section and when the recovery snapshot is captured. The snapshot
therefore keeps oversized items, and restoring it brings them back.

Import also checks that every screen can read the file's records, before the
preview and again before any write. `backupReadability.ts` builds the records
with the same functions the screens use, so the two rules cannot drift. One
unreadable record, such as a URL without a scheme or a malformed conversation,
rejects the whole file as `INVALID_BACKUP`; no record is dropped silently. An
empty domain saved before #1269 and a category name over 200 characters saved
before #1275 are readable, so they are accepted. This check is not part of
`BackupDataV2Schema`, because data already on the device may be unreadable and
must still be captured in the recovery snapshot and replaced by a good backup.

## Format detection boundary

Unknown JSON is classified before version-specific parsing:

```text
unknown JSON
  -> object with positive integer schemaVersion: versioned
  -> object without schemaVersion: UNSUPPORTED_LEGACY_BACKUP
  -> malformed object or invalid schemaVersion: INVALID_SCHEMA
```

`BackupV2Inspector.ts` owns strict versioned inspection. Current V2 is fully
validated before it is accepted, a future positive integer version preserves
`UNSUPPORTED_FUTURE_SCHEMA`, and schema-less or malformed input is never
retried through a compatibility parser. The production mutation boundary is
`productionImportGate.ts`, which normalizes schema failures before any storage
read/write.

## Sequential migration registry

The caller supplies a positive integer current version, the complete current
envelope schema, and one registered step for each supported source version.
Every step advances exactly one version:

```ts
type BackupMigration<TFrom, TTo> = (input: TFrom) => TTo
```

```text
parse schemaVersion N
  -> input validation for N
  -> pure migration N to N+1
  -> output validation for N+1
  -> repeat until current
  -> current schema validation
```

The registry rejects gaps and steps that skip a version. A migration function
receives parsed source data, performs no I/O, and returns only the next envelope
shape. There is no giant migration that maps every historical version directly
to current.

Input and output schemas are both required even when adjacent shapes look
similar. This prevents a migration from sending malformed data into the next
step and makes the failure boundary deterministic.

## Typed rejection

The public failure codes are:

- `UNSUPPORTED_LEGACY_BACKUP`: the input has no public `schemaVersion`.
- `UNSUPPORTED_FUTURE_SCHEMA`: `schemaVersion` is greater than the caller's
  current version.
- `UNSUPPORTED_SCHEMA_VERSION`: the version is older than the supported range
  or has no registered step.
- `INVALID_SCHEMA`: envelope detection, step input validation, step output
  validation, or final current validation failed.

The Options import boundary exposes the smaller user-facing typed contract
`UNSUPPORTED_LEGACY_BACKUP`, `UNSUPPORTED_FUTURE_SCHEMA`, and
`INVALID_BACKUP`. It maps malformed JSON, malformed current envelopes, and
unsupported old versioned schemas to `INVALID_BACKUP` without including
payload content. This boundary is current Backup V2 only.

A future version is never best-effort parsed as current. Error messages carry
only safe version diagnostics and never include backup payloads, Zod issues, URL
values, notes, prompts, attachments, or other user content.

## Current-schema idempotence

When input already declares the current version, the pipeline validates it with
the current schema and invokes no migration function.

```text
migrateToCurrent(current) preserves current logical semantics
```

Object identity is not required because runtime validation may clone the value.
Issue #718 can extend this semantic invariant with deterministic property-based
tests once #730 provides the concrete current Backup V2 data generator.

## Adding a schema version

To add one supported version:

1. Define the next immutable envelope schema without changing the previous
   schema.
2. Add one pure `N -> N+1` migration.
3. Register the source schema, migration, and target schema under version `N`.
4. Set the caller-owned current version and current schema to `N+1`.
5. Add golden fixtures for the new current, previous current, future, and
   malformed shapes.
6. Prove input validation, output validation, sequential call order, future
   rejection, and current-schema idempotence.
7. Update the supported range in user-facing compatibility documentation.

Do not rewrite old schemas to match the new shape. Do not add application-semver
branches or direct old-to-current shortcuts.

## Completed pre-IndexedDB backup cutoff

Schema-less pre-IndexedDB backups are outside the public versioned registry.
The temporary parser, mapper, merge composition, fixtures, date policy, preview
advisory, and deadline copy were removed by #734. Production import supports
current Backup V2 only and rejects schema-less input with
`UNSUPPORTED_LEGACY_BACKUP` before persistence mutation.

The live installed-data `chrome.storage.local` to IndexedDB migration has a
separate lifecycle. Its DTO, mapper, bootstrap/recovery control state, and
per-user cleanup remain active for existing and dormant users; the backup
format cutoff does not disable or delete them.

## Production import boundary

Current Backup V2 imports route through the recovery-backed
`ImportBackupV2UseCase`. The use case must persist a consistent logical
recovery snapshot before opening the replacement transaction; capture,
capacity, retention, or persistence failure blocks the overwrite.

`ImportBackupV2UseCase.ts` owns the production overwrite transaction and
readback contract, including the unavoidable separate settings write. Recovery
data is local-only, is strictly parsed before restore, and is never included in
the public backup, diagnostics, logs, or change-event payload. Legacy, future,
and invalid inputs are classified before mutation.

Imported URLs keep their original saved dates, so the resulting settings may
expire them at the next background check. The preview counts those URLs with the
same rule as the background check. Unless the user explicitly keeps automatic
deletion, the import stores `autoDeletePeriod: 'never'` and reports the change.
If the current policy would expire the imported URLs, deletion is stopped before
the replacement transaction, because the settings write is separate. A failed
import restores the previous period; an interrupted one leaves deletion off. The
background check re-reads the policy after reading the saved list, so a check
that started with older settings cannot remove newly imported URLs.

`PreImportRecoverySnapshotService` holds the pre-restore logical state and
settings in memory before replacement. A settings-write or target-readback
failure after commit runs a second strict replacement to re-establish that
state, writes the prior settings, verifies both stores, and returns a fixed
typed failure containing only compensation metadata. Post-commit change-ID or
publication failure is instead typed partial success retaining the committed
revision, scopes, and failed notification stage.

## Validation and review checklist

- `appVersion`, `schemaVersion`, and `databaseVersion` remain separate.
- Every supported older version has exactly one sequential step.
- Every step performs input validation and output validation.
- Current input performs validation but no migration.
- Schema-less input is rejected with `UNSUPPORTED_LEGACY_BACKUP`.
- Future input is rejected with `UNSUPPORTED_FUTURE_SCHEMA`.
- Unsupported old input is rejected with `UNSUPPORTED_SCHEMA_VERSION`.
- Invalid data is rejected with `INVALID_SCHEMA`.
- Options import normalizes invalid data to `INVALID_BACKUP`.
- Production import has no legacy parser, mapper, merge, or preview branch.
- Every production overwrite enters the recovery-backed use case before
  mutation.
- A restore failure after replacement either verifies compensation or returns
  `RECOVERY_COMPENSATION_FAILED`; it does not silently leave a mixed state.
- Recovery notification failure retains committed revision and scopes as typed
  partial success.
- Settings are documented as a separate cross-engine write.
- Logical resource validation precedes serialized-byte validation.
- Golden fixtures cover each supported version, current, future, and invalid
  data.
- The public backup remains a logical JSON-safe contract rather than an
  IndexedDB dump.
