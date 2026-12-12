# Install NextGlance inside Nextcloud

This guide is for a Nextcloud administrator installing the **0.6.64** app. Once enabled, **NextGlance** appears in app navigation and opens with the user's existing session. Windows and Android connect independently. Deployment and live acceptance on Server 34.x and 35.x are still pending for this release. [Web client guide](README.md) · [Verification ledger](../specs/FEATURE_PARITY.md)

## Before installing

- **Package.** Use the installable `NextGlance-0.6.64-Nextcloud.tar.gz` and its companion `.sha256` from `web/release/`. Compare its hash with the release record. The install archive has a single `nextglance/` directory containing PHP, compiled JS/CSS, licensing and matching source. The GitHub repository's automatic source download requires a build before installation. [Release record and checksums](../docs/RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases)
- **PHP.** Use a PHP version accepted by the server and app. Server 34 accepts PHP 8.2–8.5 and Server 35 accepts 8.3–8.5. Run `occ` as the web service user with the PHP version used by the web server. [App manifest](appinfo/info.xml) · [Server 34 PHP check](https://github.com/nextcloud/server/blob/stable34/lib/versioncheck.php) · [Server 35 PHP check](https://github.com/nextcloud/server/blob/stable35/lib/versioncheck.php) · [Running occ](https://docs.nextcloud.com/server/stable/admin_manual/occ_command.html)
- **Custom apps and permissions.** Identify the site's configured custom-app directory and its normal ownership/permissions. For containers, use the persistent custom-app volume and run `occ` inside the Nextcloud container. Deck, Notes and Collectives must be enabled for users who need those integrations. Native source and Files permissions still apply. [Nextcloud app directory configuration](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/config_sample_php_parameters.html#apps-paths)

## First installation

The commands below assume a conventional Linux installation at `/var/www/nextcloud`, an existing configured `custom_apps/` directory and the web user `www-data`. Adapt these to your installation. Run the first block in the directory containing the archive and checksum.

```bash
sha256sum -c NextGlance-0.6.64-Nextcloud.tar.gz.sha256
tar -tzf NextGlance-0.6.64-Nextcloud.tar.gz
```

Continue after the checksum passes, every archive member is under `nextglance/`, and there is no existing `custom_apps/nextglance/` directory. For an existing installation, use the update procedure below.

```bash
sudo tar -xzf NextGlance-0.6.64-Nextcloud.tar.gz -C /var/www/nextcloud/custom_apps
sudo chown -R www-data:www-data /var/www/nextcloud/custom_apps/nextglance
sudo -u www-data php /var/www/nextcloud/occ app:enable nextglance
sudo -u www-data php /var/www/nextcloud/occ app:list
```

The example ownership step applies to sites that use `www-data` for their custom apps. The manual package is unsigned. Keep your site's normal integrity checks in place.

## Verify the installed session

Sign in with a separate test account and open **NextGlance** from navigation. Use disposable items for checks that change server data. Record the server major, app version and enabled integrations with each result.

| Check | Expected result |
| --- | --- |
| Open Overview, Calendar, Timeline, Board, List and Notes | The native header and theme remain usable. Only sources available to this user appear. Navigating to older Calendar dates loads the selected period. |
| Create a tagged note in a nested category | Nextcloud Notes shows the content and folder. Files shows the assigned tags. |
| Create a task with a dependency, then change a Space's source grouping | The inspector shows the chosen relation. Another connected NextGlance client sees the planner organization after sync. |
| Open a Deck card with an assignee and post a test comment | The Details tab shows the assignee with an avatar or initials. The comment appears once in the native Deck discussion. |
| Edit one occurrence of a weekly Free event, then edit the series title | Nextcloud Calendar shows the exception at its selected time and preserves the other occurrences. |
| Disconnect and reconnect the network. On a separate run, expire the session and refresh. | An open view disables edits offline. Detected session expiry hides private content and requires a fresh Nextcloud sign-in. |
| Choose **Source code** in Settings | The browser downloads the matching source archive under the app's `source/` directory. |

Run these checks independently on Server 34 and 35. Browser fixtures and the packaged asset smoke test are recorded in the [verification ledger](../specs/FEATURE_PARITY.md).

## Update or roll back

1. Verify the replacement archive and hash. Take the normal Nextcloud backup and save the old `nextglance/` app directory outside the web root.
2. Disable the app with `occ app:disable nextglance`. Replace the complete old app directory with the extracted new `nextglance/` directory, then restore the site's normal ownership and permissions.
3. Enable it with `occ app:enable nextglance`. If Nextcloud reports that an upgrade is required, use its normal `occ upgrade` procedure. Confirm the installed version with `occ app:list`, refresh the browser and repeat the session checks.
4. To roll back a code replacement, disable the app and restore its saved directory and ownership. Re-enable it only if Nextcloud accepts that version. This release adds no NextGlance database schema. If Nextcloud requires a database rollback, follow the server's backup/restore procedure for a consistent installation. Preserve the active native records and `/Workspace/Nextspace/` planner files, which other clients also use. [Nextcloud administration CLI](https://docs.nextcloud.com/server/stable/admin_manual/occ_command.html)

## Troubleshooting

| Symptom | Check |
| --- | --- |
| NextGlance is missing from navigation | Confirm `custom_apps/nextglance/appinfo/info.xml`, configured app path, PHP compatibility and `occ app:list`. |
| Blank page or missing styles | In the browser Network panel, inspect the requests for `nextglance.js` and `nextglance.css`. Check the packaged archive was extracted. Keep cookies, request tokens and private server logs local. |
| Session/sign-in error | Reload Nextcloud and sign in again. Check the proxy's public origin and installation subpath against the URL used in the browser. |
| A source or operation is unavailable | Check that the account can perform it in the native Nextcloud app and that the operation is supported by this client. [Current boundaries](README.md#current-boundaries) |
| The source download fails | Check the packaged `source/NextGlance-0.6.64-source.tar.gz` and the server's static-file handling for that specific app path. |

## Building the installable archive

For an explicitly requested package milestone, start at the repository root with the pnpm version pinned in `package.json` and the locked dependencies installed. Run the [fast Web checks](README.md#architecture-and-fast-checks) first. Then build and package the matching source once.

```powershell
pnpm --filter @nextspace/nextcloud build
pnpm --filter @nextspace/nextcloud package
```

The build produces `web/dist/js/` and `web/dist/css/`. The packaging script reads those assets and writes the installation archive plus its `.sha256` file under `web/release/`. [Workspace setup](../README.md) · [Package script](scripts/package.mjs)
