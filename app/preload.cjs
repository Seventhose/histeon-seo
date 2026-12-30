const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('seo', {
  initial: () => ipcRenderer.invoke('initial'),
  catalog: () => ipcRenderer.invoke('catalog'),
  view: (site, id, known, against) => ipcRenderer.invoke('view', site, id, known, against),
  start: request => ipcRenderer.invoke('start', request),
  pause: () => ipcRenderer.invoke('pause'),
  resume: () => ipcRenderer.invoke('resume'),
  stop: () => ipcRenderer.invoke('stop'),
  advice: id => ipcRenderer.invoke('advice', id),
  stopAdvice: id => ipcRenderer.invoke('stop-advice', id),
  models: (action,input) => ipcRenderer.invoke('models',action,input),
  export: (id,filter) => ipcRenderer.invoke('export', id, filter),
  wordpress: (id,command,change) => ipcRenderer.invoke('wordpress',id,command,change),
  verify: (reportId,id) => ipcRenderer.invoke('verify',reportId,id),
  cancelVerification: id => ipcRenderer.invoke('cancel-verification',id),
  subscribe: callback => {
    ipcRenderer.on('state', (_event, type, data) => callback(type, data));
  }
});
