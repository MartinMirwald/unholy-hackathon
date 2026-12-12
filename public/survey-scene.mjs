import * as THREE from 'three'
import { OrbitControls } from '/vendor/OrbitControls.js'
import { deviceState } from './survey-model.mjs'

export function mountSurveyScene(container, { floor, devices, selectedRoom, selectedDevice, showChecks, onSelect }) {
  if (!floor?.rooms.length) return () => {}
  let renderer
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) }
  catch { container.classList.add('no-webgl'); container.querySelector('.scene-help').textContent = '3D is unavailable on this device. All rooms and devices are available in the list below.'; return () => {} }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  container.prepend(renderer.domElement)
  renderer.domElement.setAttribute('aria-label', 'Rotatable schematic room model. Use the room list for keyboard navigation.')
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(39, 1, .1, 100)
  camera.position.set(13, 16, 18)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0, 0)
  controls.enableDamping = true
  controls.minDistance = 10; controls.maxDistance = 75
  controls.maxPolarAngle = Math.PI / 2.2
  controls.minPolarAngle = .1
  controls.update()
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c5db, 2.8))
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.position.set(-8, 16, 7); scene.add(sun)
  const base = new THREE.Mesh(new THREE.BoxGeometry(16.6, .15, 16.6), new THREE.MeshStandardMaterial({ color: '#e2e7ef', roughness: 1 }))
  base.position.y = -.15; scene.add(base)
  const labels = []
  const label = (text, position, className, selection) => {
    const element = document.createElement('button')
    element.type = 'button'; element.className = 'scene-label ' + className
    element.textContent = text
    element.addEventListener('click', event => { event.stopPropagation(); onSelect(selection) })
    container.append(element)
    labels.push({ element, position })
  }
  const material = color => new THREE.MeshStandardMaterial({ color, roughness: .9 })
  for (const room of floor.rooms) {
    const w = room.width * .16, d = room.depth * .16
    const x = (room.x + room.width / 2 - 50) * .16, z = (room.y + room.depth / 2 - 50) * .16
    const selected = room.id === selectedRoom
    const complete = room.walk === 'visited'
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w - .04, .16, d - .04), material(selected ? '#bad0ff' : complete ? '#d5e7dc' : '#edf0f6'))
    mesh.position.set(x, 0, z); scene.add(mesh)
    // Low cutaway walls keep markers visible from a phone-sized view.
    for (const [ww, dd, xx, zz] of [[w,.07,x,z-d/2],[.07,d,x-w/2,z]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, .85, dd), material('#ffffff'))
      wall.position.set(xx, .48, zz); scene.add(wall)
    }
    label(room.name, new THREE.Vector3(x, .15, z), selected ? 'selected' : '', { roomId: room.id })
    for (const device of devices.filter(item => item.roomId === room.id)) {
      const dx = (room.x + device.x * room.width - 50) * .16, dz = (room.y + device.y * room.depth - 50) * .16
      const status = showChecks ? deviceState(device) : 'pending'
      const color = device.id === selectedDevice ? '#134acf' : status === 'complete' ? '#209262' : status === 'retake' ? '#d75555' : '#2864f5'
      const marker = new THREE.Mesh(new THREE.BoxGeometry(.32, .65, .18), material(color))
      marker.position.set(dx, .45, dz); scene.add(marker)
      label('↯ ' + device.name, new THREE.Vector3(dx, 1.1, dz), 'device ' + status, { roomId: room.id, deviceId: device.id })
    }
  }
  const resize = () => {
    const { width, height } = container.getBoundingClientRect()
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height; camera.updateProjectionMatrix()
    camera.position.sub(controls.target).normalize().multiplyScalar(Math.max(32, 12 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.min(1, camera.aspect))).add(controls.target)
    controls.update()
  }
  const observer = new ResizeObserver(resize); observer.observe(container); resize()
  const vector = new THREE.Vector3()
  let frame
  const draw = () => {
    frame = requestAnimationFrame(draw)
    controls.update(); renderer.render(scene, camera)
    for (const { element, position } of labels) {
      vector.copy(position).project(camera)
      element.style.left = ((vector.x + 1) / 2 * container.clientWidth) + 'px'
      element.style.top = ((1 - vector.y) / 2 * container.clientHeight) + 'px'
      element.hidden = vector.z > 1 || Math.abs(vector.x) > 1 || Math.abs(vector.y) > 1
    }
  }
  draw()
  return () => {
    cancelAnimationFrame(frame); observer.disconnect(); controls.dispose()
    scene.traverse(object => { object.geometry?.dispose(); if (object.material) object.material.dispose() })
    renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    labels.forEach(({ element }) => element.remove())
  }
}
