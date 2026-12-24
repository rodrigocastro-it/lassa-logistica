import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Versão do sistema = "version" do package.json (histórico no CHANGELOG.md).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
    plugins: [react()],
    define: { __VERSAO__: JSON.stringify(version) },
    server: {
        host: true,
        port: 5173
    }
});
