import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('eshopOfflineCash', Object.freeze({
  info: () => ipcRenderer.invoke('eshop:m1-retail-cash:info'),
  reconcile: () => ipcRenderer.invoke('eshop:m1-retail-cash:reconcile'),
  checkout: (request: unknown) => ipcRenderer.invoke('eshop:m1-retail-cash:checkout', request),
}))
