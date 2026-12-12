/// <reference types="vite/client" />
import type {State,WorkspaceApi} from '@nextspace/contracts'
import type {NextspaceHostOptions} from '@nextspace/ui'
import type {FloatingPort} from './floating-types'
import type {ItemPort} from './item-window-types'
declare global { interface Window {itemWindow?:ItemPort;captureWindow?:import('./floating-capture').CaptureWindowPort} }
declare global {interface Window {workspaceApi?:(WorkspaceApi&{subscribe?:(listener:(state:State)=>void)=>()=>void;takeFloatingAction?:NextspaceHostOptions['takeWidgetAction']}); floatingView?:FloatingPort}}
