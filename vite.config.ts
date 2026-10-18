import { defineConfig } from 'vite';

// ponytail: map bare 'three' (used by addons) to the WebGPU build so the bundle carries one copy of three
export default defineConfig({
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  build: { target: 'es2022' },
});
