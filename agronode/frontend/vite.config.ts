import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  preview: {
    // Lets other computers on the local network open the dashboard by its nip.io address.
    allowedHosts: ['.nip.io'],
  },
})
