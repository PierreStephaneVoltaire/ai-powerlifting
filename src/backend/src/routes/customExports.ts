import { Router } from 'express'
import multer from 'multer'
import * as customExportsController from '../controllers/customExportsController'
import { restoreOperationScope } from '../utils/operationScope'

export const customExportsRouter = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
})

customExportsRouter.get('/fields', customExportsController.getFields)
customExportsRouter.get('/', customExportsController.listCustomExports)
customExportsRouter.get('/:id', customExportsController.getCustomExport)
customExportsRouter.post('/validate', upload.single('file'), restoreOperationScope, customExportsController.validateTemplate)
customExportsRouter.post('/', upload.single('file'), customExportsController.createCustomExport)
customExportsRouter.put('/:id', upload.single('file'), customExportsController.updateCustomExport)
customExportsRouter.delete('/:id', customExportsController.deleteCustomExport)
customExportsRouter.post('/preview', upload.single('file'), customExportsController.previewCustomExport)
customExportsRouter.post('/:id/run', upload.single('file'), customExportsController.runCustomExport)
customExportsRouter.get('/integrations/google-drive/status', customExportsController.getGDriveStatus)
customExportsRouter.post('/integrations/google-drive/connect', customExportsController.connectGDrive)
customExportsRouter.get('/integrations/google-drive/callback', customExportsController.callbackGDrive)
customExportsRouter.post('/integrations/google-drive/picker-token', customExportsController.getGDrivePickerToken)
customExportsRouter.post('/integrations/google-drive/create-sheet', customExportsController.createGDriveSheet)
customExportsRouter.delete('/integrations/google-drive', customExportsController.disconnectGDrive)
