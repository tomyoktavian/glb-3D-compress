// Empty stand-in for Node built-ins (`fs`, `path`) referenced only by the
// Node-only branch of the draco3dgltf WASM glue. In the browser that branch is
// never executed (it detects `process.versions.node`), so an empty object is
// enough to keep the bundler happy.
export default {}
