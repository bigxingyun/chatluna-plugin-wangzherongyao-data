export interface Session {
  platform?: string
  route?: unknown
}

export interface Chat {
  send(route: unknown, content: string, options: { session: Session; hold: false }): Promise<{
    messageIds: readonly string[]
    held?: boolean
    blockedReason?: string
    mediaReports?: readonly { status: string }[]
  }>
}

// ChatDeliveryError wraps the adapter error. Timeouts also carry a URL, but no
// retcode. OneBot retcode 1 means asynchronous acceptance, not a rejection.
function rejected(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const cause = error.name === 'ChatDeliveryError' ? error.cause : error
  if (!(cause instanceof Error)) return false
  const errors = 'errors' in cause ? cause.errors : [cause]
  if (!Array.isArray(errors) || errors.length !== 1) return false
  const failure = errors[0]
  return (failure?.url === 'send_group_msg' || failure?.url === 'send_private_msg') &&
    Number.isInteger(failure.code) && failure.code > 1
}

export async function deliverCard(
  chat: Chat,
  session: Session,
  image: string,
  text: string,
  warn: (message: string) => void,
  signal: AbortSignal
) {
  const options = { session, hold: false } as const
  const route = session.route
  signal.throwIfAborted()
  try {
    const result = await chat.send(route, image, options)
    if (result.messageIds.length || result.held || result.blockedReason !== undefined) return
    // An empty receipt alone can also mean that a host hook suppressed the send.
    if (!result.mediaReports?.some((report) => report.status.startsWith('failed:'))) {
      warn('王者图片未收到发送回执，未重发。')
      return
    }
  } catch (error) {
    signal.throwIfAborted()
    if (!rejected(error)) {
      // Adapter error messages may contain the whole PNG and chat identifiers.
      warn('王者图片发送结果不明，未重发。')
      return
    }
  }
  signal.throwIfAborted()
  warn('王者图片投递失败，尝试回复文字。')
  try {
    const result = await chat.send(route, text, options)
    if (!result.messageIds.length) warn('王者文字回复未收到发送回执。')
  } catch {
    warn('王者文字回复发送失败。')
  }
}
