const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld(
  "nexroute",
  Object.freeze({
    getPlans: () => ipcRenderer.invoke("plans:list"),
    createPlan: (input) => ipcRenderer.invoke("plans:create", input),
    deletePlan: (planId) => ipcRenderer.invoke("plans:delete", planId),
    getProviderStatuses: () => ipcRenderer.invoke("providers:status"),
    saveProviderKey: (input) => ipcRenderer.invoke("providers:key-save", input),
    removeProviderKey: (provider) => ipcRenderer.invoke("providers:key-remove", provider),
    openProviderKeyPage: (provider) => ipcRenderer.invoke("providers:open-key-page", provider),
  }),
);
