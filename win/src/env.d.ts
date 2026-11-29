/// <reference types="vite/client" />
import type {State,WorkspaceApi} from '@nextspace/contracts'
declare global {interface Window {workspaceApi?:(WorkspaceApi&{subscribe?:(listener:(state:State)=>void)=>()=>void})}}
