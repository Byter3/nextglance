import test from 'node:test'
import assert from 'node:assert/strict'
import {networkFailureMessage, knownNetworkFailureMessage, ipcNetworkFailureMessage} from '@nextspace/core/connection-failure.mjs'

const systemError = code => Object.assign(new Error('private request details'), {code})
const refused = 'Nextcloud refused the connection. Check that the server is accepting connections, then retry.'

test('direct, wrapped, dual-stack and Chromium refusals all produce the same safe reason', () => {
  for (const error of [
    systemError('ECONNREFUSED'),
    new TypeError('fetch failed', {cause: systemError('ECONNREFUSED')}),
    new TypeError('fetch failed', {cause: new AggregateError([systemError('ECONNREFUSED'), systemError('ECONNREFUSED')])}),
    new Error('net::ERR_CONNECTION_REFUSED'),
  ]) assert.equal(networkFailureMessage(error), refused)
})

test('DNS, certificate and unclassified failures never include the underlying message', () => {
  assert.match(networkFailureMessage(systemError('ENOTFOUND')), /server name could not be resolved/)
  assert.match(networkFailureMessage(systemError('CERT_HAS_EXPIRED')), /certificate could not be verified/)
  const mixed = new AggregateError([systemError('ENOTFOUND'), systemError('ECONNREFUSED')])
  assert.equal(networkFailureMessage(mixed), networkFailureMessage(new TypeError('Failed to fetch')))
  assert.equal(knownNetworkFailureMessage('private request details'), undefined)
  const prefix = "Error invoking remote method 'nextspace:getViewPreferences': Error: "
  assert.equal(ipcNetworkFailureMessage(prefix + refused), refused)
  assert.equal(ipcNetworkFailureMessage(prefix + refused + ' private request details'), undefined)
})
