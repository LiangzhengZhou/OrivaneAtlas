# ADR 0157 — Reuse the Windows desktop window

Accepted 2026-12-04. Extends ADR 0019.

Closing to the tray leaves the workspace and drafts alive. Launching the same
Windows app again must reveal that window, including when minimized. Two
independent shells can display different in-memory selections and both create
tray icons. This observation alone cannot explain a missing local replica.

Register Tauri's single-instance plugin before the updater and application
setup. Reuse the tray restore action. Ignore launch arguments and working
directories. Keep workspace selection, sync, permissions and notification
routing unchanged. The application identifier scopes the instance, so test
builds that must coexist need their own identifier. Android and web are unchanged.

The 2.4 plugin can miss its receiver during concurrent cold starts. A session-local
named mutex serializes only Tauri build and plugin initialization. Waiting
launches time out after 30 seconds instead of opening another workspace.
The OS releases ownership on exit, including a duplicate exiting during setup.

Cost is one Windows plugin and its lockfile dependencies. Older binaries do
not participate. Exit old instances normally after saving drafts when upgrading.
Verify repeated launches while visible, minimized and hidden, then a fresh
launch after Exit. Recheck installer relaunch and notification activation on
the packaged build. Reverting the registration requires no data migration.
