import {Capacitor,registerPlugin} from '@capacitor/core'
import {App} from '@capacitor/app'
import {Browser} from '@capacitor/browser'
import {Network} from '@capacitor/network'
import {createAndroidApi} from './adapter'
import {version} from '../package.json'
import {NATIVE_OPERATIONS} from './native-edits.mjs'

const api = createAndroidApi()
const appearance=registerPlugin<{
  getAppearance():Promise<{dark:boolean}>
  addListener(name:'appearanceChanged',listener:(event:{dark:boolean})=>void):Promise<{remove():Promise<void>}>
}>('NextGlanceSystemAppearance')
const widgets=registerPlugin<{
  addListener(name:'widgetAction',listener:()=>void):Promise<{remove():Promise<void>}>
  getWeekendMask():Promise<{mask:number}>
  setWeekendMask(options:{mask:number}):Promise<void>
}>('NextGlanceWidgets')
async function mount(){
  try {
    const {mountNextspace}=await import('@nextspace/ui')
    mountNextspace(api, '#app', {
  appVersion: version,
  nativeConnection: true,
  canMutateNative: false,
  nativeOperations: [...NATIVE_OPERATIONS],
  manualConnection: false,
  canExportWorkspace: true,
  mobileHost: true,
  nativeActivityLifecycle: api.isNative,
  systemAppearance: api.isNative ? {
    read: async () => (await appearance.getAppearance()).dark,
    subscribe: listener => {
      let active = true
      const handle = appearance.addListener('appearanceChanged', ({dark}) => {if (active) listener(dark)})
      void handle.catch(() => {})
      return () => {active = false; void handle.then(subscription => subscription.remove()).catch(() => {})}
    },
  } : undefined,
  selectAccount: api.isNative ? () => api.selectAccount() : undefined,
  subscribe: (listener,onFreshness) => api.subscribe(listener,onFreshness,{readonlyRows:true}),
  takeWidgetAction: api.isNative ? () => api.takeWidgetAction() : undefined,
  weekendPreferences: api.isNative ? {
    read: async () => (await widgets.getWeekendMask()).mask,
    write: mask => widgets.setWeekendMask({mask}),
  } : undefined,
    })
  }catch{
    const root=document.querySelector('#app')!
    const status=document.createElement('div'),text=document.createElement('p'),retry=document.createElement('button')
    status.className='startup-status';text.setAttribute('role','alert');retry.type='button'
    text.textContent='The interface could not load. Your saved data is preserved.'
    retry.textContent='Retry loading';retry.onclick=()=>{retry.disabled=true;void mount()}
    status.append(text,retry);root.replaceChildren(status);retry.focus()
  }
}
void mount()

if (Capacitor.isNativePlatform()) {
  let activityChange = 0
  let foreground = true
  const resume = () => {if (foreground) window.dispatchEvent(new Event('nextspace:resume'))}
  void widgets.addListener('widgetAction',()=>window.dispatchEvent(new Event('nextspace:widget')))
  void Browser.addListener('browserFinished',resume)
  void App.addListener('appStateChange', ({isActive}) => {
    const change = ++activityChange
    foreground = false
    void Promise.resolve(api.setAppActive?.(isActive)).then(() => {
      if (change === activityChange) {foreground = isActive; resume()}
    }).catch(() => {})
  })
  void Network.addListener('networkStatusChange', ({connected}) => {
    window.dispatchEvent(new CustomEvent('nextspace:network', {detail: {connected}}))
    window.dispatchEvent(new Event(connected ? 'online' : 'offline'))
  })
  void Network.getStatus().then(({connected}) => {
    window.dispatchEvent(new CustomEvent('nextspace:network', {detail: {connected}}))
  })
  void App.addListener('backButton', () => {
    const unhandled = window.dispatchEvent(new CustomEvent('nextspace:back', {cancelable: true}))
    if (unhandled) void App.minimizeApp()
  })
}
