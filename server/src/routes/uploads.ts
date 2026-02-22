import { Router, Request, Response } from 'express'
import multer from 'multer'

const router = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 20,
    fileSize: 2 * 1024 * 1024, // 2MB per file (safe default)
  },
})

type PreparedAttachment = {
  name: string
  type: string
  size: number
  kind: 'image' | 'text' | 'binary'
  // For text files, we include content (truncated). For images we include a dataURL.
  content?: string
  dataUrl?: string
}

// Prepare attachments for the AI (multipart). The client will embed these into the agent request.
router.post('/prepare', upload.array('files', 20), async (req: Request, res: Response) => {
  const files = (req.files || []) as Express.Multer.File[]

  const out: PreparedAttachment[] = files.map((f) => {
    const type = f.mimetype || 'application/octet-stream'
    const isImage = type.startsWith('image/')
    const isText = type.startsWith('text/') || /\.(tsx?|jsx?|css|html|json|md|txt|yml|yaml|env)$/i.test(f.originalname)

    if (isImage) {
      const b64 = f.buffer.toString('base64')
      const dataUrl = `data:${type};base64,${b64}`
      return { name: f.originalname, type, size: f.size, kind: 'image', dataUrl }
    }

    if (isText) {
      const text = f.buffer.toString('utf8')
      const content = text.length > 12000 ? text.slice(0, 12000) + '\n\n[...truncated...]' : text
      return { name: f.originalname, type, size: f.size, kind: 'text', content }
    }

    return { name: f.originalname, type, size: f.size, kind: 'binary' }
  })

  res.json({ attachments: out })
})

export default router
