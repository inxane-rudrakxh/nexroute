const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld(
  "nexroute",
  Object.freeze({
    signUp: (credentials) => ipcRenderer.invoke("account:signup", credentials),
    signIn: (credentials) => ipcRenderer.invoke("account:login", credentials),
    signOut: () => ipcRenderer.invoke("account:logout"),
    deleteAccount: (password) => ipcRenderer.invoke("account:delete", password),
    getAccount: () => ipcRenderer.invoke("account:current"),
    getPlans: () => ipcRenderer.invoke("plans:list"),
    createPlan: (input) => ipcRenderer.invoke("plans:create", input),
    deletePlan: (planId) => ipcRenderer.invoke("plans:delete", planId),
    getToolCatalog: () => ipcRenderer.invoke("tools:catalog"),
    getToolProfiles: () => ipcRenderer.invoke("tools:profiles"),
    saveToolProfile: (input) => ipcRenderer.invoke("tools:profile-save", input),
    deleteToolProfile: (toolId) => ipcRenderer.invoke("tools:profile-delete", toolId),
    getSettings: () => ipcRenderer.invoke("settings:get"),
    saveSettings: (preferences) => ipcRenderer.invoke("settings:save", preferences),
  }),
);
