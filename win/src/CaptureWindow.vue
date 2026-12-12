<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,shallowRef,ref} from 'vue'
import FloatingCapture from './FloatingCapture.vue'
const port=window.captureWindow!
const initial=shallowRef<Awaited<ReturnType<typeof port.read>>>(),form=ref<InstanceType<typeof FloatingCapture>>(),error=ref('')
const system=matchMedia('(prefers-color-scheme: dark)'),systemDark=ref(system.matches)
const dark=computed(()=>{const mode=initial.value?.theme??initial.value?.appearance.mode;return mode==='dark'||mode!=='light'&&systemDark.value})
const style=computed(()=>{
  const appearance=initial.value?.appearance, palette=dark.value?appearance?.darkPalette:appearance?.light
  return {'--accent':palette?.primaryColor||appearance?.color,'--surface':palette?.surfaceColor,'--text':palette?.textColor,'--muted':palette?.mutedColor,'--border':palette?.borderColor}
})
function updateTheme(){systemDark.value=system.matches}
function close(){void port.close()}
let unsubscribe:(()=>void)|undefined
onMounted(async()=>{
  unsubscribe=port.onCloseRequested(()=>{if(form.value)form.value.cancel();else close()})
  system.addEventListener('change',updateTheme)
  try{initial.value=await port.read()}catch{error.value='This creation window is no longer available.'}
})
onBeforeUnmount(()=>{unsubscribe?.();system.removeEventListener('change',updateTheme)})
</script>
<template>
  <main class="float" :class="{night:dark}" :style="style">
    <FloatingCapture v-if="initial" ref="form" :port="port" :kind="initial.kind" :generation="initial.generation" @saved="close" @close="close"/>
    <p v-else class="notice" role="status">{{error||'Opening destinations…'}}</p>
  </main>
</template>
