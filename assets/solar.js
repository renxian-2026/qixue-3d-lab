/* ============================================================
   启学三维 · 太阳系实时 3D 演示（首页第二屏「学科演示」卡片）
   依赖 ./three.module.min.js（MIT License）
   导出 mountSolar(el, opts) → { setFocus, setPlaying, setSpeed, dispose }
   ============================================================ */
import * as THREE from './three.module.min.js';

/* 行星参数：轨道半径 / 尺寸 / 公转相对速度 / 颜色 / 轴倾角 */
var PLANETS = [
  { name:'水星',   size:.17, orbit:3.1,  speed:1.60, color:0xb9a99a, tilt:.00 },
  { name:'金星',   size:.30, orbit:4.3,  speed:1.17, color:0xdfae6f, tilt:.05 },
  { name:'地球',   size:.32, orbit:5.7,  speed:1.00, color:0x3f7fd0, tilt:.41 },
  { name:'火星',   size:.24, orbit:7.1,  speed:.80,  color:0xc65b39, tilt:.44 },
  { name:'木星',   size:.95, orbit:10.6, speed:.44,  color:0xc9a06a, tilt:.05, bands:true },
  { name:'土星',   size:.80, orbit:12.4, speed:.32,  color:0xd9c08a, tilt:.47, ring:true },
  { name:'天王星', size:.48, orbit:13.9, speed:.23,  color:0x8fd0dd, tilt:1.71 },
  { name:'海王星', size:.46, orbit:15.3, speed:.18,  color:0x4a6fd8, tilt:.49 }
];
var SUN_NAME = '太阳';
var ORBIT_RATE = Math.PI * 2 / 72;          /* 地球 1x 下 72 秒一圈 */
var SIDEBAR = [SUN_NAME].concat(PLANETS.map(function(p){ return p.name; }));

/* 木星条纹贴图（canvas 生成，避免外链资源） */
function bandsTexture(baseHex){
  var c = document.createElement('canvas'); c.width = 128; c.height = 64;
  var g = c.getContext('2d');
  var base = new THREE.Color(baseHex);
  var r = (base.r*255)|0, gr = (base.g*255)|0, b = (base.b*255)|0;
  var bands = [[0,'#f0d8b0'],[.14,'#c89868'],[.24,'#e8ccA8'.toLowerCase()],[.34,'#a87850'],
               [.46,'#e0c8a0'],[.58,'#b8885c'],[.68,'#dcc098'],[.8,'#987055'],[1,'#e0c8a4']];
  bands.forEach(function(bd){
    g.fillStyle = bd[1]; g.fillRect(0, bd[0]*64, 128, Math.max(2, .12*64));
  });
  /* 轻微噪点 */
  for (var i = 0; i < 260; i++){
    g.fillStyle = 'rgba(' + r + ',' + gr + ',' + b + ',.14)';
    g.fillRect(Math.random()*128, Math.random()*64, 2, 1);
  }
  var t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowSprite(colorInner, colorOuter){
  var c = document.createElement('canvas'); c.width = c.height = 128;
  var g = c.getContext('2d');
  var rg = g.createRadialGradient(64,64,0,64,64,64);
  rg.addColorStop(0, colorInner);
  rg.addColorStop(.3, colorOuter);
  rg.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = rg; g.fillRect(0,0,128,128);
  var t = new THREE.CanvasTexture(c);
  return new THREE.Sprite(new THREE.SpriteMaterial({ map:t, blending:THREE.AdditiveBlending, depthWrite:false, transparent:true }));
}

export function mountSolar(el, opts){
  opts = opts || {};
  var W = function(){ return el.clientWidth || 1; };
  var H = function(){ return el.clientHeight || 1; };

  var renderer = new THREE.WebGLRenderer({ antialias:true });
  renderer.setClearColor(0x05070c, 1);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setSize(W(), H(), false);
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
  el.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(42, W()/H(), .1, 300);

  /* —— 简易轨道控制：拖动旋转 + 滚轮缩放（含单指触屏） —— */
  var ctl = { az:.55, pol:1.08, radius:19, target:new THREE.Vector3(0,0,0) };
  function applyCamera(){
    camera.position.set(
      ctl.target.x + ctl.radius * Math.sin(ctl.pol) * Math.cos(ctl.az),
      ctl.target.y + ctl.radius * Math.cos(ctl.pol),
      ctl.target.z + ctl.radius * Math.sin(ctl.pol) * Math.sin(ctl.az));
    camera.lookAt(ctl.target);
  }

  /* —— 光照 —— */
  scene.add(new THREE.AmbientLight(0x8fa0c0, .55));
  var sunLight = new THREE.PointLight(0xffe3b3, 900, 0, 2);
  scene.add(sunLight);

  /* —— 太阳 —— */
  var sun = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.5, 2),
    new THREE.MeshBasicMaterial({ color:0xffa033 }));
  sun.rotation.z = .12;
  scene.add(sun);
  var glow = glowSprite('rgba(255,236,190,1)', 'rgba(255,150,50,.55)');
  glow.scale.set(6.5, 6.5, 1);
  scene.add(glow);

  /* —— 行星 —— */
  var roots = [];          /* 每颗：root(自转倾角) > pivot(公转) > mesh */
  var focusName = null;
  PLANETS.forEach(function(p){
    var pivot = new THREE.Group();
    var root = new THREE.Group();
    root.rotation.z = p.tilt;
    var geo = new THREE.IcosahedronGeometry(p.size, 2);
    var mat = new THREE.MeshStandardMaterial({
      color: p.color, flatShading:true, roughness:.92, metalness:.02,
      map: p.bands ? bandsTexture(p.color) : null
    });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.y = Math.random() * 6.28;
    root.add(mesh);
    pivot.add(root);
    scene.add(pivot);

    if (p.ring){
      var ring = new THREE.Mesh(
        new THREE.RingGeometry(p.size*1.45, p.size*2.15, 56),
        new THREE.MeshBasicMaterial({ color:0xd8c8a0, side:THREE.DoubleSide, transparent:true, opacity:.5 }));
      ring.rotation.x = Math.PI/2 - .12;
      root.add(ring);
    }
    /* 轨道线 */
    var pts = [];
    for (var i = 0; i <= 128; i++){
      var a = i/128 * Math.PI*2;
      pts.push(new THREE.Vector3(Math.cos(a)*p.orbit, 0, Math.sin(a)*p.orbit));
    }
    var line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color:0xffffff, transparent:true, opacity:.13 }));
    scene.add(line);

    roots.push({ p:p, pivot:pivot, mesh:mesh, angle:Math.random()*Math.PI*2 });
  });

  /* —— 小行星带（火星与木星之间，低多边形碎石） —— */
  var beltN = 240;
  var belt = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(.085),
    new THREE.MeshStandardMaterial({ color:0x8d8478, flatShading:true, roughness:1 }),
    beltN);
  var beltData = [];
  var _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
  for (var i = 0; i < beltN; i++){
    beltData.push({
      r: 8.1 + Math.random()*1.6,
      a: Math.random()*Math.PI*2,
      y: (Math.random()-.5)*.5,
      sc:.4 + Math.random()*1.5,
      rx:Math.random()*6.28, ry:Math.random()*6.28,
      w:.5 + Math.random()*.7
    });
  }
  scene.add(belt);

  /* —— 背景星野 —— */
  (function(){
    var n = 900, pos = new Float32Array(n*3);
    for (var i = 0; i < n; i++){
      var v = new THREE.Vector3().randomDirection().multiplyScalar(55 + Math.random()*45);
      pos[i*3] = v.x; pos[i*3+1] = v.y; pos[i*3+2] = v.z;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({
      color:0xc8d0e8, size:.14, sizeAttenuation:true, transparent:true, opacity:.85 })));
  })();

  /* —— 状态 —— */
  var playing = true, speed = 1, elapsed = 3;
  var disposed = false, visible = true;

  function setFocus(name){
    focusName = (name === SUN_NAME || PLANETS.some(function(p){ return p.name === name; })) ? name : null;
    if (opts.onFocus) opts.onFocus(focusName || '太阳系');
  }
  function setPlaying(v){ playing = !!v; }
  function setSpeed(v){ speed = Math.max(.05, +v || 1); }

  /* —— 交互 —— */
  var drag = null;
  var dom = renderer.domElement;
  function pos(ev){
    if (ev.touches && ev.touches[0]) return { x:ev.touches[0].clientX, y:ev.touches[0].clientY };
    return { x:ev.clientX, y:ev.clientY };
  }
  function down(ev){ drag = pos(ev); dom.setPointerCapture && ev.pointerId != null && dom.setPointerCapture(ev.pointerId); }
  function move(ev){
    if (!drag) return;
    var p = pos(ev);
    ctl.az += (p.x - drag.x) * .005;
    ctl.pol = Math.max(.25, Math.min(2.6, ctl.pol - (p.y - drag.y) * .004));
    drag = p;
  }
  function up(){ drag = null; }
  function wheel(ev){ ev.preventDefault(); ctl.radius = Math.max(3.2, Math.min(38, ctl.radius * Math.exp(ev.deltaY * .0012))); }
  dom.addEventListener('pointerdown', down);
  dom.addEventListener('pointermove', move);
  dom.addEventListener('pointerup', up);
  dom.addEventListener('pointerleave', up);
  dom.addEventListener('wheel', wheel, { passive:false });

  /* —— 主循环 —— */
  var tmpV = new THREE.Vector3();
  var last = performance.now();
  function frame(now){
    if (disposed) return;
    requestAnimationFrame(frame);
    var dt = Math.min(.05, (now - last)/1000); last = now;
    if (!visible) return;

    if (playing){
      elapsed += dt * speed;
      roots.forEach(function(r){ r.angle += dt * speed * ORBIT_RATE * r.p.speed; });
    }
    roots.forEach(function(r){
      r.pivot.position.set(Math.cos(r.angle)*r.p.orbit, 0, Math.sin(r.angle)*r.p.orbit);
      r.mesh.rotation.y += dt * .3;
    });
    belt.rotation.y = -elapsed * .05;
    sun.rotation.y += dt * .05;
    glow.material.opacity = .8 + Math.sin(now*.0012)*.08;

    /* 聚焦跟随：相机目标平滑趋向行星 */
    var wantT = tmpV.set(0,0,0), wantR = 19;
    if (focusName && focusName !== SUN_NAME){
      var hit = roots.find(function(r){ return r.p.name === focusName; });
      if (hit){ hit.mesh.getWorldPosition(wantT); wantR = Math.max(2.1, hit.p.size*5.2); }
    } else if (focusName === SUN_NAME){ wantR = 7; }
    var k = 1 - Math.exp(-3.2*dt);
    ctl.target.lerp(wantT, k);
    ctl.radius += (wantR - ctl.radius) * (focusName ? k : 0);
    applyCamera();
    renderer.render(scene, camera);
  }

  /* —— 自适应 & 后台暂停 —— */
  var ro = new ResizeObserver(function(){
    var w = W(), h = H(); if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w/h; camera.updateProjectionMatrix();
  });
  ro.observe(el);
  var io = new IntersectionObserver(function(es){ visible = es[0].isIntersecting; if (visible) last = performance.now(); });
  io.observe(el);

  applyCamera();
  requestAnimationFrame(frame);

  return {
    planets: SIDEBAR,
    setFocus: setFocus,
    setPlaying: setPlaying,
    setSpeed: setSpeed,
    dispose: function(){
      disposed = true;
      ro.disconnect(); io.disconnect();
      dom.removeEventListener('pointerdown', down);
      dom.removeEventListener('pointermove', move);
      dom.removeEventListener('pointerup', up);
      dom.removeEventListener('pointerleave', up);
      dom.removeEventListener('wheel', wheel);
      scene.traverse(function(o){
        if (o.geometry) o.geometry.dispose();
        if (o.material){
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(function(m){
            if (m.map) m.map.dispose(); m.dispose();
          });
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
  };
}
