/** The 3D scene for the PC's export page (built into fulato_studio/gfx3d.js, used only when a project has a 3D scene). */
import { drawScene, setFiles, settled } from './scene3d'
setFiles((id, ext) => `assets/model_${id}.${ext}`)
window.__gfx3d = drawScene
;(window as any).__gfx3dReady = settled
