const refused = 'Nextcloud refused the connection. Check that the server is accepting connections, then retry.'
const dns = 'The Nextcloud server name could not be resolved. Check the server address and DNS connection, then retry.'
const certificate = 'The Nextcloud certificate could not be verified. Check the server certificate and the device clock.'
const unknown = 'Could not reach Nextcloud. Check the server address, network, and certificate.'

const reasons = new Map([
  ...['ECONNREFUSED','ERR_CONNECTION_REFUSED'].map(code => [code, refused]),
  ...['ENOTFOUND','EAI_AGAIN','ERR_NAME_NOT_RESOLVED'].map(code => [code, dns]),
  ...['CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY','UNABLE_TO_VERIFY_LEAF_SIGNATURE','ERR_TLS_CERT_ALTNAME_INVALID',
    'ERR_CERT_AUTHORITY_INVALID','ERR_CERT_COMMON_NAME_INVALID','ERR_CERT_DATE_INVALID'].map(code => [code, certificate]),
])

/** Transport messages can contain URLs, remote data and account details. Only pass known explanations to the UI. */
export function knownNetworkFailureMessage(message) {
  return [refused, dns, certificate, unknown].includes(message) ? message : undefined
}

/** Electron adds an IPC method prefix when a main-process request rejects. */
export function ipcNetworkFailureMessage(message) {
  if (typeof message !== 'string') return undefined
  const ipc = /^Error invoking remote method 'nextspace:[A-Za-z]+': Error: /.exec(message)
  return ipc ? knownNetworkFailureMessage(message.slice(ipc[0].length)) : undefined
}

export function networkFailureMessage(error) {
  function reason(failure, depth) {
    if (!failure || depth > 3) return undefined
    const chromiumCode = typeof failure.message === 'string' && /^net::(ERR_[A-Z_]+)$/.exec(failure.message)?.[1]
    const direct = reasons.get(failure.code) || reasons.get(chromiumCode)
    if (direct) return direct
    // Node fetch wraps system errors in TypeError.cause. Dual-stack connections can wrap one error per address.
    if (Array.isArray(failure.errors) && failure.errors.length && failure.errors.length <= 16) {
      const causes = failure.errors.map(entry => reason(entry, depth + 1))
      return causes.every(entry => entry === causes[0]) ? causes[0] : undefined
    }
    return reason(failure.cause, depth + 1)
  }
  return reason(error, 0) || unknown
}
