import { Router } from 'express'
import multer from 'multer'
import * as customExportsController from '../controllers/customExportsController'
import { restoreOperationScope } from '../utils/operationScope'

export const customExportsRouter = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'text/markdown',
      'text/plain',
    ].includes(file.mimetype) || file.originalname.match(/\.(xlsx|csv|md|txt)$/i)
    cb(null, !!ok)
  },
})

customExportsRouter.get('/fields', customExportsController.getFields)
customExportsRouter.get('/', customExportsController.listCustomExports)
customExportsRouter.get('/:id', customExportsController.getCustomExport)
customExportsRouter.post('/validate', upload.single('file'), restoreOperationScope, customExportsController.validateTemplate)
customExportsRouter.post('/', customExportsController.createCustomExport)
customExportsRouter.put('/:id', customExportsController.updateCustomExport)
customExportsRouter.delete('/:id', customExportsController.deleteCustomExport)
customExportsRouter.post('/preview', customExportsController.previewCustomExport)
customExportsRouter.post('/:id/run', customExportsController.runCustomExport)
customExportsRouter.get('/integrations/google-drive/status', customExportsController.getGDriveStatus)
customExportsRouter.post('/integrations/google-drive/connect', customExportsController.connectGDrive)
customExportsRouter.get('/integrations/google-drive/callback', customExportsController.callbackGDrive)
customExportsRouter.post('/integrations/google-drive/picker-token', customExportsController.getGDrivePickerToken)
customExportsRouter.post('/integrations/google-drive/create-sheet', customExportsController.createGDriveSheet)
customExportsRouter.delete('/integrations/google-drive', customExportsController.disconnectGDrive)