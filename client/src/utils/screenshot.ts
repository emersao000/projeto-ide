import html2canvas from 'html2canvas'

/**
 * Best-effort screenshot capture as base64 (without the data: prefix).
 * Works only when the element (or its children) are same-origin.
 */
export async function captureElementScreenshot(element: HTMLElement): Promise<string | null> {
  try {
    const canvas = await html2canvas(element, {
      backgroundColor: '#ffffff',
      scale: 1,
      useCORS: true,
      logging: false,
    })
    return canvas.toDataURL('image/png').split(',')[1]
  } catch {
    return null
  }
}

/**
 * Attempt to capture an iframe (only if same-origin).
 */
export async function captureIframeScreenshot(iframe: HTMLIFrameElement): Promise<string | null> {
  try {
    const doc = iframe.contentDocument
    if (!doc) return null
    const body = doc.body as unknown as HTMLElement
    return await captureElementScreenshot(body)
  } catch {
    return null
  }
}

/**
 * Convert File to base64 string
 */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result as string
      resolve(result.split(',')[1])
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

/**
 * Resize image base64 to max dimensions
 */
export function resizeBase64Image(base64: string, maxWidth = 1920, maxHeight = 1080): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      let { width, height } = img

      if (width > maxWidth) {
        height = (height * maxWidth) / width
        width = maxWidth
      }
      if (height > maxHeight) {
        width = (width * maxHeight) / height
        height = maxHeight
      }

      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas.toDataURL('image/png').split(',')[1])
    }
    img.src = `data:image/png;base64,${base64}`
  })
}
