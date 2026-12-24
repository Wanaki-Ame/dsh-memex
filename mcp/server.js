import readline from 'node:readline'

export const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
  '2024-10-07',
]
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0]

const ERRORS = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorResponse(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function resultResponse(id, result) {
  return { jsonrpc: '2.0', id, result }
}

function validateSchema(schema, value, path = 'arguments') {
  if (!schema || typeof schema !== 'object') return ''
  if (schema.enum && !schema.enum.some(item => item === value)) return `${path} must be one of ${schema.enum.join(', ')}`
  if (schema.type === 'object') {
    if (!isRecord(value)) return `${path} must be an object`
    for (const key of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) return `${path}.${key} is required`
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!schema.properties || !Object.prototype.hasOwnProperty.call(schema.properties, key)) {
          return `${path}.${key} is not allowed`
        }
      }
    }
    for (const [key, item] of Object.entries(value)) {
      const childSchema = schema.properties?.[key]
      if (childSchema) {
        const error = validateSchema(childSchema, item, `${path}.${key}`)
        if (error) return error
      }
    }
    return ''
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return `${path} must be an array`
    if (schema.items) {
      for (let index = 0; index < value.length; index++) {
        const error = validateSchema(schema.items, value[index], `${path}[${index}]`)
        if (error) return error
      }
    }
    return ''
  }
  if (schema.type === 'string' && typeof value !== 'string') return `${path} must be a string`
  if (schema.type === 'boolean' && typeof value !== 'boolean') return `${path} must be a boolean`
  if (schema.type === 'integer' && !Number.isInteger(value)) return `${path} must be an integer`
  if (schema.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) return `${path} must be a number`
  return ''
}

export class MemexMcpServer {
  constructor({ tools, serverInfo, instructions, logger }) {
    this.tools = tools
    this.toolsByName = new Map(tools.map(tool => [tool.name, tool]))
    this.serverInfo = serverInfo
    this.instructions = instructions
    this.logger = logger
    this.protocolVersion = LATEST_PROTOCOL_VERSION
    this.initialized = false
  }

  async handleLine(line) {
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      return errorResponse(null, ERRORS.parse, 'Parse error: invalid JSON')
    }
    return this.handleMessage(parsed)
  }

  async handleMessage(raw) {
    if (Array.isArray(raw)) return errorResponse(null, ERRORS.invalidRequest, 'Invalid Request: JSON-RPC batches are not supported')
    if (!isRecord(raw)) return errorResponse(null, ERRORS.invalidRequest, 'Invalid Request: expected a JSON object')
    const hasId = Object.prototype.hasOwnProperty.call(raw, 'id')
    const rawId = raw.id
    const id = typeof rawId === 'string' || typeof rawId === 'number' ? rawId : null
    if (raw.jsonrpc !== '2.0') {
      return hasId ? errorResponse(id, ERRORS.invalidRequest, 'Invalid Request: jsonrpc must be "2.0"') : undefined
    }
    const method = raw.method
    if (typeof method !== 'string' || method === '') {
      return hasId ? errorResponse(id, ERRORS.invalidRequest, 'Invalid Request: method must be a non-empty string') : undefined
    }
    const params = raw.params
    if (!hasId) {
      // notifications/initialized, notifications/cancelled, progress etc. are safe to ignore
      return undefined
    }
    try {
      return resultResponse(id, await this.dispatch(method, params))
    } catch (error) {
      if (error && error.code && error.message) return errorResponse(id, error.code, error.message)
      this.logger?.warn?.(`memex mcp: internal error in ${method}: ${error?.message ?? error}`)
      return errorResponse(id, ERRORS.internal, error?.message ?? String(error))
    }
  }

  async dispatch(method, params) {
    switch (method) {
      case 'initialize':
        return this.initialize(params)
      case 'ping':
        return {}
      case 'tools/list':
        return {
          tools: this.tools.map(tool => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        }
      case 'tools/call':
        return this.callTool(params)
      default: {
        const error = new Error(`Method not found: ${method}`)
        error.code = ERRORS.methodNotFound
        throw error
      }
    }
  }

  initialize(params) {
    if (!isRecord(params)) {
      const error = new Error('Invalid params: initialize requires an object')
      error.code = ERRORS.invalidParams
      throw error
    }
    const requested = params.protocolVersion
    if (typeof requested !== 'string' || requested === '') {
      const error = new Error('Invalid params: initialize.protocolVersion must be a non-empty string')
      error.code = ERRORS.invalidParams
      throw error
    }
    this.protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL_VERSION
    this.initialized = true
    return {
      protocolVersion: this.protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: this.serverInfo,
      ...(this.instructions ? { instructions: this.instructions } : {}),
    }
  }

  async callTool(params) {
    if (!isRecord(params)) {
      const error = new Error('Invalid params: tools/call requires an object')
      error.code = ERRORS.invalidParams
      throw error
    }
    const name = params.name
    if (typeof name !== 'string' || name === '') {
      const error = new Error('Invalid params: tools/call.name must be a non-empty string')
      error.code = ERRORS.invalidParams
      throw error
    }
    if (params.arguments !== undefined && !isRecord(params.arguments)) {
      const error = new Error('Invalid params: tools/call.arguments must be an object')
      error.code = ERRORS.invalidParams
      throw error
    }
    const tool = this.toolsByName.get(name)
    if (!tool) {
      const error = new Error(`Unknown tool: ${name}`)
      error.code = ERRORS.invalidParams
      throw error
    }
    const args = params.arguments ?? {}
    const validationError = validateSchema(tool.inputSchema, args)
    if (validationError) {
      const error = new Error(`Invalid arguments: ${validationError}`)
      error.code = ERRORS.invalidParams
      throw error
    }
    try {
      const result = await tool.execute(args)
      return {
        content: [{ type: 'text', text: result.text }],
        ...(result.isError === true ? { isError: true } : {}),
      }
    } catch (error) {
      const message = error?.message ?? String(error)
      this.logger?.warn?.(`memex mcp: tool ${name} failed: ${message}`)
      return { content: [{ type: 'text', text: message }], isError: true }
    }
  }
}

export function startMcpStdio({ server, input = process.stdin, output = process.stdout, logger }) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity })
  rl.on('line', line => {
    const trimmed = line.trim()
    if (!trimmed) return
    void server.handleLine(trimmed).then(response => {
      if (response !== undefined) {
        output.write(JSON.stringify(response) + '\n')
      }
    }).catch(error => {
      logger?.warn?.(`memex mcp: write error: ${error?.message ?? error}`)
    })
  })
  rl.on('close', () => {
    // Let pending microtasks drain; the process exits naturally when stdin closes.
  })
  return rl
}
