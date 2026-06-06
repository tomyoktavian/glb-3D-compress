declare module 'draco3dgltf' {
  interface ModuleOptions {
    locateFile?: (path: string, prefix?: string) => string
    wasmBinary?: ArrayBuffer | Uint8Array
  }
  // The encoder/decoder modules expose the Draco WASM API consumed by
  // @gltf-transform; we only need to register them, so `unknown` is enough.
  const draco3d: {
    createEncoderModule(options?: ModuleOptions): Promise<unknown>
    createDecoderModule(options?: ModuleOptions): Promise<unknown>
  }
  export default draco3d
}
