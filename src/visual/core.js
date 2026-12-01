import * as THREE from 'three'
import { CONFIG } from '../config.js'
import { COMMON_GLSL, DEFORM_GLSL } from './deform.js'

/**
 * 内核：装在本体里面的另一颗球，比如咸鸭蛋的蛋黄。
 *
 * 它和本体、脆皮是三件独立的东西，共用同一套形变 GLSL，
 * 所以捏下去的时候三层一起变形、不会穿帮。
 * 看得见它，是因为本体（蛋白）被捏破的地方会开洞。
 *
 * 蛋黄多大，就是这颗球多大 —— 不用靠参数去"画"出一块黄。
 */
export class Core {
  constructor(parent, bodyUniforms, def) {
    this.parent = parent
    this.def = def

    // 形变跟本体共用，但半径自己说了算
    this.uniforms = {
      ...bodyUniforms,
      uCoreScale: { value: def.size ?? 0.55 },
      uSand: { value: def.sand ?? 0.22 },
      uEdgeAO: { value: CONFIG.ball.edgeAO },
    }

    this.material = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(...(def.color ?? [0.36, 0.125, 0])),
      roughness: def.roughness ?? 0.78,
      metalness: 0,
      clearcoat: def.clearcoat ?? 0.06,
      clearcoatRoughness: 0.3,
      transparent: true,
      opacity: CONFIG.view.objectOpacity,
    })
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = (`uniform float uCoreScale;\n` + shader.vertexShader)
        .replace('#include <common>', '#include <common>\n' + COMMON_GLSL + DEFORM_GLSL)
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 dPos_; vec3 dNor_;
          computeDeformAt(normalize(position), 0.0, dPos_, dNor_);
          dPos_ *= uCoreScale;                 // 本体怎么变形它就怎么变形，只是小一圈
          vec3 objectNormal = dNor_;`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = dPos_;')

      // 白环境光会把橙压成奶油色，和蛋黄那边一样处理：压掉高光
      shader.fragmentShader = (
        `uniform float uEdgeAO;\nuniform float uSand;\n` +
        COMMON_GLSL +
        `varying vec3 vSphere;\nvarying vec3 vBase;\nvarying float vPress;\n` +
        shader.fragmentShader
      ).replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // 咸蛋黄是沙的：两层细密噪声叠出颗粒感。
        // 少了这一下它就是一颗光滑的橙色球，怎么调色都不像蛋黄
        float sand_ = dnoise(vBase * 36.0) * 0.6 + dnoise(vBase * 95.0) * 0.4;
        diffuseColor.rgb *= 1.0 + uSand * sand_;`
      ).replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.3;
        reflectedLight.indirectSpecular *= 0.2;
        // 和外面两层同一套边缘暗部
        float edge_ = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
        reflectedLight.indirectDiffuse *= 1.0 - uEdgeAO * edge_ * edge_;`
      )
    }

    const g = new THREE.SphereGeometry(CONFIG.ball.radius, 64, 64)
    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.renderOrder = -1      // 画在本体之前：它在里面
    this.mesh.frustumCulled = false
    parent.add(this.mesh)
  }

  setOpacity(v) {
    this.material.opacity = v
    this.material.transparent = v < 1
  }

  dispose() {
    this.parent.remove(this.mesh)
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
