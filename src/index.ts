import Schema from 'schemastery'
import { Client } from './client.js'
import { help, modes, type Settings } from './input.js'
import { createQuery, render } from './query.js'
import { Cards, outputMode } from './cards/index.js'

export const name = 'wangzherongyao-data'
export const inject = { optional: ['koishi', 'tools', 'chatluna_storage'] }
export type Config = Settings
export const Config: Schema<Config> = Schema.object({
  replyMode: Schema.union(['text', 'image']).default('text').description('指令默认回复格式，text 文字或 image 图片'),
  loadIcons: Schema.boolean().default(true).description('图片模式从天元之弈加载英雄头像和装备图标'),
  defaultMode: Schema.union(Object.keys(modes) as (keyof typeof modes)[])
    .default('巅峰千强')
    .description('英雄、对比、变化与榜单的默认分段'),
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
  logger?: { warn(message: string): void }
  effect(setup: () => () => Promise<void>): void
  inject(keys: string[], apply: (ctx: Host) => void): void
  get?<T>(service: string): T | undefined
  command(
    def: string,
    description: string,
    options: { owner: string }
  ): {
    action(handler: (argv: { session?: { platform?: string } }, input?: string) => Promise<string | undefined>): void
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

interface ImageStorage {
  createTempFile(
    buffer: Buffer,
    filename: string,
    options: { expireHours?: number; mimeType?: string }
  ): Promise<{ id: string }>
}

async function imageSource(ctx: Host, png: Buffer, platform?: string): Promise<string> {
  // Only Web resolves storage:// on direct command replies. OneBot converts a data URI to base64://.
  const storage = platform === 'web' ? ctx.get?.<ImageStorage>('chatluna_storage') : undefined
  if (storage !== undefined) {
    try {
      const file = await storage.createTempFile(png, 'wangzherongyao.png', { mimeType: 'image/png' })
      return `storage://${file.id}`
    } catch {
      // A host without a working file route can still display the inline image.
    }
  }
  return 'data:image/png;base64,' + png.toString('base64')
}

export function apply(ctx: Host, config: Config) {
  const client = new Client()
  const query = createQuery(client, config)
  const cards = new Cards(config.loadIcons, (reason) => ctx.logger?.warn('王者图片生成失败，已回退文字。' + reason))
  ctx.effect(() => async () => {
    await Promise.all([client.close(), cards.close()])
  })
  ctx.inject(['koishi'], (ctx) => {
    ctx.command('王者 [查询:text]', '王者荣耀数据查询', { owner: name }).action(async ({ session }, input = '') => {
      try {
        const { text, image } = outputMode(input, config.replyMode)
        const answer = await query(text)
        if (!answer.ok)
          return answer.message === help ? help + '\n指令末尾加“图片”或“文字”可切换本次回复格式。' : answer.message
        if (image) {
          const png = await cards.render(answer)
          if (png) return `<img src="${await imageSource(ctx, png, session?.platform)}"/>`
        }
        return render(answer)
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
        async run({ query: input }, call) {
          const answer = await query(outputMode(input, 'text').text, call.signal)
          if (!answer.ok) return answer
          const { card, ...data } = answer
          return data
        }
      })
    })
}
