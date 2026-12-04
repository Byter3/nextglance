import {parseScopePreferences,scopePreferenceStorageKey} from '@nextspace/core/scope-preferences.mjs'
import {normalizeTheme} from '@nextspace/core/theme-cache.mjs'

const KEY = 'nextspace-android-launch-appearance-v2'
const safeKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
/** Tiny disposable appearance hint. No account descriptor, content or credentials. */
export function createLaunchHints(storage) {
  const readValue = () => {
    try {
      const raw = storage?.getItem(KEY)
      if (!raw || raw.length > 8192) return null
      const value = JSON.parse(raw)
      if (value?.version !== 1 || !safeKey(value.accountKey)) return null
      const theme = normalizeTheme(value.theme)
      if (!theme || theme.backgroundDataUrl || theme.backgroundUrl || theme.logoUrl) return null
      return {accountKey: value.accountKey, theme}
    } catch {return null}
  }
  return {
    snapshot: () => readValue(),
    navigation: (account, scopeId) => {
      try {
        const key=scopePreferenceStorageKey(account)
        if (!key || typeof scopeId!=='string') return null
        const local=parseScopePreferences(storage?.getItem(key+':android-local-first'))
        const scope=Object.hasOwn(local.scopes,scopeId)?local.scopes[scopeId]:null
        return scope?{view:scope.view,calendarMode:scope.calendarMode}:null
      } catch {return null}
    },
    initial: () => readValue()?.theme,
    read: key => {const value = readValue(); return value?.accountKey === key ? value.theme : undefined},
    save: (accountKey, theme) => {
      if (!safeKey(accountKey)) return
      const {backgroundDataUrl, backgroundUrl, logoUrl, name, ...colors} = normalizeTheme(theme) || {}
      try {storage?.setItem(KEY, JSON.stringify({version: 1, accountKey, theme: colors}))} catch { /* Hint never blocks durable saving. */ }
    },
    clear: key => {try {if (!key || readValue()?.accountKey === key) storage?.removeItem(KEY)} catch {}},
  }
}
