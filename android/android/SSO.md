# Android account and transport

Choose **Continue with Nextcloud Files** to grant NextGlance access to an account already in the Files app. **Sign in using browser** opens an independent Login Flow v2 session and lets the native host connect directly to Nextcloud. To change a saved Files connection, choose **Settings & connection → Use direct connection** and authorize the same server and user. This preserves the account's cached planner, pending changes and background settings. Opening settings or cancelling the picker leaves the previous selection in place. The browser development preview uses its loopback bridge for browser authorization. [Android user guide](../README.md) · [Nextcloud Login Flow v2](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/LoginFlow/index.html#login-flow-v2)

## Identity and reconnection

The Java integration pins Android-SingleSignOn 1.3.4 and uses its `AccountImporter` activity-result flow. The provider account name locates an account on this device. `SingleSignOnAccount.userId` identifies the canonical Nextcloud user. The WebView receives the account descriptor and capabilities. The provider token and direct app password stay in native storage. Backup and device transfer are disabled for the host’s private data. Disconnect clears this app’s selection and imported authorization. The account in Nextcloud Files remains available. [Pinned dependency](app/build.gradle) · [Activity](app/src/main/java/com/nextspace/app/MainActivity.java) · [Native bridge](app/src/main/java/com/nextspace/app/NextcloudSsoPlugin.java)

When the provider cannot verify a saved account, `getAccount()` can return its descriptor with `reconnectRequired`. An invalid descriptor can return `recoveryOnly`. Both states preserve local recovery data and require fresh authorization for sensitive operations. A confirmed loss of source permission removes access to the affected content. A timeout or unreachable server preserves usable records for reconnection.

## Reading through Files or direct HTTPS

| Behavior | Files provider | Direct connection |
| --- | --- | --- |
| Calendar and Tasks | Bounded PROPFIND/GET inventory using exact ETags. The Files transport does not support REPORT. | Scoped CalDAV date queries, collection sync reports and bounded multiget where the server and saved checkpoint support them. |
| Response | A successful provider call returns normalized `status: 200` with `statusSource: 'sso-success'`, response headers and a bounded body. Failures carry the reported status with `'sso-error'` and no response body or headers. | Native HTTP returns the observed response status with `statusSource: 'native-http'`. |
| Credentials and location | Files supplies authentication and its OCS header. Query values pass through `QueryParam`. Redirect following is disabled. The bridge URL describes the requested location. | The native host supplies its saved app credential only on the authorized server and installation path. |
| Concurrent work | Foreground and background share one active Files request and two queue slots. A provider transport failure or active-call timeout pauses new calls for 30 seconds. | Separate bounded capacity for foreground and background requests. Foreground bulk reads leave capacity for an edit. |

The bridge caps a response at 24 MiB. DAV request bodies are limited to 1 MiB and JSON planner writes to 8 MiB. Foreground cancellation fences late results and retires the Files binding. An external provider call can take longer to stop. Account selection and file revisions are checked again before publication. [Transport implementation](app/src/main/java/com/nextspace/app/NativeSourceTransport.java) · [Request limits](app/src/main/java/com/nextspace/app/NativeRequestPolicy.java) · [Concurrency and deadlines](app/src/main/java/com/nextspace/app/NativeDeadline.java)

## Planner metadata writes

Both adapters validate planner writes under the selected account's Files DAV directory, relative to the Nextcloud installation. Workspace schema 2 uses folder protocol 1. The manifest selects the active generation at `remote.php/dav/files/<canonical-user-id>/Workspace/Nextspace/`.

```text
manifest.json
view-preferences.json
data-<uuid>/core.json
data-<uuid>/organization.json
data-<uuid>/settings.json
data-<uuid>/dependencies.json
data-<uuid>/identities.json
data-<uuid>/legacy-import.json
data-<uuid>/legacy-original.json
data-<uuid>/{links,plans,properties,workflow,arrangements}/<sha256>.json
```

Each planner PUT carries a bounded, nonempty JSON document and exactly one condition. Use a strong `If-Match` for the expected version or `If-None-Match: *` for creation. Bodyless MKCOL is allowed for the `Workspace` and `Nextspace` parents, the generation and its five listed subdirectories. Space or group deletion updates `organization.json`. The client reads back the result, merges independent changes and preserves overlapping edits for review. Saved page/Space filters use `view-preferences.json`. Navigation and geometry remain local. [Planner folder protocol implementation](../../packages/nextcloud/src/planner-folder.mjs)

## Native edits

The controller advertises supported operations only after checking the host's private `nativeEdits: 'notes-dates-scheduling'` capability, account and current source permissions. Native writes have per-operation path, payload, version and readback checks. For example, a shared calendar can have a different DAV principal from the signed-in user. Deck discussion posting is restricted to the readable card’s comments endpoint. [Java request policy](app/src/main/java/com/nextspace/app/NativeRequestPolicy.java) · [JavaScript write policy](../src/source-write-policy.mjs)

A Files 412 response can lack a server document. The edit then keeps the draft for explicit review. For a linked booking, the pending/created/linked journal and stable native UID let a retry verify a previously created event and finish its planner link. A failed link preserves the saved event. [Android checks and outstanding device evidence](../VERIFICATION.md)
