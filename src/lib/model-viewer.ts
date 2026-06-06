import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

export const VIEWER_BG = { dark: 0x0e1018, light: 0xe6eaf2 }

/** Serializable camera pose, passed between linked viewers. */
export interface CameraState {
  position: [number, number, number]
  target: [number, number, number]
}

export class ModelViewer {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private loader: GLTFLoader
  private model: THREE.Object3D | null = null
  private animId = 0
  private onChange: (() => void) | null = null
  private suppressChange = false

  constructor(canvas: HTMLCanvasElement, bg: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(bg)

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 200)
    this.camera.position.set(1.8, 1.2, 1.8)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.autoRotate = true
    this.controls.autoRotateSpeed = 1.2
    this.controls.addEventListener('change', () => {
      if (!this.suppressChange) this.onChange?.()
    })

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()

    const key = new THREE.DirectionalLight(0xffffff, 1.4)
    key.position.set(3, 5, 2)
    this.scene.add(key)
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35))

    const draco = new DRACOLoader()
    draco.setDecoderPath('/draco/')
    const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(this.renderer)
    this.loader = new GLTFLoader()
    this.loader.setDRACOLoader(draco)
    this.loader.setKTX2Loader(ktx2)

    this.animate = this.animate.bind(this)
    this.animate()
  }

  setBackground(bg: number) {
    this.scene.background = new THREE.Color(bg)
  }

  /** Start/stop the idle auto-rotation. */
  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on
  }

  /** Register a callback fired whenever the camera moves (for linked views). */
  setChangeHandler(cb: (() => void) | null) {
    this.onChange = cb
  }

  getCameraState(): CameraState {
    return {
      position: this.camera.position.toArray() as [number, number, number],
      target: this.controls.target.toArray() as [number, number, number],
    }
  }

  /** Apply another viewer's pose without re-triggering the change handler. */
  applyCameraState(s: CameraState) {
    this.suppressChange = true
    const wasAutoRotate = this.controls.autoRotate
    this.controls.autoRotate = false
    this.camera.position.fromArray(s.position)
    this.controls.target.fromArray(s.target)
    this.controls.update()
    this.controls.autoRotate = wasAutoRotate
    this.suppressChange = false
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  clear() {
    if (!this.model) return
    this.scene.remove(this.model)
    this.model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        mats.forEach((m) => m.dispose())
      }
    })
    this.model = null
  }

  async loadUrl(url: string) {
    this.clear()
    const gltf = await this.loader.loadAsync(url)
    this.model = gltf.scene
    this.frameModel(this.model)
    this.scene.add(this.model)
  }

  private frameModel(object: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(object)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, size.z)
    const dist = maxDim * 1.8
    object.position.sub(center)
    this.camera.position.set(dist * 0.7, dist * 0.55, dist * 0.7)
    this.controls.target.set(0, 0, 0)
    this.controls.update()
  }

  private animate() {
    this.animId = requestAnimationFrame(this.animate)
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    cancelAnimationFrame(this.animId)
    this.clear()
    this.renderer.dispose()
  }
}
