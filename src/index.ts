import Schema from 'schemastery'
import { Client } from './client.js'
import { help, modes, type Settings } from './input.js'
import { createQuery, render } from './query.js'

export const name = 'wangzherongyao-data'
export const inject = { optional: ['koishi', 'tools'] }
export type Config = Settings
export const Config: Schema<Config> = Schema.object({
  defaultMode: Schema.union(Object.keys(modes) as (keyof typeof modes)[])
    .default('巅峰千强')
    .description('英雄、对比与榜单的默认分段'),
  limit: Schema.natural().min(1).max(20).default(5).description('榜单和梯度默认条数'),
  minMatches: Schema.natural().min(1).default(100).description('克制、优势、搭配榜中每组英雄的最低对局场数'),
  aliases: Schema.dict(Schema.string()).default({}).description('英雄别名，填写简称和站点完整英雄名'),
  aiTool: Schema.boolean().default(true).description('启用王者荣耀数据只读工具')
})

const toolArgs = Schema.object({
  query: Schema.string().required().description('一条查询命令，省略“王者”前缀，参数用空格分隔。')
})

// Only the native host provides these services. No framework copy is bundled.
interface Host {
  effect(setup: () => () => Promise<void>): void
  inject(keys: string[], apply: (ctx: Host) => void): void
  command(
    def: string,
    description: string,
    options: { owner: string }
  ): {
    action(handler: (argv: unknown, input?: string) => Promise<string | undefined>): void
  }
  tools: {
    define(def: {
      name: string
      description: string
      args: typeof toolArgs
      traits: { effect: 'read' }
      run: (args: { query: string }, call: { signal: AbortSignal }) => Promise<unknown>
    }): void
  }
}

export function apply(ctx: Host, config: Config) {
  const client = new Client()
  const query = createQuery(client, config)
  ctx.effect(() => () => client.close())
  ctx.inject(['koishi'], (ctx) => {
    ctx.command('王者 [查询:text]', '王者荣耀数据查询', { owner: name }).action(async (_, input = '') => {
      try {
        return render(await query(input))
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
        throw error
      }
    })
  })
  if (config.aiTool)
    ctx.inject(['tools'], (ctx) => {
      ctx.tools.define({
        name: 'wangzherongyao_data',
        description:
          '查询王者荣耀公开统计。回答时保留来源、日期、分段和样本提示，勿编造缺失指标。' +
          '分路详情不能叠加分段。克制、优势、搭配的胜率均为被查询英雄一方的整场胜率。多分路英雄需指定自己的分路。\n' +
          help,
        args: toolArgs,
        traits: { effect: 'read' },
        run: ({ query: input }, call) => query(input, call.signal)
      })
    })
}
