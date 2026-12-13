'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  saveVideo: (data, ext) => ipcRenderer.invoke('save-video', data, ext),
  info: () => ipcRenderer.invoke('app-info')
});
