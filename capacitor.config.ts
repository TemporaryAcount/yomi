import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.yomi.reader',
  appName: 'Yomi',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    cleartext: true,
    allowNavigation: [
      '192.168.68.65',
      '*.workers.dev',
      'yomi-ai-worker.rashidirogers.workers.dev',
    ],
  },
  plugins: {
    CapacitorUpdater: {
      autoUpdate: false,
    },
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#0F1015',
    },
  },
};

export default config;
