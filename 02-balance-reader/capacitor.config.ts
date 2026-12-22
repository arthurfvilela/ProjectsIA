import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.artvi.balancereader',
  appName: 'BalanceReader',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
