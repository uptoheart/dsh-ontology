import { startServer, setDshCtx } from './server.js'
import { createOntologyService } from './service.js'

/** 独立启动底座 UI 服务（用于本地联调 / 截图，不依赖 DSH 宿主） */
const port = Number(process.env.DSH_ONTOLOGY_PORT ?? 17320)
startServer(port)
  .then(({ url }) => {
    setDshCtx({ dshOntology: createOntologyService() })
    console.log(`[dsh-ontology] standalone server: ${url}`)
  })
  .catch(err => {
    console.error('[dsh-ontology] standalone start failed:', err)
    process.exitCode = 1
  })
