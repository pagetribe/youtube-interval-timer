import path from 'path';
import react from '@vitejs/plugin-react'; // Make sure the React plugin is imported
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      // 1. Add this line for GitHub Pages
      base: '/youtube-interval-timer/',
      
      

      // 2. Make sure your plugins are here
      plugins: [
        react(),
        VitePWA({
          registerType: 'autoUpdate',
          includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
          manifest: {
            name: 'YouTube Interval Timer',
            short_name: 'YT Timer',
            description: 'An interval timer for YouTube videos.',
            theme_color: '#ffffff',
            display: 'standalone',
            start_url: '.',
            icons: [
              {
                src: 'pwa-192x192.png',
                sizes: '192x192',
                type: 'image/png'
              },
              {
                src: 'pwa-512x512.png',
                sizes: '512x512',
                type: 'image/png'
              }
            ]
          }
        })
      ], 
      
      
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});