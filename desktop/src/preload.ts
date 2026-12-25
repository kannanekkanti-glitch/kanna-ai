import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('kannaDesktop', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
});
