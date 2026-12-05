import {mountSessionPlanner,type SessionApi} from '../src/session-view'
import {WEB_NATIVE_OPERATIONS} from '../src/session-controller.mjs'
import type {WorkspaceApi} from '@nextspace/contracts'
const api=(window as unknown as {fixtureApi:SessionApi}).fixtureApi
mountSessionPlanner(document.getElementById('nextglance-root')!,api,WEB_NATIVE_OPERATIONS as readonly (keyof WorkspaceApi)[])
