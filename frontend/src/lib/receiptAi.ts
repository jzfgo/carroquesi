import {
  AIError,
  AIErrorCode,
  FinishReason,
  getGenerativeModel,
  InferenceMode,
  type GenerativeModel,
  type InlineDataPart,
} from 'firebase/ai'
import type { ParsedLine, ReceiptScanRequest } from '../types'
import { getFirebaseAi } from './firebase'

const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    store: { type: 'string', nullable: true },
    receipt_date: { type: 'string', nullable: true },
    receipt_time: { type: 'string', nullable: true },
    receipt_total: { type: 'number', nullable: true },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          price_type: { type: 'string', enum: ['UNIT', 'KILOGRAM', 'MULTI'] },
          unit_price: { type: 'number' },
          quantity: { type: 'number', nullable: true },
          line_total: { type: 'number' },
        },
        required: ['name', 'price_type', 'unit_price', 'line_total'],
      },
    },
  },
  required: ['lines'],
}

const PROMPT = `Extract structured data from this Spanish grocery receipt.

RULES:
- store: the supermarket name (e.g. "Mercadona", "Carrefour"). Return null if not clearly visible. Do not infer from product names.
- receipt_date: purchase date as YYYY-MM-DD. Spanish receipts print the day first (DD/MM/YYYY, DD-MM-YYYY or DD.MM.YY), so "09-10-2026" is 9 October 2026. Return null if not clearly readable.
- receipt_time: purchase time as HH:MM in 24-hour form, exactly as printed on the receipt. Return null if not clearly readable. Do not infer or guess.
- receipt_total: final total charged. Return null if not clearly readable.
- lines: purchased product lines only. Omit any line where name or price is not clearly legible.
- Skip: subtotals, taxes, VAT, loyalty discounts, cashier info, store address, payment lines.
- A discount or promotion printed under a product (e.g. "PROMOCION -1,20", "DTO", "2a unidad -50%") is part of that product's line, never a line of its own: subtract it so line_total is the net amount actually charged for that product, and recalculate unit_price from the net (line_total / quantity for MULTI and KILOGRAM, line_total itself for UNIT). Only a receipt-level discount that belongs to no product line is skipped.
- price_type:
  - "UNIT": single item at fixed price. unit_price = shown price. line_total = unit_price.
  - "KILOGRAM": sold by weight. unit_price = price per kg. quantity = weight in kg. line_total = unit_price x quantity.
  - "MULTI": multiple units at combined price. unit_price = line_total divided by quantity. quantity = number of units.
- Normalise product names to Spanish title case.
- CRITICAL: If any value is unclear, partially obscured, or you are not fully confident, return null or omit the line. Do not guess. Accuracy over completeness.`

let model: GenerativeModel | undefined

function getModel(): GenerativeModel {
  return (model ??= getGenerativeModel(getFirebaseAi(), {
    mode: InferenceMode.PREFER_IN_CLOUD,
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: 'image' }],
        expectedOutputs: [{ type: 'text', languages: ['es'] }],
      },
      promptOptions: {
        responseConstraint: RECEIPT_SCHEMA,
      },
    },
    inCloudParams: {
      model: 'gemini-3.8-flash',
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: RECEIPT_SCHEMA,
      },
    },
  }))
}

interface ParseReceiptOptions {
  delayMs?: number
}

const MAX_RECEIPT_WIDTH = 1000
const RESIZED_MIME_TYPE = 'image/jpeg'
const RESIZE_TIMEOUT_MS = 10_000

function resizeImageFile(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)

    let resolved = false
    const done = (val: string | null) => {
      if (resolved) return
      resolved = true
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(val)
    }

    const timer = setTimeout(() => done(null), RESIZE_TIMEOUT_MS)

    const img = new Image()
    img.onload = () => {
      const { width, height } = img
      if (!width || !height) {
        done(null)
        return
      }

      const scale = MAX_RECEIPT_WIDTH / width
      if (scale >= 1) {
        done(null)
        return
      }

      const canvas = document.createElement('canvas')
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        done(null)
        return
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      done(canvas.toDataURL(RESIZED_MIME_TYPE, 0.85))
    }
    img.onerror = () => done(null)
    img.src = url
  })
}

async function fileToInlinePart(file: File): Promise<InlineDataPart> {
  if (file.type.startsWith('image/')) {
    const resizedDataUrl = await resizeImageFile(file)
    const base64 = resizedDataUrl?.split(',')[1]
    if (base64 && base64.length <= (file.size * 4) / 3) {
      return {
        type: 'inlineData',
        inlineData: { data: base64, mimeType: RESIZED_MIME_TYPE },
      }
    }
  }

  return new Promise<InlineDataPart>((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = reader.result as string
      resolve({
        type: 'inlineData',
        inlineData: { data: result.split(',')[1], mimeType: file.type },
      })
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export function toReceiptInstant(
  date: string | null,
  time: string | null,
): string | null {
  if (!date) return null
  const [y, m, d] = date.split('-').map(Number)

  let hours = 0
  let minutes = 0
  if (time) {
    const [h, min] = time.split(':').map(Number)
    if (Number.isInteger(h) && h >= 0 && h <= 23) hours = h
    if (Number.isInteger(min) && min >= 0 && min <= 59) minutes = min
  }

  const dt = new Date(y, m - 1, d, hours, minutes, 0, 0)
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null
  }
  return dt.toISOString()
}

const MAX_RETRIES = 2
const INITIAL_RETRY_DELAY_MS = 500

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504])

const RETRYABLE_FINISH_REASONS = new Set<string>([
  FinishReason.MALFORMED_RESPONSE,
  FinishReason.MALFORMED_FUNCTION_CALL,
])

function isRetryable(error: unknown): boolean {
  if (error instanceof SyntaxError) return true

  if (!(error instanceof AIError)) return false

  switch (error.code) {
    case AIErrorCode.FETCH_ERROR:
      return RETRYABLE_STATUSES.has(error.customErrorData?.status ?? 0)
    case AIErrorCode.RESPONSE_ERROR: {
      const finishReason =
        error.customErrorData?.response?.candidates?.[0]?.finishReason
      return (
        finishReason !== undefined && RETRYABLE_FINISH_REASONS.has(finishReason)
      )
    }
    case AIErrorCode.ERROR:
      return true
    default:
      return false
  }
}

async function generateContentWithRetry(
  filePart: InlineDataPart,
  options?: ParseReceiptOptions,
) {
  const initialDelay = options?.delayMs ?? INITIAL_RETRY_DELAY_MS
  const model = getModel()

  for (let attempt = 0; ; attempt++) {
    try {
      const result = await model.generateContent([filePart, PROMPT])
      console.info(
        `Receipt parse inference source: ${result.response.inferenceSource ?? 'unknown'}`,
      )
      const text = result.response.text()
      const parsed = JSON.parse(text) as {
        store?: string | null
        receipt_date?: string | null
        receipt_time?: string | null
        receipt_total?: number | null
        lines: ParsedLine[]
      }
      return {
        parsed,
        inferenceSource: result.response.inferenceSource ?? null,
      }
    } catch (error: unknown) {
      if (attempt === MAX_RETRIES || !isRetryable(error)) throw error
      await new Promise((resolve) =>
        setTimeout(resolve, initialDelay * 2 ** attempt),
      )
    }
  }
}

export async function parseReceiptWithAi(
  file: File,
  options?: ParseReceiptOptions,
): Promise<ReceiptScanRequest> {
  const filePart = await fileToInlinePart(file)
  const { parsed, inferenceSource } = await generateContentWithRetry(
    filePart,
    options,
  )
  return {
    store: parsed.store ?? null,
    receipt_date: toReceiptInstant(
      parsed.receipt_date ?? null,
      parsed.receipt_time ?? null,
    ),
    receipt_total: parsed.receipt_total ?? null,
    inference_source: inferenceSource,
    lines: parsed.lines,
  }
}
