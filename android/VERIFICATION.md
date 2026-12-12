# Verify the Android client

For the versioned APK, file size and SHA-256 digest, see the [release record](../docs/RELEASES.md). Use the [parity ledger](../specs/FEATURE_PARITY.md) for what was exercised on each version.

## Fast checks from source

Install the locked workspace dependencies first. Java checks also require the JDK, SDK and Capacitor preparation in the [Android setup guide](README.md#clean-checkout-setup). From the repository root, choose the group covering the change.

| Area | Command |
| --- | --- |
| Android TypeScript and Vue | `pnpm --filter @nextspace/android typecheck` |
| Shared behavior contract | `node --test android/tests/spec-vectors.test.mjs` |
| Saved startup, date-window reads and DAV checkpoints | `node --test android/tests/startup-sync.test.mjs android/tests/indexed-source-view.test.mjs android/tests/controller-dav.test.mjs` |
| Background publication, removed access and widgets | `node --test android/tests/headless-read-store.test.mjs android/tests/read-denials.test.mjs android/tests/widgets.test.mjs` |
| Edit permissions, conditional writes and queue recovery | `node --test android/tests/native-edit-services.test.mjs android/tests/source-write-policy.test.mjs android/tests/durable-edits.test.mjs` |
| Files transport and planner export | `node --test android/tests/transport.test.mjs android/tests/planner-export.test.mjs` |

The contract test reads the repository's [shared vectors](../specs/TEST_VECTORS.json) and runs the production core. For native Java, enter `android/android/` and run the checked-in wrapper. For example, on Windows the following compiles Java and selects three JVM test classes.

```powershell
.\gradlew.bat :app:compileDebugJavaWithJavac :app:testDebugUnitTest --tests com.nextspace.app.NextcloudSsoPolicyTest --tests com.nextspace.app.NativeSourceSyncTest --tests com.nextspace.app.NativeSourceViewQueryTest
```

On other hosts, invoke `./gradlew` with the same arguments. Full UI builds, Capacitor `sync` and APK packaging belong to an explicitly requested playable milestone. The [release procedure](README.md#development-checks) identifies the helper and output.

## Check a packaged update

Compare the APK hash against the version’s release record. Confirm application ID, version name/code and signer continuity with the previously installed APK. Check the bundled foreground and headless workers, frontend assets, local launch configuration, launcher/splash and notices against the release inputs. Preserve the previous versioned package.

On 12 December 2026 the 0.6.64 APK retained the 0.6.63 signer and the bundled frontend and both workers matched the build outputs. The release recorded 303 passing JVM tests. Installing 0.6.64 on a physical device remains an open check. [Release evidence](../specs/FEATURE_PARITY.md)

## Repeat a device check

Use an authorized device and disposable test items for any writes. Keep raw device reports, account names, server addresses and item content outside published evidence. Record the app version, device, transport, selected Space, sync interval, Wi-Fi policy and whether the app was open.

- **Saved view and five-source refresh.** Reopen a populated Space and time the first saved items on screen. Then time five independent manual refreshes from the tap to a new success for all five sources. The tablet target is under ten seconds on each of five consecutive unchanged refreshes. Record the individual times and any full listing, body downloads, local reads or writes reported.
- **Changes while history loads.** Edit one disposable ordinary event from a second client. Check its displayed row and widget on Android after refresh. For an eligible task or checklist save, time local visibility separately from server confirmation. Switch pages, close after the local acknowledgment, reopen and verify the intended tasks, links, Timeline order and remote creation count.
- **Closed-app scheduling.** Check the configured interval, the job’s last attempt and its last *published* generation. Observe a natural Android wake with the activity dismissed and verify the affected widget. A manually dispatched job is separately reproducible. The 0.6.63 tablet recovery published Calendar/Tasks and six widget snapshots in 104.7 seconds. Four unchanged, manually dispatched runs took 5.4–14.0 seconds and reused all nine collection inventories without reading document bodies. A natural scheduled wake remains open. [Scheduler commands and device procedure](../docs/VERIFICATION.md) · [Recorded tablet runs](../specs/FEATURE_PARITY.md)
- **Native behavior.** Test Files account selection, consent, cancellation, reconnection and direct sign-in on an installed device. For touch, widgets or performance, report launcher behavior, actual interaction and timing separately from Java or browser fixtures. [Account and transport](android/SSO.md) · [Background sync](../docs/ANDROID-BACKGROUND-SYNC.md)
