function objectSchema(properties, required = []) {
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  }
}

function textResult(value) {
  return { text: JSON.stringify(value, null, 2) }
}

const LAYER = { type: 'string', enum: ['L1', 'L2', 'L3', 'project'] }
const KIND = { type: 'string', enum: ['rule', 'index', 'fact', 'doc', 'sop', 'tool_ref', 'project'] }
const EVIDENCE = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      sessionId: { type: 'string' },
      turn: { type: 'integer' },
      step: { type: 'integer' },
      toolCallId: { type: 'string' },
      quote: { type: 'string' },
    },
    additionalProperties: false,
  },
}

export function createMcpTools(kernel) {
  const exec = {}
  const sessionExec = { agent: { session: { id: 'mcp' } } }

  return [
    {
      name: 'memex_status',
      description: '查看 Memex 存储模式、用户画像/L1 预算、记录数量和最近审计。',
      inputSchema: objectSchema({}),
      execute: async () => textResult(kernel.status()),
    },
    {
      name: 'memex_index',
      description: '返回当前 Memex L1 索引（有界）。用于查看当前生效的记忆规则/指针。',
      inputSchema: objectSchema({
        max_chars: { type: 'integer', description: '可选最大字符数；受配置的 L1 预算限制。' },
      }),
      execute: async args => textResult(kernel.index(args.max_chars)),
    },
    {
      name: 'memex_read',
      description: '按 id 读取一条 Memex 记录。长文档可用 offset/limit 分段读取；输出有界。',
      inputSchema: objectSchema({
        id: { type: 'string', description: '记忆记录 id。' },
        offset: { type: 'integer', description: '字符偏移，默认 0。' },
        limit: { type: 'integer', description: '最多返回的字符数，受 maxReadChars 限制。' },
      }, ['id']),
      execute: async args => textResult(kernel.read(args)),
    },
    {
      name: 'memex_search',
      description: '按关键词检索 Memex 记录（标题/正文/标签/触发词）。返回有界匹配；这是词法检索，不是语义检索。',
      inputSchema: objectSchema({
        query: { type: 'string', description: '要检索的关键词或短语。' },
        layer: { ...LAYER, description: '可选层级过滤。' },
        kind: { ...KIND, description: '可选类型过滤。' },
        scope: { type: 'string', description: '可选范围过滤。' },
        limit: { type: 'integer', description: '最多返回条数，受 searchMaxResults 限制。' },
      }, ['query']),
      execute: async args => textResult(kernel.search(args)),
    },
    {
      name: 'memex_patch',
      description: '创建或更新一条 Memex 记录。L1 只允许规则/索引，并有 +20/5000 字符守卫。L2/L3/project 写入需要 evidence；source 固定为 distill。用户身份/偏好请使用 memex_profile。',
      inputSchema: objectSchema({
        layer: { ...LAYER, description: '记忆层级。' },
        kind: { ...KIND, description: '记录类型，必须与层级匹配。' },
        id: { type: 'string', description: '要更新的现有记录 id；省略则新建。' },
        title: { type: 'string', description: '简短标题；默认取正文。' },
        content: { type: 'string', description: '新建或替换/缩短时的完整正文。' },
        old_text: { type: 'string', description: '增量修改时要替换的精确原文。' },
        new_text: { type: 'string', description: '与 old_text 配对的替换文本。' },
        reason: { type: 'string', description: '为什么这条记忆未来会有用。' },
        source: { type: 'string', enum: ['distill'], description: '来源固定 distill；user/import 仅由面板或导入内部使用。' },
        evidence: { ...EVIDENCE, description: '提纯记忆的证据：session/turn/step/toolCallId/quote。' },
        tags: { type: 'array', items: { type: 'string' }, description: '可选标签。' },
        triggers: { type: 'array', items: { type: 'string' }, description: 'L1 的可选触发词。' },
        scope: { type: 'string', description: 'global 或 project:<id>。' },
        expectedVersion: { type: 'integer', description: '乐观并发检查。' },
        sensitivity: { type: 'string', enum: ['normal', 'private'], description: 'private 记录不会被注入。' },
        dry_run: { type: 'boolean', description: '只校验并报告，不写入。' },
      }, ['layer', 'kind', 'reason']),
      execute: async args => textResult(kernel.patch(args, exec)),
    },
    {
      name: 'memex_working',
      description: '读取或更新当前 MCP 会话的短期工作记忆（key_info/summary）。这不是长期记忆。',
      inputSchema: objectSchema({
        action: { type: 'string', enum: ['get', 'set'], description: 'get 或 set。' },
        key_info: { type: 'string', description: '当前会话需要记住的任务约束/进度。' },
        summary: { type: 'string', description: '最近一轮的简短摘要。' },
      }, ['action']),
      execute: async args => textResult(kernel.working(args, sessionExec)),
    },
    {
      name: 'memex_profile',
      description: '读取用户画像（身份/偏好）。MCP 只读，不能修改画像；修改请在 DSH 面板或工具审批流程中完成。',
      inputSchema: objectSchema({
        action: { type: 'string', enum: ['get', 'append', 'replace'], description: 'get、append 或 replace。' },
        content: { type: 'string', description: 'append/replace 时写入的画像文本。' },
        reason: { type: 'string', description: '为什么修改画像。' },
        approved: { type: 'boolean', description: '配置要求时，画像变更的显式批准标记。' },
      }, ['action']),
      execute: async args => {
        const action = args?.action ?? 'get'
        if (action !== 'get') throw new Error('MCP_PROFILE_WRITE_DISABLED: MCP profile writes are disabled; use the DSH panel or approved tool')
        return textResult(kernel.profile(args))
      },
    },
    {
      name: 'memex_commit',
      description: '批量应用提纯候选。每个候选都经过与 memex_patch 相同的 L1/证据/密钥守卫；逐项报告部分失败。',
      inputSchema: objectSchema({
        candidates: {
          type: 'array',
          description: '候选记录数组。',
          items: {
            type: 'object',
            properties: {
              layer: LAYER,
              kind: KIND,
              title: { type: 'string' },
              content: { type: 'string' },
              reason: { type: 'string' },
              trigger: { type: 'string' },
              future_use: { type: 'string' },
              confidence: { type: 'number' },
              evidence: EVIDENCE,
              scope: { type: 'string' },
              expectedVersion: { type: 'integer' },
            },
            required: ['layer', 'kind', 'content', 'reason'],
            additionalProperties: false,
          },
        },
      }, ['candidates']),
      execute: async args => textResult(kernel.commit(args, exec)),
    },
    {
      name: 'memex_project',
      description: '读取、设置或清除当前 workspace 的项目记忆。使用指定路径或 MCP 进程工作目录；不会创建 junction，也不会改变工作目录。',
      inputSchema: objectSchema({
        action: { type: 'string', enum: ['get', 'set', 'clear'], description: 'get、set 或 clear。' },
        path: { type: 'string', description: '可选 workspace 路径；默认使用 MCP 进程工作目录。' },
        content: { type: 'string', description: 'set 时的项目记忆内容。' },
      }, ['action']),
      execute: async args => textResult(kernel.project(args, exec)),
    },
    {
      name: 'memex_cleanup',
      description: '查找清理候选：重复记录、过期 L2/L3 记录、已不在 DSH 注册的工具引用。不会自动删除。',
      inputSchema: objectSchema({
        stale_days: { type: 'integer', description: '过期候选的天数阈值；默认使用配置的 staleDays。' },
      }),
      execute: async args => textResult(kernel.cleanup(args)),
    },
    {
      name: 'memex_metrics',
      description: '查看 Memex 使用计数：读取、检索、写入、画像、提纯、提交、导入和清理。',
      inputSchema: objectSchema({}),
      execute: async () => textResult(kernel.metrics()),
    },
    {
      name: 'memex_import',
      description: '预览或导入目录中的 GA 记忆文件（global_mem_insight.txt、global_mem.txt、*_sop.md）。默认 dry-run；不导入 .py 工具或密钥。',
      inputSchema: objectSchema({
        path: { type: 'string', description: '包含 GA 记忆文件的目录。' },
        dry_run: { type: 'boolean', description: '仅预览，默认 true；设为 false 才写入候选。' },
      }, ['path']),
      execute: async args => textResult(kernel.importGa(args, exec)),
    },
    {
      name: 'memex_export',
      description: '把当前 Memex 记录和用户画像导出为 JSON 文件。默认写到数据目录的 exports 子目录，文件名带时间戳。',
      inputSchema: objectSchema({
        path: { type: 'string', description: '可选输出路径；默认 <dataDir>/exports/memex-export-<timestamp>.json。' },
        allow_external: { type: 'boolean', description: '是否允许导出到 dataDir/exports 之外；默认 false。' },
      }),
      execute: async args => textResult(kernel.exportStore(args)),
    },
  ]
}
