<script setup lang="ts">
import {computed,ref} from 'vue'
import {Tag,X} from 'lucide-vue-next'
import type {Collection,WorkspaceRecord} from '@nextspace/contracts'
import {CALDAV_TAG_LENGTH_LIMIT,CALDAV_TAG_LIMIT,normalizeCalDavTags} from '@nextspace/core/caldav-tags.mjs'
import {taskCategoryOptions} from '@nextspace/core/known-tags.mjs'
import {tagAccent} from '@nextspace/core/record-presentation.mjs'

const props=defineProps<{modelValue:string[];records?:WorkspaceRecord[];collections?:Collection[];disabled?:boolean}>()
const emit=defineEmits<{'update:modelValue':[tags:string[]]}>()
const query=ref(''),expanded=ref(false)
const selected=computed(()=>new Set(props.modelValue))
const atLimit=computed(()=>selected.value.size>=CALDAV_TAG_LIMIT)
const options=computed(()=>taskCategoryOptions(props.records||[],props.collections||[]))
const suggestions=computed(()=>{
  const term=query.value.trim().toLowerCase()
  return options.value.filter(option=>!selected.value.has(option.title)&&option.title.toLowerCase().includes(term)).slice(0,50)
})
const newName=computed(()=>{
  if(!query.value.trim())return undefined
  try{return normalizeCalDavTags([query.value])?.[0]}
  catch{return undefined}
})
const canAddName=computed(()=>Boolean(newName.value&&!selected.value.has(newName.value)&&!atLimit.value))

function add(name:string){
  if(props.disabled||atLimit.value||selected.value.has(name))return
  try{
    const tags=normalizeCalDavTags([...props.modelValue,name])
    if(!tags)return
    emit('update:modelValue',tags)
    query.value=''
  }catch{/* Keep the draft intact for older tag names that fail native validation. */}
}

function remove(name:string){
  if(!props.disabled)emit('update:modelValue',props.modelValue.filter(tag=>tag!==name))
}
</script>

<template>
  <fieldset class="creation-tags" :disabled="disabled">
    <legend>Tags</legend>
    <ul v-if="modelValue.length" class="creation-tag-chips" aria-label="Selected tags">
      <li v-for="tag in modelValue" :key="tag" :class="{accented:tagAccent(tag)}" :style="{'--tag-accent':tagAccent(tag)}">
        <span>{{tag}}</span><button v-if="!disabled" type="button" :aria-label="`Remove tag ${tag}`" @click="remove(tag)"><X :size="15" aria-hidden="true"/></button>
      </li>
    </ul>
    <details v-if="!disabled" @toggle="expanded=($event.target as HTMLDetailsElement).open">
      <summary><Tag :size="15" aria-hidden="true"/> Add tags</summary>
      <template v-if="expanded">
      <label>Find or add a tag<input v-model="query" type="search" autocomplete="off" :maxlength="CALDAV_TAG_LENGTH_LIMIT" @keydown.enter.prevent="canAddName&&newName&&add(newName)"/></label>
      <p v-if="atLimit" class="field-hint">Choose up to {{CALDAV_TAG_LIMIT}} tags.</p>
      <button v-if="canAddName&&newName&&!suggestions.some(option=>option.title===newName)" type="button" class="text-button" @click="add(newName)">Add “{{newName}}”</button>
      <ul v-if="suggestions.length" class="creation-tag-options" aria-label="Suggested tags">
        <li v-for="option in suggestions" :key="option.id">
          <button type="button" class="text-button" :disabled="atLimit" @click="add(option.title)">
            <i v-if="tagAccent(option.title)" :style="{background:tagAccent(option.title)}"/>{{option.title}}
          </button>
        </li>
      </ul>
      </template>
    </details>
  </fieldset>
</template>

<style scoped>
.creation-tag-chips li.accented{background:color-mix(in srgb,var(--tag-accent) 12%,var(--surface));color:var(--text);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tag-accent) 50%,var(--border))}
.creation-tag-chips .accented::before,.creation-tag-options i{content:'';display:inline-block;width:7px;height:7px;flex:none;border-radius:50%;background:var(--tag-accent)}
.creation-tags{min-width:0;border:0;padding:0;margin:0 0 14px}.creation-tags legend{font-weight:600;margin-bottom:5px;padding:0}.creation-tags ul{list-style:none;padding:0;margin:0}.creation-tags summary{display:flex;align-items:center;gap:6px;width:max-content;min-height:32px;cursor:pointer;color:var(--primary);font-size:13px}.creation-tags details[open]{border:1px solid var(--border);padding:0 9px 7px;border-radius:8px}.creation-tags label{margin:4px 0 5px}.creation-tag-chips{display:flex;flex-wrap:wrap;gap:5px}.creation-tag-chips li{display:inline-flex;align-items:center;min-width:0;gap:4px;background:var(--primary-soft);color:var(--primary-soft-text);padding:2px 7px;border-radius:6px;font-size:12px}.creation-tag-chips li span{overflow-wrap:anywhere}.creation-tag-chips button{border:0;padding:3px;display:flex;align-items:center;color:inherit;background:none;cursor:pointer}.creation-tag-options{max-height:128px;overflow-y:auto}.creation-tag-options button{min-height:32px;text-align:left;overflow-wrap:anywhere}
</style>
