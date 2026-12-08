/**
 * 首屏 3D 粒子系统 —— 复刻 nobook.com 首页实现
 *
 * 机制（与原站一致）：
 *   1. 每个模型采样成 N 个点，作为 aPos0..aPos4 顶点属性；
 *   2. uFromIndex / uToIndex / uProgress 三个 uniform 驱动 morph：
 *        0 → 0.48  从当前模型爆散到 aScatter 散点
 *        0.48 → 1  从散点收拢到目标模型
 *   3. 每帧把模型 rotation（欧拉角插值）+ 绕 Y 轴自转 合成到 group 四元数；
 *   4. 星云层独立 shader，固定白色；
 *   5. 鼠标在 NDC 空间做粒子斥力，滚动时相机推近 + 粒子向外散开。
 *
 * 可调参数：
 *   COUNT                  粒子总数（桌面 55000 / 移动 32000）
 *   CONFIG.holdTime        每个模型停留秒数
 *   CONFIG.transitionTime  过渡秒数
 *   MODELS[i].colorA/colorB/pointSize/scale/autoRotate ...
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'


const COUNT = window.innerWidth < 700 ? 32000 : 55000

/* ---------------- 全局配置（对应原站 /particle-settings.json） ---------------- */
const CONFIG = {
  autoPlay: true,
  holdTime: 7,
  transitionTime: 2.2,
  nebulaCount: 1500,
  nebulaRotationSpeed: 2,
  nebulaFollowModelColors: false,
  nebulaColorA: '#ffffff',
  nebulaColorB: '#eef3ff'
}

/* ---------------- 模型清单（顺序 = 播放顺序） ---------------- */
const MODELS = [
  // 太阳系（全真彩色）
  {
    id: 'place-holder',
    label: '太阳系',
    colorA: '#ffd166',
    colorB: '#60a5fa',
    pointSize: 1.5,
    opacity: 0.94,
    scale: 1.248,
    positionX: 1.32,
    positionY: 0,
    positionZ: 0,
    rotationX: 52,
    rotationY: -2,
    rotationZ: 26,
    autoRotate: 12,
    motionSpeed: 1,
    spread: 0
  },
  // 磁铁 + 磁感线
  {
    id: 'light-bulb',
    label: '磁感线',
    colorA: '#60a5fa',
    colorB: '#ffffff',
    pointSize: 1.6,
    opacity: 0.92,
    scale: 1.196,
    positionX: 1.25,
    positionY: 0,
    positionZ: 0,
    rotationX: 18,
    rotationY: 15,
    rotationZ: -8,
    autoRotate: 16,
    motionSpeed: 1,
    spread: 0
  },
  // C60 富勒烯（GLB 表面采样）
  {
    id: 'round-bottom-flask',
    label: 'C60 富勒烯',
    path: 'assets/nb/models/fullerene-c60-ball-stick.glb',
    surfaceSampling: true,
    colorA: '#6678f4',
    colorB: '#d4c8ff',
    pointSize: 1.8,
    opacity: 0.88,
    scale: 0.79,
    positionX: 1.1,
    positionY: 0,
    positionZ: 0,
    rotationX: 11,
    rotationY: 0,
    rotationZ: 31,
    autoRotate: 16,
    motionSpeed: 1,
    spread: 0
  },
  // DNA 双螺旋（GLB 顶点采样）
  {
    id: 'chromosome',
    label: 'DNA 双螺旋',
    path: 'assets/nb/models/DNA.glb',
    colorA: '#52f588',
    colorB: '#e0ffea',
    pointSize: 1.8,
    opacity: 0.95,
    scale: 1.05,
    positionX: 1.1,
    positionY: 0,
    positionZ: 0,
    rotationX: 0,
    rotationY: 0,
    rotationZ: -16,
    autoRotate: 18,
    motionSpeed: 1,
    spread: 0
  }
]

/* ---------------- 工具 ---------------- */
const TAU = Math.PI * 2
const clamp = (v, a, b) => Math.min(Math.max(v, a), b)
const lerp = (a, b, t) => a + (b - a) * t
const smoothstep = (t) => t * t * (3 - 2 * t)

function rng(seed) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296)
}

const tmpColor = new THREE.Color()
const tmpColor2 = new THREE.Color()
function mixHex(a, b, t, out = tmpColor) {
  tmpColor2.set(b)
  return out.set(a).lerp(tmpColor2, clamp(t, 0, 1))
}

/** 收集器：把点与颜色推进扁平数组，最后统一归一化 + 重采样到 COUNT */
function createBuilder() {
  const pos = []
  const col = []
  return {
    pos,
    col,
    point(x, y, z, c) {
      pos.push(x, y, z)
      col.push(c.r, c.g, c.b)
    },
    /** 球面均匀采样 */
    sphere(cx, cy, cz, r, n, colorFn, rand = Math.random) {
      for (let i = 0; i < n; i++) {
        const u = rand() * 2 - 1
        const th = rand() * TAU
        const s = Math.sqrt(1 - u * u)
        const nx = Math.cos(th) * s
        const ny = u
        const nz = Math.sin(th) * s
        const c = colorFn(nx, ny, nz, nx * r, ny * r, nz * r)
        pos.push(cx + nx * r, cy + ny * r, cz + nz * r)
        col.push(c.r, c.g, c.b)
      }
    }
  }
}

/* ---------------- 模型 1：太阳系（全真彩色） ---------------- */
const PLANETS = [
  { name: 'mercury', orbit: 0.95, r: 0.09, az: 2.85, w: 4 },
  { name: 'venus', orbit: 1.5, r: 0.16, az: 0.85, w: 5 },
  { name: 'earth', orbit: 2.15, r: 0.22, az: 5.25, w: 9, moon: true },
  { name: 'mars', orbit: 2.8, r: 0.15, az: 3.75, w: 6 },
  { name: 'jupiter', orbit: 4.25, r: 0.38, az: 1.15, w: 10 },
  { name: 'saturn', orbit: 5.15, r: 0.32, az: 0.2, w: 8, rings: true },
  { name: 'uranus', orbit: 5.95, r: 0.22, az: 2.35, w: 6 },
  { name: 'neptune', orbit: 6.75, r: 0.21, az: 4.45, w: 6 }
]

function planetColor(name) {
  switch (name) {
    case 'mercury':
      return (nx, ny, nz, px, py) => mixHex('#94a3b8', '#cbd5e1', (0.5 + 0.5 * Math.sin(px * 25 + py * 20)) * 0.4)
    case 'venus':
      return (nx, ny, nz, px, py) => mixHex('#fef08a', '#fde047', (0.5 + 0.5 * Math.sin(py * 16)) * 0.35)
    case 'earth':
      return (nx, ny, nz) => {
        const lat = Math.asin(clamp(ny, -1, 1))
        const lon = Math.atan2(nz, nx)
        const land = Math.sin(lon * 4 + Math.sin(lat * 5) * 1.4) * Math.cos(lat * 2.8)
        const cloud = Math.sin(lon * 6.5 - lat * 4.5) * Math.sin(lat * 3.8 + lon * 1.8)
        if (Math.abs(lat) > 1.25) return tmpColor.set('#f0fdfa')
        if (cloud > 0.4) return tmpColor.set('#ffffff')
        if (land > 0.16) return tmpColor.set('#10b981')
        return tmpColor.set('#1d4ed8')
      }
    case 'mars':
      return (nx, ny, nz) => {
        if (Math.abs(ny) > 0.9) return tmpColor.set('#ffffff')
        const p = 0.5 + 0.5 * Math.sin(nx * 14 + nz * 14)
        return p > 0.62 ? tmpColor.set('#f97316') : mixHex('#ef4444', '#dc2626', p)
      }
    case 'jupiter':
      return (nx, ny) => {
        const p = Math.sin(ny * 16)
        return tmpColor.set(p > 0.55 ? '#f59e0b' : p > 0.05 ? '#d97706' : p > -0.45 ? '#fef3c7' : '#b45309')
      }
    case 'saturn':
      return (nx, ny, nz, px, py) => mixHex('#fcd34d', '#eab308', (0.5 + 0.5 * Math.sin(py * 14)) * 0.3)
    case 'uranus':
      return (nx, ny, nz, px, py) => mixHex('#22d3ee', '#06b6d4', (0.5 + 0.5 * Math.sin(py * 10)) * 0.3)
    default:
      return (nx, ny, nz, px, py) => mixHex('#2563eb', '#1d4ed8', (0.5 + 0.5 * Math.sin(py * 12)) * 0.3)
  }
}

function buildSolarModel() {
  const b = createBuilder()
  const rand = rng(9021)

  // 太阳：内核 / 本体 / 光晕
  b.sphere(0, 0, 0, 0.36, 2600, () => mixHex('#fffdf0', '#fef08a', 0.5), rand)
  b.sphere(0, 0, 0, 0.5, 3600, (nx, ny) => {
    const k = clamp(0.5 + Math.sin(nx * 14) * Math.cos(ny * 14) * 0.2, 0, 1)
    return k > 0.7 ? mixHex('#ffb703', '#fff7cc', (k - 0.7) / 0.3) : mixHex('#fb8500', '#ffb703', k / 0.7)
  }, rand)
  b.sphere(0, 0, 0, 0.59, 1600, (nx, ny) => mixHex('#ffa200', '#ff7700', 0.5 + 0.5 * Math.sin(ny * 8)), rand)

  // 太阳耀斑射线
  for (let i = 0; i < 72; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / 72)
    const th = Math.PI * (1 + Math.sqrt(5)) * i
    const dx = Math.sin(phi) * Math.cos(th)
    const dy = Math.sin(phi) * Math.sin(th)
    const dz = Math.cos(phi)
    const len = 0.18 + rand() * 0.42
    for (let j = 0; j < 16; j++) {
      const t = j / 15
      const rr = 0.5 + t * len
      const jitter = (rand() - 0.5) * 0.015 * t
      const c = t < 0.4 ? mixHex('#fffae6', '#ffb703', t / 0.4) : mixHex('#ffb703', '#ff4500', (t - 0.4) / 0.6)
      b.point(dx * rr + jitter, dy * rr + jitter, dz * rr + jitter, c)
    }
  }
  // 日冕散点
  for (let i = 0; i < 600; i++) {
    const rr = 0.5 * (1.04 + rand() * 0.78)
    const th = rand() * TAU
    const u = Math.acos(rand() * 2 - 1)
    b.point(
      rr * Math.sin(u) * Math.cos(th),
      rr * Math.sin(u) * Math.sin(th),
      rr * Math.cos(u),
      rand() > 0.35 ? tmpColor.set('#ffd166') : tmpColor.set('#ff9e00')
    )
  }

  // 公转轨道虚线环（青蓝）
  PLANETS.forEach((p) => {
    const seg = Math.round(180 + p.orbit * 35)
    const per = Math.round(seg * 3.2)
    for (let i = 0; i < per; i++) {
      const a = (i / per) * TAU
      const jr = p.orbit + (rand() - 0.5) * 0.012
      const c = mixHex('#38bdf8', '#7dd3fc', (0.5 + 0.5 * Math.sin(a * 10)) * 0.35)
      b.point(Math.cos(a) * jr, (rand() - 0.5) * 0.004, Math.sin(a) * jr, c)
    }
  })

  // 行星
  PLANETS.forEach((p) => {
    const px = p.orbit * Math.cos(p.az)
    const pz = p.orbit * Math.sin(p.az)
    b.sphere(px, 0, pz, p.r, Math.round(120 * p.w), planetColor(p.name), rand)

    if (p.moon) {
      const mr = p.r * 2.3
      const ml = Math.PI * 0.32
      b.sphere(px + mr * Math.cos(ml), 0.05, pz + mr * Math.sin(ml), p.r * 0.34, 260, () => tmpColor.set('#e2e8f0'), rand)
      for (let i = 0; i <= 160; i++) {
        const a = (i / 160) * TAU
        b.point(px + mr * Math.cos(a), 0.04 * Math.sin(a), pz + mr * Math.sin(a), tmpColor.set('#93c5fd'))
      }
    }

    if (p.rings) {
      const inner = p.r * 1.35
      const outer = p.r * 2.65
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.5 + 0.42, 0.22, 0))
      const v = new THREE.Vector3()
      const cnt = 3400
      for (let i = 0; i < cnt; i++) {
        const a = rand() * TAU
        const rr = lerp(inner, outer, Math.sqrt(rand()))
        const u = (rr - inner) / (outer - inner)
        const c = u < 0.5 ? mixHex('#f1f5f9', '#ffffff', u / 0.5) : mixHex('#ffffff', '#e0f2fe', (u - 0.5) / 0.5)
        v.set(Math.cos(a) * rr, Math.sin(a) * rr, 0).applyQuaternion(q)
        b.point(px + v.x, v.y, pz + v.z, c)
      }
    }

    if (p.name === 'jupiter') {
      const a = p.r * 1.05
      for (let i = 0; i < 900; i++) {
        const u = rand() * TAU
        const vv = rand() * TAU
        const rr = a + Math.cos(vv) * 0.01
        b.point(px + Math.cos(u) * rr, Math.sin(vv) * 0.01, pz + Math.sin(u) * rr, tmpColor.set('#fbbf24'))
      }
    }
  })

  // 小行星带（火星-木星之间）
  for (let i = 0; i < 12000; i++) {
    const a = (i / 12000) * TAU + (rand() - 0.5) * 0.04
    const off = (rand() + rand() + rand() - 1.5) * 0.52
    const rr = 3.5 + off
    const y = (rand() + rand() - 1) * 0.18 * (1 - (Math.abs(off) / 0.52) * 0.5)
    const t = rand()
    const c = t > 0.7 ? tmpColor.set('#ffffff') : t > 0.55 ? tmpColor.set('#fde68a') : tmpColor.set('#93c5fd')
    b.point(rr * Math.cos(a), y, rr * Math.sin(a), c)
  }
  // 柯伊伯带（海王星之外）
  for (let i = 0; i < 3000; i++) {
    const a = (i / 3000) * TAU + (rand() - 0.5) * 0.08
    const rr = 7.35 + (rand() + rand() - 1) * 0.58
    const y = (rand() + rand() - 1) * 0.24
    const t = rand()
    const c = t > 0.6 ? tmpColor.set('#818cf8') : t > 0.3 ? tmpColor.set('#38bdf8') : tmpColor.set('#60a5fa')
    b.point(rr * Math.cos(a), y, rr * Math.sin(a), c)
  }

  return b
}

/* ---------------- 模型 2：条形磁铁 + 磁感线 ---------------- */
const MAG = {
  bodyR: 0.62,
  edgeY: 0.6175,
  halfLen: 1.2,
  loops: [
    { eq: 1.05, exit: 0.12, arch: 0.28, tube: 0.015 },
    { eq: 1.65, exit: 0.17, arch: 0.55, tube: 0.014 },
    { eq: 2.45, exit: 0.22, arch: 0.95, tube: 0.013 },
    { eq: 3.45, exit: 0.26, arch: 1.45, tube: 0.012 },
    { eq: 4.6, exit: 0.29, arch: 2.05, tube: 0.011 }
  ]
}

function buildMagnetModel() {
  const b = createBuilder()
  const rand = rng(3311)
  const { bodyR, halfLen, edgeY } = MAG

  // 磁铁本体：上下两段圆柱侧面 + 端面
  const seg = 44
  const rows = 44
  for (let n = 0; n < 2; n++) {
    const sign = n === 0 ? 1 : -1
    const y0 = sign > 0 ? 0.035 : -halfLen
    const y1 = sign > 0 ? halfLen : -0.035
    const cf = (yy) => {
      const t = clamp((Math.abs(yy) - halfLen * 0.55) / halfLen, 0, 1) * 0.4
      return sign > 0 ? mixHex('#ef4444', '#fca5a5', t) : mixHex('#2563eb', '#93c5fd', t)
    }
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * TAU
      for (let j = 0; j < rows; j++) {
        const yy = lerp(y0, y1, j / (rows - 1))
        b.point(Math.cos(a) * bodyR, yy, Math.sin(a) * bodyR, cf(yy))
      }
    }
    const capY = sign > 0 ? halfLen : -halfLen
    for (let i = 0; i < 700; i++) {
      const rr = Math.sqrt(rand()) * bodyR
      const a = rand() * TAU
      b.point(Math.cos(a) * rr, capY, Math.sin(a) * rr, sign > 0 ? tmpColor.set('#f87171') : tmpColor.set('#60a5fa'))
    }
  }
  // 四条棱柱
  const coil = 0.31
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (let j = 0; j < 220; j++) {
        const yy = lerp(-halfLen, halfLen, j / 219)
        b.point(sx * coil + (rand() - 0.5) * 0.03, yy, sz * coil + (rand() - 0.5) * 0.03, tmpColor.set('#e2e8f0'))
      }
    }
  }

  // 磁感线：16 个方位 × 5 条回路
  const AZ = 16
  for (let m = 0; m < AZ; m++) {
    const az = (m / AZ) * TAU
    const ca = Math.cos(az)
    const sa = Math.sin(az)
    for (const lp of MAG.loops) {
      const pts = []
      for (let h = 0; h <= 60; h++) {
        const g = (h / 60) * Math.PI
        const yy = edgeY * Math.cos(g) + lp.arch * Math.sin(g) * Math.cos(g)
        const v = Math.pow(Math.sin(g), 1.28)
        const rr = lp.exit + (lp.eq - lp.exit) * v
        pts.push([rr * ca, yy, rr * sa])
      }
      const innerR = lp.exit * 0.72
      for (let h = 1; h < 12; h++) {
        const yy = -edgeY + (h / 12) * 2 * edgeY
        pts.push([innerR * ca, yy, innerR * sa])
      }
      const per = 4
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i]
        const p1 = pts[i + 1]
        for (let k = 0; k < per; k++) {
          const t = k / per
          const jx = (rand() - 0.5) * lp.tube * 2
          const jy = (rand() - 0.5) * lp.tube * 2
          const jz = (rand() - 0.5) * lp.tube * 2
          const c = mixHex('#60a5fa', '#bfdbfe', 0.2 + rand() * 0.55)
          b.point(lerp(p0[0], p1[0], t) + jx, lerp(p0[1], p1[1], t) + jy, lerp(p0[2], p1[2], t) + jz, c)
        }
      }
    }
  }
  return b
}

/* ---------------- 归一化 + 重采样到 COUNT ---------------- */
function finalize(b) {
  const A = b.pos.length / 3
  const target = COUNT
  const outPos = new Float32Array(target * 3)
  const outCol = new Float32Array(target * 3)
  if (!A) return { positions: outPos, colors: outCol }

  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < A; i++) {
    const x = b.pos[i * 3], y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2]
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (z < minZ) minZ = z
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
    if (z > maxZ) maxZ = z
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const cz = (minZ + maxZ) / 2
  const size = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.001)
  const s = 4.65 / size
  const stride = A / target

  for (let i = 0; i < target; i++) {
    const k = Math.min(Math.floor(i * stride), A - 1) * 3
    outPos[i * 3] = (b.pos[k] - cx) * s
    outPos[i * 3 + 1] = (b.pos[k + 1] - cy) * s
    outPos[i * 3 + 2] = (b.pos[k + 2] - cz) * s
    outCol[i * 3] = b.col[k]
    outCol[i * 3 + 1] = b.col[k + 1]
    outCol[i * 3 + 2] = b.col[k + 2]
  }
  return { positions: outPos, colors: outCol }
}

/* 占位云（GLB 未就绪时） */
function placeholderModel(seed = 777) {
  const b = createBuilder()
  const rand = rng(seed)
  for (let i = 0; i < COUNT; i++) {
    const u = rand() * 2 - 1
    const th = rand() * TAU
    const s = Math.sqrt(1 - u * u)
    const rr = 2.3 * Math.cbrt(rand())
    b.point(Math.cos(th) * s * rr, u * rr, Math.sin(th) * s * rr, tmpColor.set('#000000'))
  }
  return b
}

/* ---------------- GLB 采样 ---------------- */
/** 三角面按面积加权采样（C60：表面采样） */
function sampleSurface(geo, count) {
  const posAttr = geo.attributes.position
  const index = geo.index
  const triCount = index ? index.count / 3 : posAttr.count / 3
  const a = new THREE.Vector3()
  const bb = new THREE.Vector3()
  const cc = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const areas = new Float32Array(triCount)
  let total = 0
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(posAttr, i0)
    bb.fromBufferAttribute(posAttr, i1)
    cc.fromBufferAttribute(posAttr, i2)
    ab.subVectors(bb, a)
    ac.subVectors(cc, a)
    const area = ab.cross(ac).length() * 0.5
    areas[t] = area
    total += area
  }
  const cum = new Float32Array(triCount)
  let run = 0
  for (let t = 0; t < triCount; t++) {
    run += areas[t]
    cum[t] = run / total
  }
  const out = new Float32Array(count * 3)
  const p = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    const r = Math.random()
    let lo = 0
    let hi = triCount - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cum[mid] < r) lo = mid + 1
      else hi = mid
    }
    const t = lo
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(posAttr, i0)
    bb.fromBufferAttribute(posAttr, i1)
    cc.fromBufferAttribute(posAttr, i2)
    let u = Math.random()
    let v = Math.random()
    if (u + v > 1) {
      u = 1 - u
      v = 1 - v
    }
    p.copy(a).addScaledVector(ab.subVectors(bb, a), u).addScaledVector(ac.subVectors(cc, a), v)
    out[i * 3] = p.x
    out[i * 3 + 1] = p.y
    out[i * 3 + 2] = p.z
  }
  return out
}

/** 顶点采样（DNA：本身就是点云网格） */
function sampleVertices(geo, count) {
  const posAttr = geo.attributes.position
  const n = posAttr.count
  const out = new Float32Array(count * 3)
  const arr = posAttr.array
  for (let i = 0; i < count; i++) {
    const k = (Math.random() * n) | 0
    out[i * 3] = arr[k * 3]
    out[i * 3 + 1] = arr[k * 3 + 1]
    out[i * 3 + 2] = arr[k * 3 + 2]
  }
  return out
}

/** 把任意点集归一化到 4.65 包围盒 */
function normalizeRaw(raw, count) {
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < count; i++) {
    const x = raw[i * 3], y = raw[i * 3 + 1], z = raw[i * 3 + 2]
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (z < minZ) minZ = z
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
    if (z > maxZ) maxZ = z
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const cz = (minZ + maxZ) / 2
  const size = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.001)
  const s = 4.65 / size
  const out = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    out[i * 3] = (raw[i * 3] - cx) * s
    out[i * 3 + 1] = (raw[i * 3 + 1] - cy) * s
    out[i * 3 + 2] = (raw[i * 3 + 2] - cz) * s
  }
  return out
}

async function buildGlbModel(def) {
  const loader = new GLTFLoader()
  const gltf = await loader.loadAsync(def.path)
  let geo = null
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((o) => {
    if (!geo && o.isMesh && o.geometry && o.geometry.attributes.position) geo = o.geometry
    if (!geo && o.isPoints && o.geometry && o.geometry.attributes.position) geo = o.geometry
  })
  if (!geo) return null
  const raw = def.surfaceSampling ? sampleSurface(geo, COUNT) : sampleVertices(geo, COUNT)
  return normalizeRaw(raw, COUNT)
}

/* ---------------- 主逻辑 ---------------- */
let cleanup = () => {}

export async function mount(stage) {
  if (!stage) return

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const hero = stage.closest('.nb-hero')

  let renderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.setClearColor(0, 0)
    stage.appendChild(renderer.domElement)
  } catch (err) {
    console.warn('WebGL init failed:', err)
    stage.closest('.hero-art')?.classList.add('is-particle-ready')
    return
  }

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 40)
  camera.position.set(0, 0, 8)

  // ---------- 几何：程序化模型 + GLB 占位同步构建 ----------
  const built = [
    finalize(buildSolarModel()),
    finalize(buildMagnetModel()),
    finalize(placeholderModel(777)),
    finalize(placeholderModel(1517))
  ]

  // ---------- 散点属性 ----------
  const Scatter = new Float32Array(COUNT * 3)
  const sr = rng(1409)
  const S = 3.1
  for (let i = 0; i < COUNT; i++) {
    let x = sr() * 2 - 1
    let y = sr() * 2 - 1
    let z = sr() * 2 - 1
    const l = Math.hypot(x, y, z) || 1
    const r = (0.35 + sr()) * S
    Scatter[i * 3] = (x / l) * r
    Scatter[i * 3 + 1] = (y / l) * r
    Scatter[i * 3 + 2] = (z / l) * r
  }
  const Phase = new Float32Array(COUNT)
  const Spread = new Float32Array(COUNT * 3)
  const pr = rng(4099)
  for (let i = 0; i < COUNT; i++) {
    Phase[i] = pr()
    let x = pr() * 2 - 1
    let y = pr() * 2 - 1
    let z = pr() * 2 - 1
    const l = Math.hypot(x, y, z) || 1
    const a = 0.2 + pr() * 0.8
    Spread[i * 3] = (x / l) * a
    Spread[i * 3 + 1] = (y / l) * a
    Spread[i * 3 + 2] = (z / l) * a
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(built[0].positions, 3))
  built.forEach((m, i) => {
    geom.setAttribute(`aPos${i}`, new THREE.BufferAttribute(m.positions, 3))
    geom.setAttribute(`aCol${i}`, new THREE.BufferAttribute(m.colors, 3))
  })
  geom.setAttribute('aScatter', new THREE.BufferAttribute(Scatter, 3))
  geom.setAttribute('aSpread', new THREE.BufferAttribute(Spread, 3))
  geom.setAttribute('aPhase', new THREE.BufferAttribute(Phase, 1))

  const uniforms = {
    uFromIndex: { value: 0 },
    uToIndex: { value: 1 },
    uProgress: { value: 0 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uPointSize: { value: 1.9 },
    uOpacity: { value: 0.95 },
    uFromSpread: { value: 0 },
    uToSpread: { value: 0 },
    uScrollDisperse: { value: 0 },
    uMouse: { value: new THREE.Vector2(2, 2) },
    uMouseActive: { value: 0 },
    uAspect: { value: 1 },
    uRepelRadius: { value: 0.35 },
    uRepelStrength: { value: 0.03 },
    uColorA: { value: new THREE.Color('#b9c8ff') },
    uColorB: { value: new THREE.Color('#ffffff') }
  }

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aPos0;
      attribute vec3 aPos1;
      attribute vec3 aPos2;
      attribute vec3 aPos3;
      attribute vec3 aPos4;
      attribute vec3 aCol0;
      attribute vec3 aCol1;
      attribute vec3 aCol2;
      attribute vec3 aCol3;
      attribute vec3 aCol4;
      attribute vec3 aScatter;
      attribute vec3 aSpread;
      attribute float aPhase;
      uniform int uFromIndex;
      uniform int uToIndex;
      uniform float uProgress;
      uniform float uPixelRatio;
      uniform float uPointSize;
      uniform float uFromSpread;
      uniform float uToSpread;
      uniform float uScrollDisperse;
      uniform vec2 uMouse;
      uniform float uMouseActive;
      uniform float uAspect;
      uniform float uRepelRadius;
      uniform float uRepelStrength;
      varying float vDepth;
      varying float vPhase;
      varying vec3 vCustomColor;
      varying float vCustomWeight;

      float ease(float value) { return value * value * (3.0 - 2.0 * value); }

      vec3 getModelPos(int idx) {
        if (idx == 0) return aPos0;
        if (idx == 1) return aPos1;
        if (idx == 2) return aPos2;
        if (idx == 3) return aPos3;
        return aPos4;
      }

      vec3 getModelCol(int idx) {
        if (idx == 0) return aCol0;
        if (idx == 1) return aCol1;
        if (idx == 2) return aCol2;
        if (idx == 3) return aCol3;
        return aCol4;
      }

      void main() {
        float outward = ease(clamp(uProgress / 0.48, 0.0, 1.0));
        float inward = ease(clamp((uProgress - 0.48) / 0.52, 0.0, 1.0));
        vec3 rawFrom = getModelPos(uFromIndex);
        vec3 rawTo = getModelPos(uToIndex);
        vec3 fromModel = rawFrom + aSpread * uFromSpread;
        vec3 targetModel = rawTo + aSpread * uToSpread;
        vec3 scatterPoint = mix(fromModel, targetModel, 0.5) + aScatter;
        vec3 dispersed = mix(fromModel, scatterPoint, outward);
        vec3 transformed = mix(dispersed, targetModel, inward);
        transformed = mix(transformed, scatterPoint, uScrollDisperse);
        vec4 viewPosition = modelViewMatrix * vec4(transformed, 1.0);
        vec4 clipPosition = projectionMatrix * viewPosition;
        vec2 particleNdc = clipPosition.xy / clipPosition.w;
        vec2 mouseDelta = particleNdc - uMouse;
        vec2 correctedDelta = vec2(mouseDelta.x * uAspect, mouseDelta.y);
        float mouseDistance = length(correctedDelta);
        float repelAmount = (1.0 - smoothstep(0.0, uRepelRadius, mouseDistance)) * uMouseActive;
        vec2 repelDirection = correctedDelta / max(mouseDistance, 0.0001);
        repelDirection.x /= uAspect;
        clipPosition.xy += repelDirection * repelAmount * uRepelStrength * clipPosition.w;
        gl_Position = clipPosition;
        gl_PointSize = clamp(uPointSize * uPixelRatio * (7.5 / -viewPosition.z), 0.6, 10.0);
        vDepth = clamp(1.2 - abs(transformed.z) * 0.18, 0.35, 1.0);
        vPhase = aPhase;

        vec3 fromCol = getModelCol(uFromIndex);
        vec3 toCol = getModelCol(uToIndex);
        float fromHas = step(0.01, length(fromCol));
        float toHas = step(0.01, length(toCol));
        float transitionEased = ease(clamp(uProgress, 0.0, 1.0));
        vCustomWeight = mix(fromHas, toHas, transitionEased);
        if (fromHas > 0.5 && toHas > 0.5) {
          vCustomColor = mix(fromCol, toCol, transitionEased);
        } else if (toHas > 0.5) {
          vCustomColor = toCol;
        } else {
          vCustomColor = fromCol;
        }
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uOpacity;
      varying float vDepth;
      varying float vPhase;
      varying vec3 vCustomColor;
      varying float vCustomWeight;

      void main() {
        vec2 center = gl_PointCoord - 0.5;
        float distanceToCenter = length(center);
        if (distanceToCenter > 0.5) discard;
        float alpha = smoothstep(0.5, 0.08, distanceToCenter) * (0.48 + vPhase * 0.42) * vDepth * uOpacity;
        vec3 uniformColor = mix(uColorA, uColorB, vPhase * 0.72 + 0.12);
        vec3 vibrantCustom = vCustomColor * (0.84 + vPhase * 0.32);
        vec3 color = mix(uniformColor, vibrantCustom, vCustomWeight);
        gl_FragColor = vec4(color, alpha);
      }
    `
  })

  const points = new THREE.Points(geom, material)
  points.frustumCulled = false
  points.renderOrder = 1

  // ---------- 星云层 ----------
  const nebulaMax = 18000
  const narrow = window.innerWidth < 700
  const nbPos = new Float32Array(nebulaMax * 3)
  const nbPhase = new Float32Array(nebulaMax)
  const nbTone = new Float32Array(nebulaMax)
  const nr = rng(8123)
  const M = narrow ? 5.6 : 7.2
  for (let i = 0; i < nebulaMax; i++) {
    const p = nr() * TAU
    const u = nr() * 2 - 1
    const s = Math.sqrt(1 - u * u)
    const d = M * Math.cbrt(nr())
    nbPos[i * 3] = Math.cos(p) * s * d
    nbPos[i * 3 + 1] = Math.sin(p) * s * d
    nbPos[i * 3 + 2] = u * d
    nbPhase[i] = nr()
    nbTone[i] = nr()
  }
  const nbGeom = new THREE.BufferGeometry()
  nbGeom.setAttribute('position', new THREE.BufferAttribute(nbPos, 3))
  nbGeom.setAttribute('aPhase', new THREE.BufferAttribute(nbPhase, 1))
  nbGeom.setAttribute('aTone', new THREE.BufferAttribute(nbTone, 1))

  const nebulaUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uColorA: { value: new THREE.Color('#7284ff') },
    uColorB: { value: new THREE.Color('#ddd2ff') },
    uOpacity: { value: narrow ? 0.46 : 0.68 }
  }
  const nebulaMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: nebulaUniforms,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aTone;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vPhase;
      varying float vTone;
      varying float vPulse;

      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewPosition;
        vPhase = aPhase;
        vTone = aTone;
        vPulse = 0.84 + sin(uTime * 0.34 + aPhase * 18.84956) * 0.16;
        float rareStar = pow(aPhase, 9.0);
        float size = mix(2.1, 5.6, aPhase) + rareStar * 8.8;
        gl_PointSize = clamp(size * vPulse * uPixelRatio * (7.5 / -viewPosition.z), 0.8, 16.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uOpacity;
      varying float vPhase;
      varying float vTone;
      varying float vPulse;

      void main() {
        float distanceToCenter = length(gl_PointCoord - 0.5);
        if (distanceToCenter > 0.5) discard;
        float halo = pow(1.0 - smoothstep(0.0, 0.5, distanceToCenter), 2.2);
        float core = 1.0 - smoothstep(0.0, 0.12, distanceToCenter);
        vec3 color = mix(uColorA, uColorB, smoothstep(0.15, 0.82, vTone));
        float alpha = (halo * 0.34 + core * 0.66) * uOpacity * (0.5 + vPulse * 0.5) * (0.62 + vPhase * 0.38);
        gl_FragColor = vec4(color, alpha);
      }
    `
  })
  const nebula = new THREE.Points(nbGeom, nebulaMat)
  nebula.frustumCulled = false
  nebula.renderOrder = 0
  nebula.scale.setScalar(narrow ? 0.66 : 0.78)

  const group = new THREE.Group()
  group.add(nebula, points)
  scene.add(group)

  // ---------- 状态 ----------
  let fromIdx = 0
  let toIdx = 1
  let progress = 0
  let transitioning = false
  let holdStart = performance.now()
  let transStart = 0
  let spinAngle = 0
  let nebulaAngle = 0
  let mouseActive = 0
  let disperse = 0
  let disperseTarget = 0
  let camProgress = 0
  let camTarget = 0
  let disposed = false

  const nebulaBaseOpacity = nebulaUniforms.uOpacity.value
  const fromEuler = new THREE.Euler(0, 0, 0, 'XYZ')
  const qFrom = new THREE.Quaternion()
  const qSpin = new THREE.Quaternion()
  const yAxis = new THREE.Vector3(0, 1, 0)
  const cA = new THREE.Color()
  const cB = new THREE.Color()

  stage.dataset.model = MODELS[fromIdx].id

  function updateModelUniforms(t, ee) {
    const A = MODELS[fromIdx]
    const B = MODELS[toIdx]
    const isNarrow = stage.clientWidth < 700
    group.position.set(
      lerp(A.positionX, B.positionX, ee) + (isNarrow ? -1.05 : 0),
      lerp(A.positionY, B.positionY, ee),
      lerp(A.positionZ, B.positionZ, ee)
    )
    group.scale.setScalar(lerp(A.scale, B.scale, ee))
    camera.position.z = lerp(8, 4.65, camProgress)

    uniforms.uPointSize.value = lerp(A.pointSize, B.pointSize, ee)
    const fade = lerp(1, 0, disperse)
    uniforms.uOpacity.value = lerp(A.opacity, B.opacity, ee) * fade
    nebulaUniforms.uOpacity.value = nebulaBaseOpacity * fade

    uniforms.uFromSpread.value = A.spread
    uniforms.uToSpread.value = B.spread

    cA.set(A.colorA)
    cB.set(B.colorA)
    uniforms.uColorA.value.copy(cA.lerp(cB, ee))
    cA.set(A.colorB)
    cB.set(B.colorB)
    uniforms.uColorB.value.copy(cA.lerp(cB, ee))

    if (CONFIG.nebulaFollowModelColors) {
      nebulaUniforms.uColorA.value.copy(uniforms.uColorA.value)
      nebulaUniforms.uColorB.value.copy(uniforms.uColorB.value)
    } else {
      nebulaUniforms.uColorA.value.set(CONFIG.nebulaColorA)
      nebulaUniforms.uColorB.value.set(CONFIG.nebulaColorB)
    }
    nebulaUniforms.uTime.value = reduced ? 0 : t / 1000
  }

  let lastTime = performance.now()
  let emaDt = 1 / 60

  function resize() {
    const w = stage.clientWidth
    const h = stage.clientHeight
    if (!w || !h) return
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    uniforms.uPixelRatio.value = renderer.getPixelRatio()
    uniforms.uAspect.value = w / h
    nebulaUniforms.uPixelRatio.value = renderer.getPixelRatio()
  }
  resize()

  function onPointerMove(e) {
    if (e.pointerType === 'touch') return
    const rect = stage.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    uniforms.uMouse.value.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    )
    mouseActive = 1
  }
  function onPointerLeave() {
    mouseActive = 0
  }
  if (hero && !reduced) {
    hero.addEventListener('pointermove', onPointerMove, { passive: true })
    hero.addEventListener('pointerleave', onPointerLeave, { passive: true })
  }
  window.addEventListener('resize', resize, { passive: true })

  // 滚动进度：相机推近 + 粒子散开
  function readScroll() {
    const sceneEl = document.querySelector('.scroll-scene')
    if (!sceneEl) return
    const total = Math.max(sceneEl.offsetHeight - window.innerHeight, 1)
    const scrolled = clamp(-sceneEl.getBoundingClientRect().top, 0, total)
    const p = scrolled / total
    camTarget = clamp(p * 1.9, 0, 1)
    disperseTarget = clamp((p - 0.08) / 0.42, 0, 1)
  }
  readScroll()
  window.addEventListener('scroll', readScroll, { passive: true })

  // 原站把 is-particle-ready 加在 .hero-art 上，CSS 才把舞台 opacity 提到 1
  stage.closest('.hero-art')?.classList.add('is-particle-ready')

  const nebulaDraw = Math.round(CONFIG.nebulaCount * (narrow ? 0.5 : 1))
  nebula.geometry.setDrawRange(0, Math.min(nebulaDraw, nebulaMax))

  function frame(now) {
    if (disposed) return
    const rawDt = Math.min(Math.max(now - lastTime, 0) / 1000, 0.033)
    lastTime = now
    if (rawDt > 0.001) emaDt += (rawDt - emaDt) * 0.12
    const dt = emaDt

    // 自动播放：停留 → 过渡 → 下一个
    if (!reduced && CONFIG.autoPlay) {
      if (!transitioning && now - holdStart >= CONFIG.holdTime * 1000) {
        transitioning = true
        transStart = now
      }
      if (transitioning) {
        const dur = Math.max(CONFIG.transitionTime * 1000, 100)
        progress = Math.min((now - transStart) / dur, 1)
        uniforms.uProgress.value = progress
        if (progress >= 1) {
          fromIdx = toIdx
          toIdx = (fromIdx + 1) % MODELS.length
          uniforms.uFromIndex.value = fromIdx
          uniforms.uToIndex.value = toIdx
          uniforms.uProgress.value = 0
          progress = 0
          transitioning = false
          holdStart = now
          stage.dataset.model = MODELS[fromIdx].id
        }
      }
    }

    camProgress += (camTarget - camProgress) * 0.08
    disperse += (disperseTarget - disperse) * 0.1

    const ee = smoothstep(clamp(progress, 0, 1))
    if (!reduced) {
      const A = MODELS[fromIdx]
      const B = MODELS[toIdx]
      spinAngle += THREE.MathUtils.degToRad(lerp(A.autoRotate, B.autoRotate, ee) * lerp(A.motionSpeed, B.motionSpeed, ee)) * dt
      nebulaAngle += THREE.MathUtils.degToRad(CONFIG.nebulaRotationSpeed) * dt
      fromEuler.set(
        THREE.MathUtils.degToRad(lerp(A.rotationX, B.rotationX, ee)),
        THREE.MathUtils.degToRad(lerp(A.rotationY, B.rotationY, ee)),
        THREE.MathUtils.degToRad(lerp(A.rotationZ, B.rotationZ, ee)),
        'XYZ'
      )
      qFrom.setFromEuler(fromEuler)
      qSpin.setFromAxisAngle(yAxis, spinAngle)
      group.quaternion.copy(qFrom).multiply(qSpin)
      nebula.rotation.set(0, nebulaAngle, 0)
    }

    uniforms.uMouseActive.value = lerp(uniforms.uMouseActive.value, mouseActive, 0.14)
    uniforms.uScrollDisperse.value = disperse
    updateModelUniforms(now, ee)
    renderer.render(scene, camera)
    raf = requestAnimationFrame(frame)
  }

  let raf = requestAnimationFrame(frame)

  cleanup = () => {
    disposed = true
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', resize)
    window.removeEventListener('scroll', readScroll)
    if (hero) {
      hero.removeEventListener('pointermove', onPointerMove)
      hero.removeEventListener('pointerleave', onPointerLeave)
    }
    geom.dispose()
    material.dispose()
    nbGeom.dispose()
    nebulaMat.dispose()
    renderer.dispose()
    if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement)
  }

  // ---------- GLB 模型异步替换（C60 / DNA） ----------
  for (let i = 2; i < MODELS.length; i++) {
    const def = MODELS[i]
    if (!def.path) continue
    buildGlbModel(def)
      .then((positions) => {
        if (disposed || !positions) return
        const attr = geom.getAttribute(`aPos${i}`)
        attr.array.set(positions)
        attr.needsUpdate = true
        const cattr = geom.getAttribute(`aCol${i}`)
        cattr.array.fill(0)
        cattr.needsUpdate = true
      })
      .catch((err) => console.warn(`[particles] ${def.id} 加载失败`, err.message))
  }
  return function destroy() {
    cleanup()
    cleanup = () => {}
  }
}